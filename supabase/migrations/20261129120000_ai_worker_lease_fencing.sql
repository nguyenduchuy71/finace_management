-- Phase 3 (ai-worker): lease fencing cho mọi đường ghi của worker (code-reviewer-261129-phase-01 m1).
-- Worker chỉ được ghi kết quả cho tin thuộc JOB của nó còn lease sống (in_progress, expires_at > now()); worker cũ
-- báo muộn sau khi lease hết hạn / tin bị claim lại bị từ chối ngay trong DB, không dựa vào edge function.
-- ai_resolve_unparsed ĐỔI chữ ký (thêm p_job_id): bản 4 tham số bị DROP để không còn đường ghi không rào.
-- Thứ tự deploy: db push rồi deploy ai-worker (function cũ chưa tồn tại ở production).

create or replace function public._ai_job_owns(p_job_id uuid, p_msg_id uuid)
returns boolean
language sql
stable
security invoker
set search_path = public
as $$
  select exists (select 1 from public.ai_classify_jobs j
                  where j.id = p_job_id and j.status = 'in_progress' and j.expires_at > now()
                    and p_msg_id = any (j.message_ids));
$$;

-- Ghi kết quả AI lên tin. p_patch (jsonb): ai_kind, suggested_kind?, ai_suggested?, ai_draft?.
-- p_mode: 'final' = đặt ai_classified_at (tin hết hàng đợi) | 'probe' = chỉ ai_kind (dry-run, tin vẫn trong hàng đợi)
--         | 'amend' = chỉ thay ai_draft của tin đã phân loại (fallback sau khi auto-ghi lỗi).
-- Trả true nếu đã ghi; false: lease mất / user tắt AI hoặc bị khoá / tin đã xử lý (idempotent: gửi lại không đổi gì).
create or replace function public.ai_apply_result(p_job_id uuid, p_msg_id uuid, p_patch jsonb, p_mode text default 'final')
returns boolean
language plpgsql
volatile
security invoker
set search_path = public
as $$
declare
  v_user uuid;
  v_n    int;
begin
  if p_mode not in ('final', 'probe', 'amend') then
    raise exception 'ai_apply_result: bad mode' using errcode = '22023';
  end if;
  if not public._ai_job_owns(p_job_id, p_msg_id) then
    return false;
  end if;
  select user_id into v_user from public.unparsed_messages where id = p_msg_id;
  if v_user is null or not exists (select 1 from public.user_settings
        where user_id = v_user and ai_classify_enabled and suspended_at is null) then
    return false;
  end if;

  if p_mode = 'amend' then
    update public.unparsed_messages set ai_draft = p_patch -> 'ai_draft'
     where id = p_msg_id and not resolved and kind is null and ai_resolved_at is null and ai_classified_at is not null;
  elsif p_mode = 'probe' then
    update public.unparsed_messages set ai_kind = p_patch ->> 'ai_kind'
     where id = p_msg_id and not resolved and kind is null and ai_classified_at is null;
  else
    update public.unparsed_messages
       set ai_kind = p_patch ->> 'ai_kind',
           suggested_kind = coalesce(p_patch ->> 'suggested_kind', suggested_kind),
           ai_suggested = coalesce((p_patch ->> 'ai_suggested')::boolean, false),
           ai_draft = case when jsonb_typeof(p_patch -> 'ai_draft') = 'object' then p_patch -> 'ai_draft' else null end,
           ai_classified_at = now()
     where id = p_msg_id and not resolved and kind is null and ai_classified_at is null
       and reason in ('no_match', 'invalid_parse', 'invalid_payload');
  end if;
  get diagnostics v_n = row_count;
  return v_n > 0;
end;
$$;

drop function if exists public.ai_resolve_unparsed(uuid, uuid, text, jsonb);

create or replace function public.ai_resolve_unparsed(p_user uuid, p_msg_id uuid, p_kind text, p_tx jsonb, p_job_id uuid)
returns uuid
language plpgsql
volatile
security invoker
set search_path = public
as $$
declare
  v_tx_id uuid;
begin
  -- Lease sống + tin thuộc job (55000 = lease_lost). Kiểm ĐẦU TIÊN: worker cũ không đụng được vào credit.
  if not public._ai_job_owns(p_job_id, p_msg_id) then
    raise exception 'ai job lease lost' using errcode = '55000';
  end if;
  if not exists (select 1 from public.user_settings
                  where user_id = p_user and ai_classify_enabled and ai_autowrite_enabled) then
    raise exception 'ai autowrite not enabled' using errcode = '42501';
  end if;
  if p_kind not in ('normal', 'internal_transfer') then
    raise exception 'ai may only write normal / internal_transfer' using errcode = '22023';
  end if;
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

revoke all on function public._ai_job_owns(uuid, uuid) from public, anon, authenticated;
revoke all on function public.ai_apply_result(uuid, uuid, jsonb, text) from public, anon, authenticated;
revoke all on function public.ai_resolve_unparsed(uuid, uuid, text, jsonb, uuid) from public, anon, authenticated;
grant execute on function public._ai_job_owns(uuid, uuid) to service_role;
grant execute on function public.ai_apply_result(uuid, uuid, jsonb, text) to service_role;
grant execute on function public.ai_resolve_unparsed(uuid, uuid, text, jsonb, uuid) to service_role;
