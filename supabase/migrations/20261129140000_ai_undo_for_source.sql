-- Review phase 4-6 M1 (user chốt 2026-11-29): xoá thẻ / tài khoản tự hoàn credit cho giao dịch AI ghi còn trong cửa sổ Hoàn tác.
-- delete_credit_card / delete_bank_account là RPC invoker của `authenticated` — không ghi được sổ cái (_apply_credit chỉ service_role,
-- cấm security definer) -> web gọi RPC service_role mới này (qua edge function resolve-unparsed) TRƯỚC khi xoá.
-- Logic hoàn tác dùng chung 1 helper với undo_ai_resolution (không nhân đôi).

-- Lõi: xoá giao dịch (nếu còn), mở lại tin, hoàn 1 credit đúng 1 lần. Người gọi đã khoá số dư + dòng tin và kiểm cửa sổ.
create or replace function public._undo_ai_core(p_user uuid, p_msg_id uuid, p_tx_id uuid)
returns boolean
language plpgsql
volatile
security invoker
set search_path = public
as $$
begin
  delete from public.transactions where id = p_tx_id and user_id = p_user;   -- 0 dòng nếu user đã xoá

  update public.unparsed_messages
     set resolved = false, kind = null, transaction_id = null,
         ai_resolved_at = null, ai_tx_id = null, ai_draft = null, ai_undone_at = now()
   where id = p_msg_id;

  if exists (select 1 from public.credit_ledger
              where user_id = p_user and kind = 'usage' and ref = p_tx_id::text) then
    return public._apply_credit(p_user, 1, 'refund', p_tx_id::text);
  end if;
  return false;
end;
$$;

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
  return public._undo_ai_core(p_user, v_msg.id, p_tx_id);
end;
$$;

-- Hoàn tác mọi giao dịch AI ghi (còn trong cửa sổ) của MỘT thẻ hoặc MỘT tài khoản của p_user. Trả số credit đã hoàn
-- (unlimited / đã hoàn trước đó = 0). Giao dịch quá cửa sổ không đụng tới (delete RPC xoá như thường, không hoàn).
create or replace function public.undo_ai_for_source(p_user uuid, p_card_id uuid, p_account_id uuid, p_window_days int)
returns int
language plpgsql
volatile
security invoker
set search_path = public
as $$
declare
  v_days int := least(greatest(coalesce(p_window_days, 7), 1), 30);
  v_msg  record;
  v_n    int := 0;
begin
  if (p_card_id is null) = (p_account_id is null) then
    raise exception 'exactly one of card / account required' using errcode = '22023';
  end if;
  if exists (select 1 from public.user_settings where user_id = p_user and suspended_at is not null) then
    raise exception 'user suspended' using errcode = '42501';
  end if;
  perform public._ensure_credit_account(p_user);
  perform 1 from public.credit_balances where user_id = p_user for update;

  for v_msg in
    select m.id, m.ai_tx_id from public.unparsed_messages m
     where m.user_id = p_user and m.ai_resolved_at is not null and m.ai_tx_id is not null
       and m.ai_resolved_at >= now() - make_interval(days => v_days)
       and exists (select 1 from public.transactions t
                    where t.id = m.ai_tx_id and t.user_id = p_user
                      and (t.card_id = p_card_id or t.account_id = p_account_id))
     order by m.ai_resolved_at
       for update of m
  loop
    if public._undo_ai_core(p_user, v_msg.id, v_msg.ai_tx_id) then v_n := v_n + 1; end if;
  end loop;
  return v_n;
end;
$$;

revoke all on function public._undo_ai_core(uuid, uuid, uuid) from public, anon, authenticated;
revoke all on function public.undo_ai_for_source(uuid, uuid, uuid, int) from public, anon, authenticated;
grant execute on function public._undo_ai_core(uuid, uuid, uuid) to service_role;
grant execute on function public.undo_ai_for_source(uuid, uuid, uuid, int) to service_role;
