-- AI nightly classifier cho hộp tin chưa phân loại (plans/261129-0845-ai-nightly-unparsed-classifier, phase 1).
-- Worker (GitHub Actions) KÉO việc qua edge function `ai-worker` (service_role): KHÔNG pg_cron / pg_net / Vault cho AI.
-- Ghi giao dịch vẫn CHỈ qua resolve_unparsed_charged (ai_resolve_unparsed chỉ bọc nó). Dấu "AI ghi" nằm ở
-- unparsed_messages.ai_resolved_at, KHÔNG trên transactions (authenticated UPDATE được mọi cột transactions).
-- Thứ tự deploy: db push rồi deploy edge functions (phase 3/4).

-- ---------------------------------------------------------------------------
-- 1. user_settings: opt-in (mặc định TẮT). Client chỉ bật/tắt hai cờ; ai_consent_at do trigger đặt.
-- ---------------------------------------------------------------------------
alter table public.user_settings
  add column if not exists ai_classify_enabled  boolean not null default false,
  add column if not exists ai_autowrite_enabled boolean not null default false,
  add column if not exists ai_consent_at        timestamptz;

alter table public.user_settings drop constraint if exists ai_autowrite_requires_classify;
alter table public.user_settings
  add constraint ai_autowrite_requires_classify check (not ai_autowrite_enabled or ai_classify_enabled);

create or replace function public.user_settings_ai_flags()
returns trigger
language plpgsql
set search_path = public
as $$
begin
  if new.ai_classify_enabled and not old.ai_classify_enabled then
    new.ai_consent_at := now();
  end if;
  -- Chỉ khi vừa TẮT classify mới tự tắt autowrite; bật autowrite khi classify đang tắt vẫn đụng CHECK (23514).
  if old.ai_classify_enabled and not new.ai_classify_enabled then
    new.ai_autowrite_enabled := false;
  end if;
  return new;
end;
$$;
revoke all on function public.user_settings_ai_flags() from public, anon, authenticated;

drop trigger if exists trg_user_settings_ai_flags on public.user_settings;
create trigger trg_user_settings_ai_flags
  before update on public.user_settings
  for each row execute function public.user_settings_ai_flags();

grant update (ai_classify_enabled, ai_autowrite_enabled) on public.user_settings to authenticated;

-- ---------------------------------------------------------------------------
-- 2. unparsed_messages: kết quả AI. Client chỉ ĐỌC (grant update cột vẫn chỉ resolved/kind/transaction_id).
-- ---------------------------------------------------------------------------
alter table public.unparsed_messages
  add column if not exists ai_kind          text
    check (ai_kind in ('transaction', 'card_reminder', 'promo', 'unknown')),
  add column if not exists ai_suggested     boolean not null default false,
  add column if not exists ai_draft         jsonb,
  add column if not exists ai_classified_at timestamptz,
  add column if not exists ai_attempts      smallint not null default 0,
  add column if not exists ai_resolved_at   timestamptz,
  add column if not exists ai_undone_at     timestamptz;

comment on column public.unparsed_messages.ai_suggested is
  'AI đã đổi suggested_kind — chỉ để đo; purge promo 7 ngày KHÔNG đọc cột này.';

create index if not exists unparsed_ai_candidates_idx
  on public.unparsed_messages (received_at)
  where not resolved and kind is null and ai_classified_at is null;

-- ---------------------------------------------------------------------------
-- 3. ai_classify_jobs: 1 dòng = 1 lần claim (lease + quota đêm). Không raw_text. RLS bật, KHÔNG policy.
-- ---------------------------------------------------------------------------
create table if not exists public.ai_classify_jobs (
  id          uuid primary key default gen_random_uuid(),
  status      text not null default 'in_progress' check (status in ('in_progress', 'done', 'expired')),
  message_ids uuid[] not null,
  msg_count   int not null check (msg_count > 0),
  model       text check (char_length(model) <= 100),
  night       date not null,
  claimed_at  timestamptz not null default now(),
  expires_at  timestamptz not null,
  ended_at    timestamptz,
  stats       jsonb
);
alter table public.ai_classify_jobs enable row level security;
revoke all on public.ai_classify_jobs from public, anon, authenticated;
grant select, insert, update on public.ai_classify_jobs to service_role;
create index if not exists ai_classify_jobs_night_idx on public.ai_classify_jobs (night);
create index if not exists ai_classify_jobs_status_expires_idx on public.ai_classify_jobs (status, expires_at);

