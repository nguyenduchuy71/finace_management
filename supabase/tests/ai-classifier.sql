-- Kiểm tra migration 20261129100000_ai_unparsed_classifier.sql (AI nightly classifier: cờ user, cột ai_*, bảng job,
-- ai_claim_candidates, ai_resolve_unparsed, undo_ai_resolution, ngoại lệ guard_unparsed_update, undo_ai_for_source).
--
-- Chạy trên Postgres 17 TẠM (không đụng stack Supabase đang chạy):
--   docker run -d --rm --name scratch-pg17 -e POSTGRES_PASSWORD=x postgres:17-alpine
--   (chờ ~6s)
--   P="docker exec -i scratch-pg17 psql -U postgres -q"
--   $P -v ON_ERROR_STOP=1 < supabase/tests/scratch-stub.sql
--   for f in supabase/migrations/*.sql; do $P -v ON_ERROR_STOP=1 < $f; done
--   $P -f - < supabase/tests/ai-classifier.sql | grep -E "PASS|FAIL|ERROR"
--   docker rm -f scratch-pg17
-- Mỗi ca in PASS hoặc dừng bằng FAIL. File chỉ chạy được MỘT lần trên mỗi DB.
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
create or replace function t.q(sql text) returns text language plpgsql as $$
declare r text; begin execute sql into r; return r; end $$;
create or replace function t.bal(uid uuid) returns text language plpgsql as $$
declare r text; begin select balance::text into r from credit_balances where user_id = uid; return r; end $$;
-- Claim dưới service_role, trả jsonb dạng text. Tham số: limit, per_run, per_user, window, attempts, lease_min, hourly.
create or replace function t.claim(p_limit int, p_run int, p_user int, p_window int default 14, p_att int default 3,
  p_lease int default 30, p_hourly int default 1000) returns jsonb language plpgsql as $$
declare r jsonb;
begin
  set local role service_role;
  r := public.ai_claim_candidates(p_limit, p_run, p_user, p_window, p_att, p_lease, p_hourly, 'test-model');
  reset role;
  return r;
end $$;
create or replace function t.cn(j jsonb) returns text language sql as $$ select jsonb_array_length(j->'messages')::text $$;
-- id rút gọn (2 ký tự cuối) của các tin theo thứ tự trả về.
create or replace function t.cids(j jsonb) returns text language sql as $$
  select coalesce(string_agg(right(m->>'id', 2), ',' order by o), '') from jsonb_array_elements(j->'messages') with ordinality x(m, o) $$;
-- Job sống chứa tin (dùng lại nếu có, không thì tạo) — ai_resolve_unparsed đòi lease (migration 20261129120000).
create or replace function t.job(msg uuid) returns uuid language plpgsql as $$
declare j uuid;
begin
  select id into j from ai_classify_jobs where status = 'in_progress' and expires_at > now() and msg = any (message_ids) limit 1;
  if j is null then
    insert into ai_classify_jobs(message_ids, msg_count, night, expires_at) values (array[msg], 1, current_date, now() + interval '30 minutes') returning id into j;
  end if;
  return j;
end $$;
create or replace function t.airs(uid uuid, msg uuid, kind text, tx text default null) returns text language sql as $$
  select t.state('service_role', null, format($q$select ai_resolve_unparsed(%L, %L, %L, %L::jsonb, %L)$q$, uid, msg, kind, tx, t.job(msg))) $$;
create or replace function t.undo(uid uuid, tx uuid, days int default 7) returns text language plpgsql as $$
declare r text;
begin
  set local role service_role;
  begin r := public.undo_ai_resolution(uid, tx, days)::text; exception when others then r := sqlstate; end;
  reset role;
  return r;
end $$;
create or replace function t.txc(card uuid) returns text language sql as $$
  select jsonb_build_object('amount', -5000, 'transaction_date', '2026-11-29T10:00:00+07:00', 'description', 'ai', 'card_id', card)::text $$;

\set A '\'aaaaaaaa-0000-4000-a000-0000000000a1\'::uuid'
\set B '\'bbbbbbbb-0000-4000-a000-0000000000b2\'::uuid'
\set C '\'cccccccc-0000-4000-a000-0000000000c3\'::uuid'
\set D '\'dddddddd-0000-4000-a000-0000000000d4\'::uuid'
\set E '\'eeeeeeee-0000-4000-a000-0000000000e5\'::uuid'
\set S '\'55555555-0000-4000-a000-000000000005\'::uuid'
\set F '\'f1f1f1f1-0000-4000-a000-0000000000f6\'::uuid'
\set G '\'99999999-0000-4000-a000-000000000009\'::uuid'

insert into auth.users(id) values (:A), (:B), (:C), (:D), (:E), (:S), (:F), (:G);
insert into credit_cards(id,user_id,bank_name,card_name,card_number,card_type,statement_date,payment_due_date)
select u.id, u.id, 'OCB', 'c', '****9586', 'visa', 5, 25 from auth.users u;   -- thẻ có id = id user

-- ===== 1. Cờ user (authenticated chỉ bật/tắt; consent do trigger)
select t.check('cờ mặc định TẮT cho user mới', (select (not ai_classify_enabled and not ai_autowrite_enabled and ai_consent_at is null)::text
  from user_settings where user_id = :F), 'true');
select t.check('user bật classify của mình -> ok, ai_consent_at được đặt', t.state('authenticated', :F,
  $$update user_settings set ai_classify_enabled = true where user_id = auth.uid()$$)
  || t.q($$select (ai_classify_enabled and ai_consent_at is not null)::text from user_settings where user_id = 'f1f1f1f1-0000-4000-a000-0000000000f6'$$), 'oktrue');
select t.check('user ghi ai_consent_at -> 42501', t.state('authenticated', :F,
  $$update user_settings set ai_consent_at = null where user_id = auth.uid()$$), '42501');
select t.check('autowrite khi classify tắt -> 23514', t.state('authenticated', :G,
  $$update user_settings set ai_autowrite_enabled = true where user_id = auth.uid()$$), '23514');
select t.check('user khác không sửa được cờ của người khác (0 dòng)', t.state('authenticated', :F,
  $$update user_settings set ai_classify_enabled = true where user_id = 'f1f1f1f1-0000-4000-a000-0000000000f6' or user_id = '99999999-0000-4000-a000-000000000009'$$)
  || t.q($$select ai_classify_enabled::text from user_settings where user_id = '99999999-0000-4000-a000-000000000009'$$), 'okfalse');
-- :F đang classify = true; reset G rồi kiểm trigger "tắt classify => tắt autowrite"
select t.check('bật autowrite rồi tắt classify -> autowrite tự về false, consent giữ', t.state('authenticated', :F,
  $$update user_settings set ai_autowrite_enabled = true where user_id = auth.uid()$$)
  || t.state('authenticated', :F, $$update user_settings set ai_classify_enabled = false where user_id = auth.uid()$$)
  || t.q($$select (not ai_autowrite_enabled and not ai_classify_enabled and ai_consent_at is not null)::text from user_settings where user_id = 'f1f1f1f1-0000-4000-a000-0000000000f6'$$), 'okoktrue');
select t.check('authenticated update ai_resolved_at / ai_draft trên tin -> 42501', t.state('authenticated', :A,
  $$update unparsed_messages set ai_resolved_at = now() where user_id = auth.uid()$$)
  || t.state('authenticated', :A, $$update unparsed_messages set ai_draft = '{}' where user_id = auth.uid()$$), '4250142501');
select t.check('authenticated/anon không đọc được ai_classify_jobs', t.state('authenticated', :A, $$select * from ai_classify_jobs$$)
  || t.state('anon', null, $$select * from ai_classify_jobs$$), '4250142501');
select t.check('authenticated/anon không ghi được ai_classify_jobs', t.state('authenticated', :A,
  $$insert into ai_classify_jobs(message_ids,msg_count,night,expires_at) values ('{}',1,current_date,now())$$), '42501');
select t.check('hàm AI: INVOKER, authenticated/anon không EXECUTE, service_role có', (select
  (count(*) = 5 and count(*) filter (where p.prosecdef
      or has_function_privilege('authenticated', p.oid, 'EXECUTE')
      or has_function_privilege('anon', p.oid, 'EXECUTE')
      or not has_function_privilege('service_role', p.oid, 'EXECUTE')) = 0)::text
  from pg_proc p where p.pronamespace = 'public'::regnamespace
    and p.proname in ('ai_claim_candidates', 'ai_resolve_unparsed', 'undo_ai_resolution', 'ai_apply_result', '_ai_job_owns')), 'true');
select t.check('authenticated không gọi được 3 hàm (42501)', t.state('authenticated', :A, $$select ai_claim_candidates(10,200,50,14,3,30,10,null)$$)
  || t.state('authenticated', :A, $$select ai_resolve_unparsed(auth.uid(), gen_random_uuid(), 'normal', '{}', gen_random_uuid())$$)
  || t.state('authenticated', :A, $$select undo_ai_resolution(auth.uid(), gen_random_uuid(), 7)$$), '425014250142501');

-- ===== 2. Claim: bộ lọc + thứ tự + lease
update user_settings set ai_classify_enabled = true, ai_autowrite_enabled = true where user_id in (:A, :C, :D, :E, :S);
update user_settings set ai_classify_enabled = true, ai_autowrite_enabled = false where user_id = :C;
update user_settings set suspended_at = now() where user_id = :S;
insert into unparsed_messages(id,user_id,raw_text,reason,suggested_kind,received_at,resolved,kind,ai_attempts) values
 ('aaaaaaaa-4444-4000-a000-0000000000f1',:A,'f1','no_match','unknown',now()-interval '3 days',false,null,0),
 ('aaaaaaaa-4444-4000-a000-0000000000f2',:A,'f2','invalid_parse','unknown',now()-interval '2 days',false,null,0),
 ('aaaaaaaa-4444-4000-a000-0000000000f3',:A,'f3','invalid_payload','unknown',now()-interval '1 day',false,null,0),
 ('aaaaaaaa-4444-4000-a000-0000000000b1',:A,'x1','no_credit','transaction',now()-interval '3 days',false,null,0),
 ('aaaaaaaa-4444-4000-a000-0000000000b2',:A,'x2','no_account','transaction',now()-interval '3 days',false,null,0),
 ('aaaaaaaa-4444-4000-a000-0000000000b3',:A,'x3','no_match','promo',now()-interval '3 days',true,'promo',0),
 ('aaaaaaaa-4444-4000-a000-0000000000b4',:A,'x4','no_match','unknown',now()-interval '3 days',false,null,3),
 ('aaaaaaaa-4444-4000-a000-0000000000b5',:A,'x5','no_match','unknown',now()-interval '40 days',false,null,0),
 ('aaaaaaaa-4444-4000-a000-0000000000b6',:A,'','no_match','unknown',now()-interval '3 days',false,null,0),
 ('bbbbbbbb-4444-4000-a000-0000000000b7',:B,'xb','no_match','unknown',now()-interval '3 days',false,null,0),
 ('55555555-4444-4000-a000-0000000000b8',:S,'xs','no_match','unknown',now()-interval '3 days',false,null,0);
insert into unparsed_messages(id,user_id,raw_text,reason,suggested_kind,received_at,ai_classified_at) values
 ('aaaaaaaa-4444-4000-a000-0000000000ba',:A,'x6','no_match','unknown',now()-interval '3 days',now());
select t.check('claim lọc: chỉ opt-in + không khoá + reason phạm vi + chưa phân loại/AI + trong cửa sổ + còn lượt; cũ nhất trước',
  t.cids(t.claim(100, 200, 50)), 'f1,f2,f3');
select t.check('... ai_attempts +1, job in_progress ghi model/night/msg_count', (select
  (select ai_attempts::text from unparsed_messages where id = 'aaaaaaaa-4444-4000-a000-0000000000f1')
  || count(*)::text || max(msg_count)::text || max(model) || max(status)
  || (max(night) = (now() at time zone 'Asia/Ho_Chi_Minh')::date)::text from ai_classify_jobs), '11' || '3' || 'test-model' || 'in_progress' || 'true');
select t.check('claim lại ngay: tin trong job còn hạn bị loại -> rỗng, không tạo job', t.cn(t.claim(100, 200, 50))
  || (select count(*)::text from ai_classify_jobs), '01');
update ai_classify_jobs set expires_at = now() - interval '1 minute';
select t.check('lease hết hạn -> job expired, tin hợp lệ lại (quota đêm theo hạn mức, ở đây còn dư)', t.cids(t.claim(100, 200, 50))
  || t.q($$select string_agg(status, ',' order by status) from ai_classify_jobs$$), 'f1,f2,f3' || 'expired,in_progress');
insert into unparsed_messages(user_id,raw_text,reason,suggested_kind,received_at) values (:A,'p1','no_match','unknown',now()-interval '5 days');
select t.check('payload claim có owner_names, user_id, raw_text, source', (select (m ? 'owner_names' and m ? 'user_id' and m ? 'raw_text' and m ? 'source')::text
  from (select t.claim(1, 200, 50)->'messages'->0 as m) z), 'true');
delete from ai_classify_jobs; delete from unparsed_messages; update credit_balances set balance = 100;

-- ===== 3. Trần đêm TỔNG (200) + giả lập đêm sau
create table t.u(n int primary key, id uuid);
insert into t.u select g, gen_random_uuid() from generate_series(1, 11) g;
insert into auth.users(id) select id from t.u;
update user_settings set ai_classify_enabled = true where user_id in (select id from t.u);
insert into unparsed_messages(user_id, raw_text, reason, suggested_kind, received_at)
select (select id from t.u where n = (g % 11) + 1), 'N' || g, 'no_match', 'unknown', now() - ((300 - g) || ' minutes')::interval
from generate_series(1, 201) g;
select t.check('201 tin / 11 user (mỗi user ≤ 19): claim limit 50 x4 = 200', t.cn(t.claim(50, 200, 50)) || ',' || t.cn(t.claim(50, 200, 50))
  || ',' || t.cn(t.claim(50, 200, 50)) || ',' || t.cn(t.claim(50, 200, 50)), '50,50,50,50');
select t.check('claim thứ 5 cùng đêm -> rỗng (trần 200 tổng), tin còn lại là tin MỚI nhất', t.cn(t.claim(50, 200, 50))
  || t.q($$select count(*)::text from unparsed_messages where ai_attempts = 0$$)
  || t.q($$select raw_text from unparsed_messages where ai_attempts = 0$$), '01N201');
update ai_classify_jobs set expires_at = now() - interval '1 minute';
select t.check('sau khi mọi lease hết hạn (expired) vẫn rỗng: quota đếm cả job expired', t.cn(t.claim(50, 200, 50))
  || t.q($$select count(*)::text from ai_classify_jobs where status = 'expired'$$), '04');
update unparsed_messages set ai_classified_at = now() where ai_attempts > 0;
update ai_classify_jobs set night = night - 1, claimed_at = claimed_at - interval '1 day';
select t.check('đêm sau: claim trả đúng 1 tin còn lại (N201)', (select raw_text from jsonb_to_recordset(t.claim(50, 200, 50)->'messages') as x(raw_text text)), 'N201');
select t.check('tham số trần phải dương (22023)', t.state('service_role', null, $$select ai_claim_candidates(10,0,50,14,3,30,10,null)$$)
  || t.state('service_role', null, $$select ai_claim_candidates(10,200,0,14,3,30,10,null)$$)
  || t.state('service_role', null, $$select ai_claim_candidates(10,null,50,14,3,30,10,null)$$), '220232202322023');
delete from ai_classify_jobs; delete from unparsed_messages;

-- ===== 4. Trần mỗi user / đêm
insert into unparsed_messages(user_id, raw_text, reason, suggested_kind, received_at)
select :A, 'M' || g, 'no_match', 'unknown', now() - ((500 - g) || ' minutes')::interval from generate_series(1, 80) g;
insert into unparsed_messages(user_id, raw_text, reason, suggested_kind, received_at)
select :C, 'C' || g, 'no_match', 'unknown', now() - ((400 - g) || ' minutes')::interval from generate_series(1, 3) g;
select t.check('1 user 80 tin: tối đa 50 cho user đó (+3 của user khác = 53), dù quota tổng còn', t.cn(t.claim(100, 200, 50)), '53');
select t.check('... claim thêm cùng đêm: user đã chạm 50 -> rỗng', t.cn(t.claim(100, 200, 50)), '0');
delete from ai_classify_jobs; delete from unparsed_messages;

-- ===== 5. Rate limit claim / giờ
insert into unparsed_messages(user_id, raw_text, reason, suggested_kind) select :A, 'R' || g, 'no_match', 'unknown' from generate_series(1, 3) g;
select t.check('claim #1, #2 ok; #3 vượt p_max_claims_per_hour=2 -> 54000', t.cn(t.claim(1, 200, 50, 14, 3, 30, 2)) || t.cn(t.claim(1, 200, 50, 14, 3, 30, 2))
  || t.state('service_role', null, $$select ai_claim_candidates(1,200,50,14,3,30,2,null)$$), '1' || '1' || '54000');
delete from ai_classify_jobs; delete from unparsed_messages;

-- ===== 6. ai_resolve_unparsed
insert into unparsed_messages(id,user_id,raw_text,reason,suggested_kind,ai_classified_at,ai_kind) values
 ('aaaaaaaa-5555-4000-a000-000000000001',:A,'r1','no_match','unknown',now(),'transaction'),
 ('aaaaaaaa-5555-4000-a000-000000000002',:A,'r2','no_match','unknown',now(),'transaction'),
 ('aaaaaaaa-5555-4000-a000-000000000003',:A,'r3','no_match','unknown',now(),'transaction'),
 ('aaaaaaaa-5555-4000-a000-000000000004',:A,'r4','no_match','unknown',now(),'transaction'),
 ('aaaaaaaa-5555-4000-a000-000000000005',:A,'r5','no_match','unknown',now(),'transaction'),
 ('cccccccc-5555-4000-a000-000000000001',:C,'c1','no_match','unknown',now(),'transaction'),
 ('dddddddd-5555-4000-a000-000000000001',:D,'d1','no_match','unknown',now(),'transaction'),
 ('55555555-5555-4000-a000-000000000001',:S,'s1','no_match','unknown',now(),'transaction'),
 ('eeeeeeee-5555-4000-a000-000000000001',:E,'e1','no_match','unknown',now(),'transaction');
select t.check('autowrite tắt (user C) -> 42501, không trừ, tin còn mở', t.airs(:C, 'cccccccc-5555-4000-a000-000000000001', 'normal', t.txc(:C))
  || t.bal(:C) || (select resolved::text from unparsed_messages where id = 'cccccccc-5555-4000-a000-000000000001'), '42501' || '100' || 'false');
select t.check('kind ngoài normal/internal_transfer -> 22023', t.airs(:A, 'aaaaaaaa-5555-4000-a000-000000000001', 'promo')
  || t.airs(:A, 'aaaaaaaa-5555-4000-a000-000000000001', 'cashback', t.txc(:A)), '2202322023');
select t.check('autowrite bật: ghi giao dịch, trừ 1 credit, đặt ai_resolved_at', t.airs(:A, 'aaaaaaaa-5555-4000-a000-000000000001', 'normal', t.txc(:A))
  || t.bal(:A) || t.q($$select (resolved and kind = 'normal' and ai_resolved_at is not null and transaction_id is not null)::text
     from unparsed_messages where id = 'aaaaaaaa-5555-4000-a000-000000000001'$$), 'ok' || '99' || 'true');
update credit_balances set balance = 0 where user_id = :D;
select t.check('hết credit -> 22003, tin vẫn mở, ai_resolved_at null', t.airs(:D, 'dddddddd-5555-4000-a000-000000000001', 'normal', t.txc(:D))
  || (select (not resolved and ai_resolved_at is null)::text from unparsed_messages where id = 'dddddddd-5555-4000-a000-000000000001'), '22003true');
select t.check('user bị khoá -> 42501, tin vẫn mở', t.airs(:S, '55555555-5555-4000-a000-000000000001', 'normal', t.txc(:S))
  || (select (not resolved)::text from unparsed_messages where id = '55555555-5555-4000-a000-000000000001'), '42501true');
select t.check('tin của người khác -> 22023 (M1 lọc theo user trước khi ghi)', t.airs(:A, 'cccccccc-5555-4000-a000-000000000001', 'normal', t.txc(:A)), '22023');

-- ===== 7. undo_ai_resolution (mỗi hành động ghi một câu lệnh riêng; đọc trạng thái ở câu sau)
create table t.res(k text primary key, v text);
-- r1 đã ghi ở mục 6 (A: 99). Lấy tx id rồi undo.
create table t.tx1 as select transaction_id as id from unparsed_messages where id = 'aaaaaaaa-5555-4000-a000-000000000001';
select t.check('undo r1: true (hoàn credit)', t.undo(:A, (select id from t.tx1)), 'true');
select t.check('... xoá giao dịch, số dư 100, tin mở lại (giữ ai_classified_at), đúng 1 dòng refund', (select count(*)::text from transactions where user_id = :A)
  || t.bal(:A) || (select (not resolved and kind is null and transaction_id is null and ai_resolved_at is null and ai_draft is null
        and ai_undone_at is not null and ai_classified_at is not null)::text from unparsed_messages where id = 'aaaaaaaa-5555-4000-a000-000000000001')
  || (select count(*)::text from credit_ledger where user_id = :A and kind = 'refund' and ref = (select id::text from t.tx1)), '0' || '100' || 'true' || '1');
select t.check('undo lần 2 cùng tx -> P0002', t.undo(:A, (select id from t.tx1)), 'P0002');
select t.check('tin đã mở lại giờ ai_resolve được lần nữa (r1)', t.airs(:A, 'aaaaaaaa-5555-4000-a000-000000000001', 'normal', t.txc(:A)) || t.bal(:A), 'ok99');

-- giao dịch phân loại thủ công (không phải AI) -> không undo được
select t.check('r3 phân loại thủ công ok', t.state('service_role', null, format($q$select resolve_unparsed_charged(%L, %L, 'normal', %L::jsonb)$q$,
  'aaaaaaaa-0000-4000-a000-0000000000a1', 'aaaaaaaa-5555-4000-a000-000000000003', t.txc(:A))), 'ok');
select t.check('undo tx thủ công -> P0002, giao dịch còn nguyên', t.undo(:A, (select transaction_id from unparsed_messages where id = 'aaaaaaaa-5555-4000-a000-000000000003'))
  || (select count(*)::text from transactions where id = (select transaction_id from unparsed_messages where id = 'aaaaaaaa-5555-4000-a000-000000000003')), 'P0002' || '1');

-- quá cửa sổ
select t.check('r4 ghi bằng AI ok', t.airs(:A, 'aaaaaaaa-5555-4000-a000-000000000004', 'normal', t.txc(:A)), 'ok');
update unparsed_messages set ai_resolved_at = now() - interval '8 days' where id = 'aaaaaaaa-5555-4000-a000-000000000004';
select t.check('undo quá 7 ngày -> 55000, tin vẫn resolved', t.undo(:A, (select transaction_id from unparsed_messages where id = 'aaaaaaaa-5555-4000-a000-000000000004'))
  || (select resolved::text from unparsed_messages where id = 'aaaaaaaa-5555-4000-a000-000000000004'), '55000true');

-- user khác
select t.check('r5 ghi bằng AI ok', t.airs(:A, 'aaaaaaaa-5555-4000-a000-000000000005', 'normal', t.txc(:A)), 'ok');
select t.check('user C undo tx của A -> P0002, giao dịch còn', t.undo(:C, (select transaction_id from unparsed_messages where id = 'aaaaaaaa-5555-4000-a000-000000000005'))
  || (select count(*)::text from transactions where id = (select transaction_id from unparsed_messages where id = 'aaaaaaaa-5555-4000-a000-000000000005')), 'P0002' || '1');

-- unlimited
update credit_balances set unlimited = true where user_id = :E;
select t.check('E (unlimited) ghi bằng AI ok, số dư không đổi', t.airs(:E, 'eeeeeeee-5555-4000-a000-000000000001', 'normal', t.txc(:E)) || t.bal(:E), 'ok100');
select t.check('undo của unlimited -> false (không refund), tin mở lại, số dư 100', t.undo(:E, (select transaction_id from unparsed_messages where id = 'eeeeeeee-5555-4000-a000-000000000001')), 'false');
select t.check('... không có dòng refund, tin mở', t.bal(:E) || (select count(*)::text from credit_ledger where user_id = :E and kind = 'refund')
  || (select (not resolved)::text from unparsed_messages where id = 'eeeeeeee-5555-4000-a000-000000000001'), '100' || '0' || 'true');

-- trigger: client tự set_config vẫn không mở lại được tin resolved
select t.check('(review M2) authenticated tự set app.ai_undo=on rồi mở lại tin resolved -> 22023, tin vẫn resolved', t.state('authenticated', :A,
  $q$do $d$ begin perform set_config('app.ai_undo', 'on', true);
     update unparsed_messages set resolved = false, kind = null, transaction_id = null
      where id = 'aaaaaaaa-5555-4000-a000-000000000005'; end $d$$q$)
  || (select resolved::text from unparsed_messages where id = 'aaaaaaaa-5555-4000-a000-000000000005'), '22023true');
select t.check('không có GUC, service_role cũng không mở lại được tin resolved (22023)', t.state('service_role', null,
  $q$update unparsed_messages set resolved = false, kind = null, transaction_id = null where id = 'aaaaaaaa-5555-4000-a000-000000000005'$q$), '22023');
select t.check('(review M2) service_role chỉ đặt ai_undone_at mà không gỡ ai_resolved_at -> 22023', t.state('service_role', null,
  $q$update unparsed_messages set resolved = false, kind = null, transaction_id = null, ai_undone_at = now() where id = 'aaaaaaaa-5555-4000-a000-000000000005'$q$), '22023');

-- ===== 8. Review fixes (migration 20261129110000)
-- M1: hợp đồng phân loại
insert into unparsed_messages(id,user_id,raw_text,reason,suggested_kind,ai_classified_at,ai_kind) values
 ('aaaaaaaa-6666-4000-a000-000000000001',:A,'u1','no_match','unknown',null,null),
 ('aaaaaaaa-6666-4000-a000-000000000002',:A,'u2','no_match','unknown',now(),'promo'),
 ('aaaaaaaa-6666-4000-a000-000000000003',:A,'u3','no_account','unknown',now(),'transaction'),
 ('aaaaaaaa-6666-4000-a000-000000000004',:A,'u4','no_match','unknown',now(),'transaction');
select t.check('(M1) tin chưa phân loại -> 22023', t.airs(:A, 'aaaaaaaa-6666-4000-a000-000000000001', 'normal', t.txc(:A)), '22023');
select t.check('(M1) ai_kind = promo -> 22023', t.airs(:A, 'aaaaaaaa-6666-4000-a000-000000000002', 'normal', t.txc(:A)), '22023');
select t.check('(M1) reason no_account -> 22023', t.airs(:A, 'aaaaaaaa-6666-4000-a000-000000000003', 'normal', t.txc(:A)), '22023');
select t.check('(M1) 3 ca trên không trừ credit, không tạo giao dịch từ chúng', (select count(*)::text from unparsed_messages
  where id::text like 'aaaaaaaa-6666%' and resolved), '0');

-- ghi 2 lần: lần 2 -> 22023, chỉ trừ 1
insert into t.res values ('b_dbl', t.bal(:A));
select t.check('u4 ghi AI lần 1 ok', t.airs(:A, 'aaaaaaaa-6666-4000-a000-000000000004', 'normal', t.txc(:A)), 'ok');
select t.check('ghi AI lần 2 (ví dụ lease reclaim) -> 22023, chỉ trừ đúng 1', t.airs(:A, 'aaaaaaaa-6666-4000-a000-000000000004', 'normal', t.txc(:A))
  || ((select v::int from t.res where k = 'b_dbl') - t.bal(:A)::int)::text, '220231');

-- C1: user xoá giao dịch AI ghi, rồi Hoàn tác
insert into unparsed_messages(id,user_id,raw_text,reason,suggested_kind,ai_classified_at,ai_kind) values
 ('aaaaaaaa-7777-4000-a000-000000000001',:A,'k1','no_match','unknown',now(),'transaction');
insert into t.res values ('b_c1', t.bal(:A));
select t.check('k1 ghi AI ok', t.airs(:A, 'aaaaaaaa-7777-4000-a000-000000000001', 'normal', t.txc(:A)), 'ok');
create table t.k1 as select ai_tx_id as id from unparsed_messages where id = 'aaaaaaaa-7777-4000-a000-000000000001';
select t.check('ai_tx_id được lưu = transaction_id', (select (ai_tx_id = transaction_id and ai_tx_id is not null)::text from unparsed_messages
  where id = 'aaaaaaaa-7777-4000-a000-000000000001'), 'true');
select t.check('authenticated xoá giao dịch AI ghi -> ok', t.state('authenticated', :A,
  format($q$delete from transactions where id = %L$q$, (select id from t.k1))), 'ok');
select t.check('... tin còn resolved, transaction_id null, ai_tx_id còn (không FK)', (select (resolved and transaction_id is null and ai_tx_id is not null)::text
  from unparsed_messages where id = 'aaaaaaaa-7777-4000-a000-000000000001'), 'true');
select t.check('undo sau khi user đã xoá giao dịch -> true (vẫn hoàn credit)', t.undo(:A, (select id from t.k1)), 'true');
select t.check('... số dư về như trước, đúng 1 refund, tin mở lại', ((select v::int from t.res where k = 'b_c1') - t.bal(:A)::int)::text
  || (select count(*)::text from credit_ledger where kind = 'refund' and ref = (select id::text from t.k1))
  || (select (not resolved and ai_tx_id is null and ai_undone_at is not null)::text from unparsed_messages where id = 'aaaaaaaa-7777-4000-a000-000000000001'), '0' || '1' || 'true');
select t.check('undo lần 2 -> P0002, không refund thêm', t.undo(:A, (select id from t.k1))
  || (select count(*)::text from credit_ledger where kind = 'refund' and ref = (select id::text from t.k1)), 'P0002' || '1');
select t.check('ghi AI lại lần 2 trên tin đã mở lại -> tx MỚI, undo -> refund ref khác', t.airs(:A, 'aaaaaaaa-7777-4000-a000-000000000001', 'normal', t.txc(:A)), 'ok');
select t.check('... undo tx mới -> true', t.undo(:A, (select ai_tx_id from unparsed_messages where id = 'aaaaaaaa-7777-4000-a000-000000000001')), 'true');
select t.check('... 2 dòng refund phân biệt cho 2 lần ghi (k1)', (select count(distinct ref)::text from credit_ledger
  where kind = 'refund' and user_id = :A and ref <> all (select id::text from t.tx1)), '2');

-- M3: user bị khoá không undo được
update user_settings set ai_classify_enabled = true, ai_autowrite_enabled = true where user_id = :F;
insert into unparsed_messages(id,user_id,raw_text,reason,suggested_kind,ai_classified_at,ai_kind) values
 ('f1f1f1f1-7777-4000-a000-000000000001',:F,'f','no_match','unknown',now(),'transaction');
select t.check('F ghi AI ok', t.airs(:F, 'f1f1f1f1-7777-4000-a000-000000000001', 'normal', t.txc(:F)), 'ok');
update user_settings set suspended_at = now() where user_id = :F;
select t.check('(M3) user bị khoá undo -> 42501, giao dịch còn, tin còn resolved', t.undo(:F, (select ai_tx_id from unparsed_messages where id = 'f1f1f1f1-7777-4000-a000-000000000001'))
  || (select count(*)::text from transactions where user_id = :F)
  || (select resolved::text from unparsed_messages where id = 'f1f1f1f1-7777-4000-a000-000000000001'), '42501' || '1' || 'true');
update user_settings set suspended_at = null where user_id = :F;
select t.check('... gỡ khoá -> undo ok', t.undo(:F, (select ai_tx_id from unparsed_messages where id = 'f1f1f1f1-7777-4000-a000-000000000001')), 'true');

-- Cửa sổ: kẹp 1..30, null = 7
insert into unparsed_messages(id,user_id,raw_text,reason,suggested_kind,ai_classified_at,ai_kind) values
 ('aaaaaaaa-8888-4000-a000-000000000001',:A,'w1','no_match','unknown',now(),'transaction'),
 ('aaaaaaaa-8888-4000-a000-000000000002',:A,'w2','no_match','unknown',now(),'transaction');
select t.check('w1, w2 ghi AI ok', t.airs(:A, 'aaaaaaaa-8888-4000-a000-000000000001', 'normal', t.txc(:A))
  || t.airs(:A, 'aaaaaaaa-8888-4000-a000-000000000002', 'normal', t.txc(:A)), 'okok');
update unparsed_messages set ai_resolved_at = now() - interval '10 days' where id = 'aaaaaaaa-8888-4000-a000-000000000001';
update unparsed_messages set ai_resolved_at = now() - interval '40 days' where id = 'aaaaaaaa-8888-4000-a000-000000000002';
select t.check('cửa sổ 0 (kẹp 1) / null (mặc định 7) với tin 10 ngày -> 55000', t.undo(:A, (select ai_tx_id from unparsed_messages where id = 'aaaaaaaa-8888-4000-a000-000000000001'), 0)
  || t.undo(:A, (select ai_tx_id from unparsed_messages where id = 'aaaaaaaa-8888-4000-a000-000000000001'), null), '5500055000');
select t.check('cửa sổ 31 (kẹp 30) với tin 40 ngày -> 55000', t.undo(:A, (select ai_tx_id from unparsed_messages where id = 'aaaaaaaa-8888-4000-a000-000000000002'), 31), '55000');
select t.check('cửa sổ 31 (kẹp 30) với tin 10 ngày -> true', t.undo(:A, (select ai_tx_id from unparsed_messages where id = 'aaaaaaaa-8888-4000-a000-000000000001'), 31), 'true');

-- ===== 9. Lease fencing (migration 20261129120000, review m1)
create or replace function t.apply(job uuid, msg uuid, patch text, mode text default 'final') returns text language plpgsql as $$
declare r text;
begin
  set local role service_role;
  begin r := public.ai_apply_result(job, msg, patch::jsonb, mode)::text; exception when others then r := sqlstate; end;
  reset role;
  return r;
end $$;

insert into unparsed_messages(id,user_id,raw_text,reason,suggested_kind) values
 ('aaaaaaaa-9999-4000-a000-000000000001',:A,'x1','no_match','unknown'),
 ('aaaaaaaa-9999-4000-a000-000000000002',:A,'x2','no_match','unknown'),
 ('aaaaaaaa-9999-4000-a000-000000000003',:A,'x3','no_match','unknown'),
 ('aaaaaaaa-9999-4000-a000-000000000004',:A,'x4','no_match','unknown'),
 ('aaaaaaaa-9999-4000-a000-000000000005',:A,'x5','no_match','unknown'),
 ('cccccccc-9999-4000-a000-000000000001',:C,'y1','no_match','unknown');
insert into ai_classify_jobs(id,message_ids,msg_count,night,expires_at,status) values
 ('99999999-0000-4000-a000-0000000000a1', array['aaaaaaaa-9999-4000-a000-000000000001','aaaaaaaa-9999-4000-a000-000000000002','aaaaaaaa-9999-4000-a000-000000000004']::uuid[], 3, current_date, now() + interval '30 minutes', 'in_progress'),
 ('99999999-0000-4000-a000-0000000000a2', array['aaaaaaaa-9999-4000-a000-000000000003']::uuid[], 1, current_date, now() - interval '1 minute', 'in_progress'),
 ('99999999-0000-4000-a000-0000000000a3', array['aaaaaaaa-9999-4000-a000-000000000005']::uuid[], 1, current_date, now() + interval '30 minutes', 'expired'),
 ('99999999-0000-4000-a000-0000000000a4', array['cccccccc-9999-4000-a000-000000000001']::uuid[], 1, current_date, now() + interval '30 minutes', 'in_progress');
\set J1 '\'99999999-0000-4000-a000-0000000000a1\'::uuid'
\set J2 '\'99999999-0000-4000-a000-0000000000a2\'::uuid'
\set J3 '\'99999999-0000-4000-a000-0000000000a3\'::uuid'
\set J4 '\'99999999-0000-4000-a000-0000000000a4\'::uuid'
\set X1 '\'aaaaaaaa-9999-4000-a000-000000000001\'::uuid'
\set X2 '\'aaaaaaaa-9999-4000-a000-000000000002\'::uuid'
\set X3 '\'aaaaaaaa-9999-4000-a000-000000000003\'::uuid'
\set X4 '\'aaaaaaaa-9999-4000-a000-000000000004\'::uuid'
\set X5 '\'aaaaaaaa-9999-4000-a000-000000000005\'::uuid'
\set Y1 '\'cccccccc-9999-4000-a000-000000000001\'::uuid'

select t.check('(m1) apply final trả true', t.apply(:J1, :X1, '{"ai_kind":"promo","suggested_kind":"promo","ai_suggested":true}'), 'true');
select t.check('(m1) ... ghi ai_kind/suggested/classified', (select (ai_kind = 'promo' and suggested_kind = 'promo' and ai_suggested and ai_classified_at is not null and ai_draft is null)::text
        from unparsed_messages where id = :X1), 'true');
select t.check('(m1) gửi lại cùng kết quả: false, không đổi (idempotent)', t.apply(:J1, :X1, '{"ai_kind":"transaction"}'), 'false');
select t.check('(m1) ai_kind ngoài CHECK -> 23514', t.apply(:J1, :X2, '{"ai_kind":"bogus"}'), '23514');
select t.check('(m1) job id lạ / tin không thuộc job / job hết hạn / job status expired -> false hết',
  t.apply(gen_random_uuid(), :X2, '{"ai_kind":"promo"}') || t.apply(:J1, :X3, '{"ai_kind":"promo"}')
  || t.apply(:J2, :X3, '{"ai_kind":"promo"}') || t.apply(:J3, :X5, '{"ai_kind":"promo"}'), 'falsefalsefalsefalse');
select t.check('(m1) user khác không dùng job của A (tin của C, job A) -> false; user C tắt AI -> false', t.apply(:J1, :Y1, '{"ai_kind":"promo"}')
  || (select (not exists (select 1 from unparsed_messages where id in (:X3, :X5, :Y1) and ai_kind is not null))::text), 'falsetrue');
update user_settings set ai_classify_enabled = false, ai_autowrite_enabled = false where user_id = :C;
select t.check('(m1) user đã tắt opt-in -> false', t.apply(:J4, :Y1, '{"ai_kind":"promo"}'), 'false');
update user_settings set ai_classify_enabled = true where user_id = :C;
select t.check('(m1) mode xấu -> 22023', t.apply(:J1, :X2, '{}', 'zzz'), '22023');
select t.check('(m1) probe trả true', t.apply(:J1, :X2, '{"ai_kind":"transaction","suggested_kind":"promo"}', 'probe'), 'true');
select t.check('(m1) ... chỉ ai_kind, tin vẫn trong hàng đợi', (select (ai_kind = 'transaction' and ai_classified_at is null and suggested_kind = 'unknown')::text from unparsed_messages where id = :X2), 'true');
select t.check('(m1) amend trên tin chưa phân loại -> false; sau final -> true; amend -> true', t.apply(:J1, :X2, '{"ai_draft":{"a":1}}', 'amend')
  || t.apply(:J1, :X2, '{"ai_kind":"transaction","ai_draft":{"a":1}}') || t.apply(:J1, :X2, '{"ai_draft":{"a":2}}', 'amend'), 'falsetruetrue');
select t.check('(m1) ... ai_draft đã thay', (select (ai_draft ->> 'a') from unparsed_messages where id = :X2), '2');

-- Fence ở ghi giao dịch: tin x4 đã phân loại transaction
update unparsed_messages set ai_kind = 'transaction', ai_classified_at = now() where id in (:X3, :X4);
insert into t.res values ('b_fence', t.bal(:A));
select t.check('(m1) resolve với job hết lease (J2) -> 55000', t.state('service_role', null,
  format($q$select ai_resolve_unparsed(%L, %L, 'normal', %L::jsonb, %L)$q$, :A, :X3, t.txc(:A), :J2)), '55000');
select t.check('(m1) ... không trừ credit, tin còn mở', ((select v::int from t.res where k = 'b_fence') - t.bal(:A)::int)::text || (select (not resolved)::text from unparsed_messages where id = :X3), '0' || 'true');
select t.check('(m1) resolve với job không chứa tin (J1, tin x3) / job lạ -> 55000', t.state('service_role', null,
  format($q$select ai_resolve_unparsed(%L, %L, 'normal', %L::jsonb, %L)$q$, :A, :X3, t.txc(:A), :J1))
  || t.state('service_role', null, format($q$select ai_resolve_unparsed(%L, %L, 'normal', %L::jsonb, gen_random_uuid())$q$, :A, :X4, t.txc(:A))), '5500055000');
-- Race lease: job cũ J2 hết hạn, tin x3 được claim lại bởi job mới J5; worker cũ (J2) bị chặn, worker mới (J5) ghi đúng 1 lần.
insert into ai_classify_jobs(id,message_ids,msg_count,night,expires_at) values
 ('99999999-0000-4000-a000-0000000000a5', array[:X3]::uuid[], 1, current_date, now() + interval '30 minutes');
select t.check('(m1) race: J2 cũ -> 55000; J5 mới -> ok; J5 lần 2 -> 22023', t.state('service_role', null,
  format($q$select ai_resolve_unparsed(%L, %L, 'normal', %L::jsonb, %L)$q$, :A, :X3, t.txc(:A), :J2))
  || t.state('service_role', null, format($q$select ai_resolve_unparsed(%L, %L, 'normal', %L::jsonb, '99999999-0000-4000-a000-0000000000a5')$q$, :A, :X3, t.txc(:A)))
  || t.state('service_role', null, format($q$select ai_resolve_unparsed(%L, %L, 'normal', %L::jsonb, '99999999-0000-4000-a000-0000000000a5')$q$, :A, :X3, t.txc(:A))), '55000' || 'ok' || '22023');
select t.check('(m1) ... chỉ trừ đúng 1', ((select v::int from t.res where k = 'b_fence') - t.bal(:A)::int)::text, '1');
select t.check('(m1) authenticated không gọi ai_apply_result (42501)', t.state('authenticated', :A,
  format($q$select ai_apply_result(%L, %L, '{}', 'final')$q$, :J1, :X1)), '42501');

-- ===== 10. Dry-run không đốt lượt thử (migration 20261129130000, review phase 3 M1)
delete from ai_classify_jobs; delete from unparsed_messages;
insert into unparsed_messages(id,user_id,raw_text,reason,suggested_kind) values
 ('aaaaaaaa-aaaa-4000-a000-000000000001',:A,'dr1','no_match','unknown');
create or replace function t.claim_dry(count_attempt boolean) returns jsonb language plpgsql as $$
declare r jsonb;
begin
  set local role service_role;
  r := public.ai_claim_candidates(5, 200, 50, 14, 3, 30, 1000, 'test-model', count_attempt);
  reset role;
  return r;
end $$;
select t.check('claim dry-run (p_count_attempt=false) trả tin', t.cn(t.claim_dry(false)), '1');
select t.check('... ai_attempts vẫn 0', (select ai_attempts::text from unparsed_messages where id = 'aaaaaaaa-aaaa-4000-a000-000000000001'), '0');
delete from ai_classify_jobs;
select t.check('claim thường (mặc định true) trả tin', t.cn(t.claim_dry(true)), '1');
select t.check('... ai_attempts = 1', (select ai_attempts::text from unparsed_messages where id = 'aaaaaaaa-aaaa-4000-a000-000000000001'), '1');
select t.check('chữ ký 8 tham số cũ đã bị DROP, chỉ còn 1 overload', (select count(*)::text from pg_proc where proname = 'ai_claim_candidates' and pronamespace = 'public'::regnamespace), '1');

-- ===== 11. undo_ai_for_source (migration 20261129140000, review phase 4-6 M1): xoá thẻ/TK hoàn credit AI trong cửa sổ
\set A2 '\'aaaaaaaa-0000-4000-a000-0000000000a2\'::uuid'
insert into credit_cards(id,user_id,bank_name,card_name,card_number,card_type,statement_date,payment_due_date)
values (:A2, :A, 'OCB', 'c2', '****9587', 'visa', 5, 25);
update user_settings set ai_classify_enabled = true, ai_autowrite_enabled = true where user_id in (:A, :B);
delete from unparsed_messages;
insert into unparsed_messages(id,user_id,raw_text,reason,suggested_kind,ai_classified_at,ai_kind) values
 ('aaaaaaaa-b001-4000-a000-000000000001',:A,'s1','no_match','unknown',now(),'transaction'),
 ('aaaaaaaa-b001-4000-a000-000000000002',:A,'s2','no_match','unknown',now(),'transaction'),
 ('aaaaaaaa-b001-4000-a000-000000000003',:A,'s3','no_match','unknown',now(),'transaction'),
 ('bbbbbbbb-b001-4000-a000-000000000001',:B,'sb','no_match','unknown',now(),'transaction');
select t.check('(M1) setup: A ghi AI 2 giao dịch trên thẻ A, 1 trên thẻ A2; B 1 trên thẻ B', t.airs(:A, 'aaaaaaaa-b001-4000-a000-000000000001', 'normal', t.txc(:A))
  || t.airs(:A, 'aaaaaaaa-b001-4000-a000-000000000002', 'normal', t.txc(:A))
  || t.airs(:A, 'aaaaaaaa-b001-4000-a000-000000000003', 'normal', t.txc(:A2))
  || t.airs(:B, 'bbbbbbbb-b001-4000-a000-000000000001', 'normal', t.txc(:B)), 'okokokok');
-- tin s2 đã quá cửa sổ 7 ngày
update unparsed_messages set ai_resolved_at = now() - interval '10 days' where id = 'aaaaaaaa-b001-4000-a000-000000000002';
create table t.b11 as select t.bal(:A)::int as a, t.bal(:B)::int as b, (select count(*) from credit_ledger where kind = 'refund' and user_id = :A)::int as r;
create or replace function t.src(uid uuid, card uuid, acct uuid, days int default 7) returns text language plpgsql as $$
declare r text;
begin
  set local role service_role;
  begin r := public.undo_ai_for_source(uid, card, acct, days)::text; exception when others then r := sqlstate; end;
  reset role;
  return r;
end $$;
select t.check('(M1) authenticated không gọi được (42501)', t.state('authenticated', :A,
  $$select undo_ai_for_source(auth.uid(), 'aaaaaaaa-0000-4000-a000-0000000000a1', null, 7)$$), '42501');
select t.check('(M1) thiếu/đủ cả card+account -> 22023', t.src(:A, null, null) || t.src(:A, :A, :A), '2202322023');
select t.check('(M1) thẻ của user khác -> 0, giao dịch của B còn nguyên', t.src(:A, :B, null)
  || (select count(*)::text from transactions where user_id = :B)
  || (select (resolved and ai_resolved_at is not null)::text from unparsed_messages where id = 'bbbbbbbb-b001-4000-a000-000000000001'), '0' || '1' || 'true');
select t.check('(M1) thẻ A: hoàn đúng 1 (s1 trong cửa sổ; s2 quá hạn không hoàn)', t.src(:A, :A, null), '1');
select t.check('(M1) ... số dư A +1, đúng 1 dòng refund, s1 mở lại', (t.bal(:A)::int - (select a from t.b11))::text
  || ((select count(*) from credit_ledger where kind = 'refund' and user_id = :A)::int - (select r from t.b11))::text
  || (select (not resolved and ai_tx_id is null and ai_undone_at is not null)::text from unparsed_messages where id = 'aaaaaaaa-b001-4000-a000-000000000001'), '1' || '1' || 'true');
select t.check('(M1) s2 quá hạn nguyên trạng (còn resolved, giao dịch còn); thẻ A2 chưa đụng', (select (resolved and ai_resolved_at is not null)::text from unparsed_messages where id = 'aaaaaaaa-b001-4000-a000-000000000002')
  || (select (resolved and ai_resolved_at is not null)::text from unparsed_messages where id = 'aaaaaaaa-b001-4000-a000-000000000003'), 'truetrue');
select t.check('(M1) idempotent: gọi lại thẻ A -> 0, không refund thêm', t.src(:A, :A, null)
  || ((select count(*) from credit_ledger where kind = 'refund' and user_id = :A)::int - (select r from t.b11))::text, '0' || '1');
select t.check('(M1) thẻ A2 -> 1; B không đổi số dư', t.src(:A, :A2, null) || (t.bal(:B)::int - (select b from t.b11))::text, '1' || '0');
update user_settings set suspended_at = now() where user_id = :B;
select t.check('(M1) user bị khoá -> 42501', t.src(:B, :B, null), '42501');
update user_settings set suspended_at = null where user_id = :B;
delete from transactions where user_id = :B;
select t.check('(M1) giao dịch AI đã bị xoá tay không còn thuộc nguồn -> 0 (hoàn bằng undo_ai theo id, không qua đây)', t.src(:B, :B, null), '0');

-- ===== 12. Dry-run không claim lại tin đã nằm trong job cùng đêm (migration 20261221110000)
-- Prod 2026-12: probe không đặt ai_classified_at -> cùng 20 tin bị claim 10 lần/đêm, hết quota.
delete from ai_classify_jobs; delete from unparsed_messages;
insert into unparsed_messages(id,user_id,raw_text,reason,suggested_kind) values
 ('aaaaaaaa-c001-4000-a000-000000000001',:A,'dr12','no_match','unknown');
select t.check('(12) dry-run lần 1 trả tin', t.cn(t.claim_dry(false)), '1');
update ai_classify_jobs set status = 'done', ended_at = now();
select t.check('(12) dry-run lần 2 cùng đêm (job trước đã done) -> 0', t.cn(t.claim_dry(false)), '0');
select t.check('(12) claim thường cùng đêm vẫn trả tin (real mode không bị chặn)', t.cn(t.claim_dry(true)), '1');
update ai_classify_jobs set night = night - 1, status = 'done', ended_at = now();
update unparsed_messages set ai_attempts = 0;
select t.check('(12) đêm sau dry-run lại được claim', t.cn(t.claim_dry(false)), '1');
