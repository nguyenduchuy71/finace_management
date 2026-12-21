-- Kiểm tra RLS / ràng buộc của migration 20261221100000_card_spend_targets.sql (mục tiêu cà thẻ,
-- trạng thái theo kỳ, xác nhận hoàn tiền), gồm các ca CHÉO 2 USER.
--
-- Chạy như card-crud-rls.sql (xem hướng dẫn ở đầu file đó): Postgres 17 TẠM, áp stub + toàn bộ
-- migration, rồi:
--   $P -f - < supabase/tests/card-spend-targets-rls.sql | grep -E "PASS|FAIL|ERROR"
-- File tự chứa (helper t.*, ID riêng), chỉ chạy MỘT lần trên mỗi DB.
\set ON_ERROR_STOP on
create schema if not exists t;
create or replace function t.state(role_name text, uid uuid, stmt text) returns text language plpgsql as $$
declare got text := 'ok';
begin
  execute format('set local role %I', role_name);
  perform set_config('request.jwt.claim.sub', coalesce(uid::text,''), true);
  begin execute stmt; exception when others then got := sqlstate; end;
  reset role;
  return got;
end $$;
create or replace function t.val(role_name text, uid uuid, q text) returns text language plpgsql as $$
declare r text;
begin
  execute format('set local role %I', role_name);
  perform set_config('request.jwt.claim.sub', coalesce(uid::text,''), true);
  execute q into r;
  reset role;
  return r;
end $$;
create or replace function t.check(label text, got text, want text) returns void language plpgsql as $$
begin
  if got is distinct from want then raise exception 'FAIL %: want [%] got [%]', label, want, got; end if;
  raise notice 'PASS %', label;
end $$;

insert into auth.users values ('aaaaaaaa-0000-4000-a000-0000000000e1'),('bbbbbbbb-0000-4000-a000-0000000000e2')
  on conflict do nothing;
-- seed (superuser): thẻ A1, A2 của A; thẻ B1 của B; GD hoàn tiền/chi của A và hoàn tiền của B
insert into credit_cards(id,user_id,bank_name,card_name,card_number,card_type,statement_date,payment_due_date) values
 ('cccccccc-e000-4000-a000-000000000001','aaaaaaaa-0000-4000-a000-0000000000e1','LPBank','A1','****e001','visa',5,25),
 ('cccccccc-e000-4000-a000-000000000002','aaaaaaaa-0000-4000-a000-0000000000e1','SHB','A2','****e002','visa',5,25),
 ('cccccccc-e000-4000-a000-000000000003','bbbbbbbb-0000-4000-a000-0000000000e2','VPBank','B1','****e003','visa',5,25);
insert into transactions(id,user_id,bank_name,amount,transaction_date,source_type,card_id,kind) values
 ('dddddddd-e000-4000-a000-000000000001','aaaaaaaa-0000-4000-a000-0000000000e1','LPBank',50000,now(),'credit_card','cccccccc-e000-4000-a000-000000000001','cashback'),
 ('dddddddd-e000-4000-a000-000000000002','aaaaaaaa-0000-4000-a000-0000000000e1','LPBank',-90000,now(),'credit_card','cccccccc-e000-4000-a000-000000000001','normal'),
 ('dddddddd-e000-4000-a000-000000000003','aaaaaaaa-0000-4000-a000-0000000000e1','SHB',30000,now(),'credit_card','cccccccc-e000-4000-a000-000000000002','cashback'),
 ('dddddddd-e000-4000-a000-000000000004','bbbbbbbb-0000-4000-a000-0000000000e2','VPBank',40000,now(),'credit_card','cccccccc-e000-4000-a000-000000000003','cashback'),
 ('dddddddd-e000-4000-a000-000000000005','aaaaaaaa-0000-4000-a000-0000000000e1','LPBank',-20000,now(),'credit_card','cccccccc-e000-4000-a000-000000000001','cashback');

\set A '\'aaaaaaaa-0000-4000-a000-0000000000e1\'::uuid'
\set B '\'bbbbbbbb-0000-4000-a000-0000000000e2\'::uuid'

-- ===== A tạo dữ liệu trên thẻ của mình
select t.check('A tạo mục tiêu MCC trên thẻ mình', t.state('authenticated', :A,
  $$insert into card_spend_targets(id,card_id,label,target_amount,mccs) values ('eeeeeeee-e000-4000-a000-000000000001','cccccccc-e000-4000-a000-000000000001','Ăn uống',3000000,'{5812,5814}')$$), 'ok');
