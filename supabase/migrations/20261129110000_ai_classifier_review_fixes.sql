-- Review fixes cho 20261129100000 (code-reviewer-261129-phase-01): C1 M1 M2 M3 m4.
-- C1: user xoá giao dịch AI ghi = Hoàn tác (hoàn 1 credit đúng 1 lần, quyết định 2026-11-29) -> lưu ai_tx_id (KHÔNG FK).
-- M1: ai_resolve_unparsed đòi tin đã được AI phân loại là 'transaction'. M2: guard dựa trên cột đánh dấu, bỏ GUC.
-- M3: undo kiểm khoá user. m4: hashtextextended cho advisory lock. Signature các hàm KHÔNG đổi.

alter table public.unparsed_messages add column if not exists ai_tx_id uuid;
comment on column public.unparsed_messages.ai_tx_id is
  'Id giao dịch do AI ghi — KHÔNG FK để còn sau khi user xoá giao dịch (Hoàn tác vẫn hoàn credit + mở lại tin).';
update public.unparsed_messages set ai_tx_id = transaction_id where ai_resolved_at is not null and ai_tx_id is null;

-- M2: ngoại lệ mở lại tin chỉ khi đang là tin AI ghi và lần cập nhật gỡ ai_resolved_at + đặt ai_undone_at
-- (cột client không ghi được), vẫn loại authenticated/anon.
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
             and old.ai_resolved_at is not null and new.ai_resolved_at is null and new.ai_undone_at is not null
             and current_user not in ('authenticated', 'anon'))) then
      raise exception 'unparsed message already resolved' using errcode = '22023';
    end if;
  end if;
  return new;
end;
$$;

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

  perform pg_advisory_xact_lock(hashtextextended('ai_claim', 0));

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
  -- Hợp đồng claim: tin phải đã được AI phân loại là giao dịch và thuộc phạm vi AI.
  if not exists (select 1 from public.unparsed_messages
                  where id = p_msg_id and user_id = p_user and not resolved and kind is null
                    and ai_kind = 'transaction' and ai_classified_at is not null
                    and reason in ('no_match', 'invalid_parse', 'invalid_payload')) then
    raise exception 'message not AI-classified as transaction' using errcode = '22023';
  end if;

  v_tx_id := public.resolve_unparsed_charged(p_user, p_msg_id, p_kind, p_tx);

  update public.unparsed_messages set ai_resolved_at = now(), ai_tx_id = v_tx_id where id = p_msg_id and user_id = p_user;
  return v_tx_id;
end;
$$;

-- Undo theo tin (tìm bằng ai_tx_id): giao dịch có thể đã bị user xoá -> chỉ hoàn credit + mở lại tin.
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
  if exists (select 1 from public.user_settings where user_id = p_user and suspended_at is not null) then
    raise exception 'user suspended' using errcode = '42501';
  end if;
  perform public._ensure_credit_account(p_user);
  perform 1 from public.credit_balances where user_id = p_user for update;

  select * into v_msg from public.unparsed_messages
   where ai_tx_id = p_tx_id and user_id = p_user and ai_resolved_at is not null for update;
  if not found then
    raise exception 'ai-resolved message not found' using errcode = 'P0002';
  end if;
  if v_msg.ai_resolved_at < now() - make_interval(days => v_days) then
    raise exception 'undo window expired' using errcode = '55000';
  end if;

  delete from public.transactions where id = p_tx_id and user_id = p_user;   -- 0 dòng nếu user đã xoá

  update public.unparsed_messages
     set resolved = false, kind = null, transaction_id = null,
         ai_resolved_at = null, ai_tx_id = null, ai_draft = null, ai_undone_at = now()
   where id = v_msg.id;

  if exists (select 1 from public.credit_ledger
              where user_id = p_user and kind = 'usage' and ref = p_tx_id::text) then
    return public._apply_credit(p_user, 1, 'refund', p_tx_id::text);
  end if;
  return false;
end;
$$;