-- ---------------------------------------------------------------------------
-- 4. guard_unparsed_update: giữ 2 nhánh cũ + ngoại lệ HẸP cho Hoàn tác AI (resolved true -> false).
-- Cần cả GUC transaction-local lẫn role ≠ authenticated/anon: client tự set_config vẫn không mở lại được tin.
-- ---------------------------------------------------------------------------
create or replace function public.guard_unparsed_update()
returns trigger
language plpgsql
set search_path = public
as $$
begin
  if old.reason = 'no_credit' and not old.resolved and new.resolved
     and current_user in ('authenticated', 'anon') then
    raise exception 'message held: chờ nạp credit' using errcode = '22023';
  end if;
  if old.resolved and (new.resolved is distinct from old.resolved
     or new.kind is distinct from old.kind
     or new.transaction_id is distinct from old.transaction_id) then
    -- Ngoại lệ 1: FK `on delete set null` khi giao dịch liên kết bị xoá.
    -- Ngoại lệ 2: undo_ai_resolution (mở lại tin do AI ghi).
    if not ((new.transaction_id is null and old.transaction_id is not null
             and new.resolved = old.resolved and new.kind is not distinct from old.kind)
         or (not new.resolved and new.kind is null and new.transaction_id is null
             and current_setting('app.ai_undo', true) = 'on'
             and current_user not in ('authenticated', 'anon'))) then
      raise exception 'unparsed message already resolved' using errcode = '22023';
    end if;
  end if;
  return new;
end;
$$;

-- ---------------------------------------------------------------------------
-- 5. ai_claim_candidates: worker xin việc. Lock toàn cục, lease, rate limit, trần đêm TỔNG + trần mỗi user.
-- Đêm = ngày dương lịch ICT. Quota đếm cả job expired (tin của lease hỏng chờ đêm sau).
-- Lỗi: 22023 tham số sai | 54000 quá số lần claim/giờ.
-- ---------------------------------------------------------------------------
create or replace function public.ai_claim_candidates(
  p_limit               int,
  p_max_per_run         int,
  p_max_per_user        int,
  p_window_days         int,
  p_max_attempts        int,
  p_lease_minutes       int,
  p_max_claims_per_hour int,
  p_model               text default null
)
returns jsonb
language plpgsql
volatile
security invoker
set search_path = public
as $$
declare
  v_night     date := (now() at time zone 'Asia/Ho_Chi_Minh')::date;
  v_used      int;
  v_remaining int;
  v_ids       uuid[];
  v_job       uuid;
  v_msgs      jsonb;
begin
  if coalesce(p_limit, 0) <= 0 or coalesce(p_max_per_run, 0) <= 0 or coalesce(p_max_per_user, 0) <= 0
     or coalesce(p_window_days, 0) <= 0 or coalesce(p_max_attempts, 0) <= 0
     or coalesce(p_lease_minutes, 0) <= 0 or coalesce(p_max_claims_per_hour, 0) <= 0 then
    raise exception 'ai_claim_candidates: all limits must be positive' using errcode = '22023';
  end if;

  perform pg_advisory_xact_lock(hashtext('ai_claim'));

  update public.ai_classify_jobs
     set status = 'expired', ended_at = now()
   where status = 'in_progress' and expires_at <= now();

  if (select count(*) from public.ai_classify_jobs where claimed_at > now() - interval '1 hour')
       >= p_max_claims_per_hour then
    raise exception 'ai claim rate limit' using errcode = '54000';
  end if;

  select coalesce(sum(msg_count), 0) into v_used from public.ai_classify_jobs where night = v_night;
  v_remaining := p_max_per_run - v_used;
  if v_remaining <= 0 then
    return jsonb_build_object('job_id', null, 'messages', '[]'::jsonb);
  end if;

  with used_user as (
    select m.user_id, count(distinct m.id) as n
      from public.ai_classify_jobs j
      join public.unparsed_messages m on m.id = any (j.message_ids)
     where j.night = v_night
     group by m.user_id
  ), cand as (
    select m.id, m.received_at,
           row_number() over (partition by m.user_id order by m.received_at, m.id) as rn,
           coalesce(uu.n, 0) as used
      from public.unparsed_messages m
      join public.user_settings s
        on s.user_id = m.user_id and s.ai_classify_enabled and s.suspended_at is null
      left join used_user uu on uu.user_id = m.user_id
     where not m.resolved and m.kind is null
       and m.reason in ('no_match', 'invalid_parse', 'invalid_payload')
       and m.ai_classified_at is null
       and m.ai_attempts < p_max_attempts
       and m.received_at > now() - make_interval(days => p_window_days)
       and m.raw_text <> ''
       and not exists (select 1 from public.ai_classify_jobs j
                        where j.status = 'in_progress' and j.expires_at > now() and m.id = any (j.message_ids))
  )
  select array_agg(id order by received_at, id) into v_ids from (
    select id, received_at from cand
     where rn <= p_max_per_user - used
     order by received_at, id
     limit least(p_limit, v_remaining)
  ) pick;

  if v_ids is null then
    return jsonb_build_object('job_id', null, 'messages', '[]'::jsonb);
  end if;

  insert into public.ai_classify_jobs (message_ids, msg_count, model, night, expires_at)
  values (v_ids, cardinality(v_ids), left(p_model, 100), v_night, now() + make_interval(mins => p_lease_minutes))
  returning id into v_job;

  update public.unparsed_messages set ai_attempts = ai_attempts + 1 where id = any (v_ids);

  select coalesce(jsonb_agg(jsonb_build_object(
           'id', m.id, 'user_id', m.user_id, 'raw_text', m.raw_text, 'source', m.source,
           'received_at', m.received_at, 'suggested_kind', m.suggested_kind,
           'owner_names', to_jsonb(coalesce(s.owner_names, '{}'))) order by m.received_at, m.id), '[]'::jsonb)
    into v_msgs
    from public.unparsed_messages m
    left join public.user_settings s on s.user_id = m.user_id
   where m.id = any (v_ids);

  return jsonb_build_object('job_id', v_job, 'messages', v_msgs);