select t.check('A tạo mục tiêu tay chỉ có số GD', t.state('authenticated', :A,
  $$insert into card_spend_targets(id,card_id,label,min_tx_count) values ('eeeeeeee-e000-4000-a000-000000000002','cccccccc-e000-4000-a000-000000000002','Tối thiểu 5 GD',5)$$), 'ok');
select t.check('user_id mặc định = A', (select user_id::text from card_spend_targets where id = 'eeeeeeee-e000-4000-a000-000000000001'),
  'aaaaaaaa-0000-4000-a000-0000000000e1');
select t.check('A đặt trạng thái kỳ', t.state('authenticated', :A,
  $$insert into card_target_checks(target_id,period_start,status) values ('eeeeeeee-e000-4000-a000-000000000001','2026-12-06','done')$$), 'ok');
select t.check('A xác nhận hoàn tiền bằng GD cashback của đúng thẻ', t.state('authenticated', :A,
  $$insert into card_cashback_receipts(card_id,period_start,transaction_id) values ('cccccccc-e000-4000-a000-000000000001','2026-11-06','dddddddd-e000-4000-a000-000000000001')$$), 'ok');
select t.check('A tick tay hoàn tiền (không GD)', t.state('authenticated', :A,
  $$insert into card_cashback_receipts(card_id,period_start) values ('cccccccc-e000-4000-a000-000000000002','2026-11-06')$$), 'ok');
select t.check('A upsert trạng thái (on conflict) đổi sang skipped', t.state('authenticated', :A,
  $$insert into card_target_checks(target_id,period_start,status) values ('eeeeeeee-e000-4000-a000-000000000001','2026-12-06','skipped')
    on conflict (target_id, period_start) do update set status = excluded.status, updated_at = now()$$), 'ok');
select t.check('... status đã đổi', (select status from card_target_checks where target_id = 'eeeeeeee-e000-4000-a000-000000000001'), 'skipped');
select t.check('A đổi target_period của thẻ', t.state('authenticated', :A,
  $$update credit_cards set target_period = 'calendar_month' where id = 'cccccccc-e000-4000-a000-000000000002'$$), 'ok');
select t.check('... target_period đã lưu, thẻ khác giữ mặc định', (select string_agg(target_period, ',' order by card_name)
  from credit_cards where id in ('cccccccc-e000-4000-a000-000000000001','cccccccc-e000-4000-a000-000000000002')), 'statement_cycle,calendar_month');

-- ===== B không thấy / không sửa được dữ liệu của A
select t.check('B đọc: 0 dòng ở cả 3 bảng', t.val('authenticated', :B,
  $$select ((select count(*) from card_spend_targets) + (select count(*) from card_target_checks) + (select count(*) from card_cashback_receipts))::text$$), '0');
select t.check('B update mục tiêu của A -> 0 dòng', t.val('authenticated', :B,
  $$with u as (update card_spend_targets set label = 'x' returning 1) select count(*)::text from u$$), '0');
select t.check('B delete check/receipt của A -> 0 dòng', t.val('authenticated', :B,
  $$with d1 as (delete from card_target_checks returning 1), d2 as (delete from card_cashback_receipts returning 1)
    select ((select count(*) from d1) + (select count(*) from d2))::text$$), '0');
select t.check('B insert mục tiêu vào thẻ A -> 42501', t.state('authenticated', :B,
  $$insert into card_spend_targets(card_id,label,target_amount) values ('cccccccc-e000-4000-a000-000000000001','x',1)$$), '42501');
select t.check('B giả user_id = A -> 42501', t.state('authenticated', :B,
  $$insert into card_spend_targets(user_id,card_id,label,target_amount) values ('aaaaaaaa-0000-4000-a000-0000000000e1','cccccccc-e000-4000-a000-000000000001','x',1)$$), '42501');
select t.check('B insert check vào mục tiêu A -> 42501', t.state('authenticated', :B,
  $$insert into card_target_checks(target_id,period_start,status) values ('eeeeeeee-e000-4000-a000-000000000002','2026-12-06','done')$$), '42501');
select t.check('B insert receipt vào thẻ A -> 42501', t.state('authenticated', :B,
  $$insert into card_cashback_receipts(card_id,period_start) values ('cccccccc-e000-4000-a000-000000000001','2026-10-06')$$), '42501');
