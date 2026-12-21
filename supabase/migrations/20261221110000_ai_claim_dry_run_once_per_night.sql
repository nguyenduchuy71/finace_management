-- Dry-run claim lặp (prod 2026-12-21): probe chỉ ghi ai_kind, không đặt ai_classified_at và (p_count_attempt=false) không tăng
-- ai_attempts -> tin vẫn là ứng viên, cùng ~20 tin bị claim 10 lần/đêm tới hết quota. Dry-run giờ chỉ claim tin CHƯA nằm
-- trong job nào cùng đêm (night ICT). Real mode giữ nguyên (ai_classified_at / ai_attempts đã chặn). Chữ ký không đổi.

create or replace function public.ai_claim_candidates(
  p_limit               int,
  p_max_per_run         int,
  p_max_per_user        int,
  p_window_days         int,
  p_max_attempts        int,
  p_lease_minutes       int,
  p_max_claims_per_hour int,
  p_model               text default null,
  p_count_attempt       boolean default true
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
       -- Dry-run: mỗi tin tối đa 1 lần/đêm (probe không đánh dấu tin, nếu không sẽ claim lại tới hết quota).
       and (p_count_attempt or not exists (select 1 from public.ai_classify_jobs j
                                            where j.night = v_night and m.id = any (j.message_ids)))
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

  -- Dry-run (p_count_attempt = false): đo mà không đốt lượt thử, để tin còn phân loại được khi tắt dry-run.
  update public.unparsed_messages set ai_attempts = ai_attempts + 1 where id = any (v_ids) and p_count_attempt;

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

revoke all on function public.ai_claim_candidates(int, int, int, int, int, int, int, text, boolean) from public, anon, authenticated;
grant execute on function public.ai_claim_candidates(int, int, int, int, int, int, int, text, boolean) to service_role;
comment on function public.ai_claim_candidates(int, int, int, int, int, int, int, text, boolean) is
  'Worker AI xin tin: lock, lease, rate limit, trần đêm tổng + mỗi user. p_count_attempt=false cho dry-run (mỗi tin tối đa 1 lần/đêm). Chỉ service_role.';