end;
$$;

-- ---------------------------------------------------------------------------
-- 6. ai_resolve_unparsed: auto-ghi (lớp thứ hai sau cờ env). Chỉ bọc resolve_unparsed_charged (trừ 1 credit, kiểm khoá...).
-- Lỗi thêm: 42501 user chưa bật auto-ghi.
-- ---------------------------------------------------------------------------
create or replace function public.ai_resolve_unparsed(p_user uuid, p_msg_id uuid, p_kind text, p_tx jsonb)
returns uuid
language plpgsql
volatile
security invoker
set search_path = public
as $$
declare
  v_tx_id uuid;
begin
  if not exists (select 1 from public.user_settings
                  where user_id = p_user and ai_classify_enabled and ai_autowrite_enabled) then
    raise exception 'ai autowrite not enabled' using errcode = '42501';
  end if;
  if p_kind not in ('normal', 'internal_transfer') then
    raise exception 'ai may only write normal / internal_transfer' using errcode = '22023';
  end if;

  v_tx_id := public.resolve_unparsed_charged(p_user, p_msg_id, p_kind, p_tx);

  update public.unparsed_messages set ai_resolved_at = now() where id = p_msg_id and user_id = p_user;
  return v_tx_id;
end;
$$;

-- ---------------------------------------------------------------------------
-- 7. undo_ai_resolution: Hoàn tác giao dịch do AI ghi trong cửa sổ p_window_days (kẹp 1..30).
-- Trả true nếu đã hoàn 1 credit (false: user unlimited / không có dòng usage).
-- Lỗi: P0002 không có tin AI ghi tương ứng của user | 55000 quá cửa sổ. Thứ tự khoá: số dư rồi tin.
-- ---------------------------------------------------------------------------
create or replace function public.undo_ai_resolution(p_user uuid, p_tx_id uuid, p_window_days int)
returns boolean
language plpgsql
volatile
security invoker
set search_path = public
as $$
declare
  v_days int := least(greatest(coalesce(p_window_days, 7), 1), 30);
  v_msg  public.unparsed_messages%rowtype;
begin
  perform public._ensure_credit_account(p_user);
  perform 1 from public.credit_balances where user_id = p_user for update;

  select * into v_msg from public.unparsed_messages
   where transaction_id = p_tx_id and user_id = p_user and ai_resolved_at is not null for update;
  if not found then
    raise exception 'ai-resolved message not found' using errcode = 'P0002';
  end if;
  if v_msg.ai_resolved_at < now() - make_interval(days => v_days) then
    raise exception 'undo window expired' using errcode = '55000';
  end if;

  perform set_config('app.ai_undo', 'on', true);
  delete from public.transactions where id = p_tx_id and user_id = p_user;

  update public.unparsed_messages
     set resolved = false, kind = null, transaction_id = null,
         ai_resolved_at = null, ai_draft = null, ai_undone_at = now()
   where id = v_msg.id;

  if exists (select 1 from public.credit_ledger
              where user_id = p_user and kind = 'usage' and ref = p_tx_id::text) then
    return public._apply_credit(p_user, 1, 'refund', p_tx_id::text);
  end if;
  return false;
end;
$$;

-- ---------------------------------------------------------------------------
-- 8. Quyền: chỉ service_role.
-- ---------------------------------------------------------------------------
revoke all on function public.ai_claim_candidates(int, int, int, int, int, int, int, text) from public, anon, authenticated;
revoke all on function public.ai_resolve_unparsed(uuid, uuid, text, jsonb) from public, anon, authenticated;
revoke all on function public.undo_ai_resolution(uuid, uuid, int) from public, anon, authenticated;
grant execute on function public.ai_claim_candidates(int, int, int, int, int, int, int, text) to service_role;
grant execute on function public.ai_resolve_unparsed(uuid, uuid, text, jsonb) to service_role;
grant execute on function public.undo_ai_resolution(uuid, uuid, int) to service_role;

comment on function public.ai_claim_candidates(int, int, int, int, int, int, int, text) is
  'Worker AI xin tin: lock, lease, rate limit, trần đêm tổng + mỗi user. Chỉ service_role.';
comment on function public.undo_ai_resolution(uuid, uuid, int) is
  'Hoàn tác giao dịch AI ghi (xoá tx, mở lại tin, hoàn 1 credit). Chỉ service_role qua resolve-unparsed.';