select t.check('B receipt thẻ B trỏ GD của A -> 42501', t.state('authenticated', :B,
  $$insert into card_cashback_receipts(card_id,period_start,transaction_id) values ('cccccccc-e000-4000-a000-000000000003','2026-11-06','dddddddd-e000-4000-a000-000000000003')$$), '42501');
select t.check('B receipt thẻ B trỏ GD cashback của B -> ok', t.state('authenticated', :B,
  $$insert into card_cashback_receipts(card_id,period_start,transaction_id) values ('cccccccc-e000-4000-a000-000000000003','2026-11-06','dddddddd-e000-4000-a000-000000000004')$$), 'ok');
select t.check('B chuyển mục tiêu của mình sang thẻ A (update) -> 42501', t.state('authenticated', :B,
  $$insert into card_spend_targets(id,card_id,label,target_amount) values ('eeeeeeee-e000-4000-a000-000000000009','cccccccc-e000-4000-a000-000000000003','B',1)$$)
  || t.state('authenticated', :B, $$update card_spend_targets set card_id = 'cccccccc-e000-4000-a000-000000000001' where id = 'eeeeeeee-e000-4000-a000-000000000009'$$),
  'ok42501');
select t.check('B update target_period thẻ A -> 0 dòng', t.val('authenticated', :B,
  $$with u as (update credit_cards set target_period = 'calendar_month' where id = 'cccccccc-e000-4000-a000-000000000001' returning 1) select count(*)::text from u$$), '0');

-- ===== receipt: GD phải là cashback và của đúng thẻ
select t.check('A receipt trỏ GD kind normal -> 42501', t.state('authenticated', :A,
  $$insert into card_cashback_receipts(card_id,period_start,transaction_id) values ('cccccccc-e000-4000-a000-000000000001','2026-10-06','dddddddd-e000-4000-a000-000000000002')$$), '42501');
select t.check('A receipt trỏ GD cashback số tiền âm -> 42501', t.state('authenticated', :A,
  $$insert into card_cashback_receipts(card_id,period_start,transaction_id) values ('cccccccc-e000-4000-a000-000000000001','2026-10-06','dddddddd-e000-4000-a000-000000000005')$$), '42501');
select t.check('A receipt thẻ A1 trỏ GD cashback của thẻ A2 -> 42501', t.state('authenticated', :A,
  $$insert into card_cashback_receipts(card_id,period_start,transaction_id) values ('cccccccc-e000-4000-a000-000000000001','2026-10-06','dddddddd-e000-4000-a000-000000000003')$$), '42501');
select t.check('A update receipt sang GD của thẻ khác -> 42501', t.state('authenticated', :A,
  $$update card_cashback_receipts set transaction_id = 'dddddddd-e000-4000-a000-000000000003' where card_id = 'cccccccc-e000-4000-a000-000000000001'$$), '42501');
select t.check('1 GD gắn 2 receipt (kỳ khác) -> 23505', t.state('authenticated', :A,
  $$insert into card_cashback_receipts(card_id,period_start,transaction_id) values ('cccccccc-e000-4000-a000-000000000001','2026-10-06','dddddddd-e000-4000-a000-000000000001')$$), '23505');

-- ===== CHECK constraints
select t.check('mccs 3 chữ số -> 23514', t.state('authenticated', :A,
  $$insert into card_spend_targets(card_id,label,target_amount,mccs) values ('cccccccc-e000-4000-a000-000000000001','x',1,'{581}')$$), '23514');
select t.check('mccs 5 chữ số -> 23514', t.state('authenticated', :A,
  $$insert into card_spend_targets(card_id,label,target_amount,mccs) values ('cccccccc-e000-4000-a000-000000000001','x',1,'{58145}')$$), '23514');
select t.check('mccs có chữ -> 23514', t.state('authenticated', :A,
  $$insert into card_spend_targets(card_id,label,target_amount,mccs) values ('cccccccc-e000-4000-a000-000000000001','x',1,'{58a4}')$$), '23514');
select t.check('mccs 11 phần tử -> 23514', t.state('authenticated', :A,
  $$insert into card_spend_targets(card_id,label,target_amount,mccs) values ('cccccccc-e000-4000-a000-000000000001','x',1,
    '{1000,1001,1002,1003,1004,1005,1006,1007,1008,1009,1010}')$$), '23514');
select t.check('mccs 10 phần tử -> ok', t.state('authenticated', :A,
  $$insert into card_spend_targets(card_id,label,target_amount,mccs) values ('cccccccc-e000-4000-a000-000000000001','ten',1,
    '{1000,1001,1002,1003,1004,1005,1006,1007,1008,1009}')$$), 'ok');
select t.check('thiếu cả số tiền lẫn số GD -> 23514', t.state('authenticated', :A,
  $$insert into card_spend_targets(card_id,label) values ('cccccccc-e000-4000-a000-000000000001','x')$$), '23514');
select t.check('nhãn chỉ khoảng trắng -> 23514', t.state('authenticated', :A,
  $$insert into card_spend_targets(card_id,label,target_amount) values ('cccccccc-e000-4000-a000-000000000001','   ',1)$$), '23514');
select t.check('số tiền 0 -> 23514', t.state('authenticated', :A,
  $$insert into card_spend_targets(card_id,label,target_amount) values ('cccccccc-e000-4000-a000-000000000001','x',0)$$), '23514');
select t.check('status lạ -> 23514', t.state('authenticated', :A,
  $$insert into card_target_checks(target_id,period_start,status) values ('eeeeeeee-e000-4000-a000-000000000002','2026-12-06','pending')$$), '23514');
select t.check('target_period lạ -> 23514', t.state('authenticated', :A,
  $$update credit_cards set target_period = 'weekly' where id = 'cccccccc-e000-4000-a000-000000000001'$$), '23514');
select t.check('trùng (target_id, period_start) -> 23505', t.state('authenticated', :A,
  $$insert into card_target_checks(target_id,period_start,status) values ('eeeeeeee-e000-4000-a000-000000000001','2026-12-06','done')$$), '23505');
select t.check('trùng (card_id, period_start) receipt -> 23505', t.state('authenticated', :A,
  $$insert into card_cashback_receipts(card_id,period_start) values ('cccccccc-e000-4000-a000-000000000002','2026-11-06')$$), '23505');

-- ===== anon
select t.check('anon select mục tiêu -> 42501', t.state('anon', null, $$select count(*) from card_spend_targets$$), '42501');
select t.check('anon select receipt -> 42501', t.state('anon', null, $$select count(*) from card_cashback_receipts$$), '42501');

-- ===== xoá GD hoàn tiền: receipt còn, transaction_id về null
delete from transactions where id = 'dddddddd-e000-4000-a000-000000000004';
select t.check('xoá GD -> receipt B còn, transaction_id null', (select (transaction_id is null)::text from card_cashback_receipts
  where card_id = 'cccccccc-e000-4000-a000-000000000003'), 'true');

-- ===== user bị khoá
update user_settings set suspended_at = now() where user_id = :B;
select t.check('B bị khoá: select 0 dòng', t.val('authenticated', :B,
  $$select ((select count(*) from card_spend_targets) + (select count(*) from card_cashback_receipts))::text$$), '0');
select t.check('B bị khoá: insert mục tiêu -> 42501', t.state('authenticated', :B,
  $$insert into card_spend_targets(card_id,label,target_amount) values ('cccccccc-e000-4000-a000-000000000003','x',1)$$), '42501');
update user_settings set suspended_at = null where user_id = :B;

-- ===== delete_credit_card: mục tiêu, trạng thái kỳ, receipt của thẻ biến mất
select t.check('A xoá thẻ A1 qua RPC', t.state('authenticated', :A, $$select public.delete_credit_card('cccccccc-e000-4000-a000-000000000001')$$), 'ok');
select t.check('... không còn mục tiêu/check/receipt của A1', (select ((select count(*) from card_spend_targets where card_id = 'cccccccc-e000-4000-a000-000000000001')
  + (select count(*) from card_target_checks where target_id = 'eeeeeeee-e000-4000-a000-000000000001')
  + (select count(*) from card_cashback_receipts where card_id = 'cccccccc-e000-4000-a000-000000000001'))::text), '0');
select t.check('... dữ liệu thẻ A2 còn nguyên', (select ((select count(*) from card_spend_targets where card_id = 'cccccccc-e000-4000-a000-000000000002')
  + (select count(*) from card_cashback_receipts where card_id = 'cccccccc-e000-4000-a000-000000000002'))::text), '2');
