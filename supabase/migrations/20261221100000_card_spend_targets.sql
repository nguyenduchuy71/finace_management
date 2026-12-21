-- Mục tiêu cà thẻ tín dụng (thay tab CARD của Google Sheet).
--
-- Mỗi thẻ có nhiều mục tiêu (nhãn, số tiền, số GD tối thiểu, MCC tuỳ chọn). Tiến độ TÍNH KHI ĐỌC ở client
-- (như hoàn tiền): DB chỉ lưu định nghĩa mục tiêu, trạng thái user tự đặt cho từng kỳ (override) và
-- xác nhận đã nhận hoàn tiền của kỳ. Không RPC, không trigger: ghi bảng trực tiếp dưới RLS.

-- ---------------------------------------------------------------------------
-- 1. Kỳ mục tiêu của thẻ: theo kỳ sao kê (mặc định) hoặc tháng dương lịch.
--    credit_cards đã grant update cả bảng cho authenticated (20260907120300) -> không thêm grant.
-- ---------------------------------------------------------------------------
alter table public.credit_cards
  add column if not exists target_period text not null default 'statement_cycle'
  constraint credit_cards_target_period_check check (target_period in ('statement_cycle', 'calendar_month'));

-- ---------------------------------------------------------------------------
-- 2. card_spend_targets — định nghĩa mục tiêu. mccs rỗng = mục tiêu theo dõi tay.
--    CHECK mảng MCC dùng biểu thức thuần (không hàm: hàm mới không tự có EXECUTE từ 20261029100000).
-- ---------------------------------------------------------------------------
create table if not exists public.card_spend_targets (
  id            uuid primary key default gen_random_uuid(),
  user_id       uuid not null default auth.uid() references auth.users(id) on delete cascade,
  card_id       uuid not null references public.credit_cards(id) on delete cascade,
  label         text not null check (char_length(btrim(label)) between 1 and 120),
  target_amount bigint check (target_amount > 0),
  min_tx_count  smallint check (min_tx_count between 1 and 100),
  mccs          text[] not null default '{}'
                check (cardinality(mccs) <= 10 and array_to_string(mccs, ',') ~ '^([0-9]{4}(,[0-9]{4})*)?$'),
  note          text check (char_length(note) <= 500),
  sort          smallint not null default 0,
  created_at    timestamptz not null default now(),
  constraint card_spend_targets_amount_or_count check (target_amount is not null or min_tx_count is not null)
);
create index if not exists card_spend_targets_card_idx on public.card_spend_targets (card_id);

-- ---------------------------------------------------------------------------
-- 3. card_target_checks — trạng thái user đặt cho mục tiêu trong một kỳ (period_start = ngày VN đầu kỳ).
--    Không có dòng = tự động (mục tiêu MCC) / chưa xong (mục tiêu tay).
-- ---------------------------------------------------------------------------
create table if not exists public.card_target_checks (
  id           uuid primary key default gen_random_uuid(),
  user_id      uuid not null default auth.uid() references auth.users(id) on delete cascade,
  target_id    uuid not null references public.card_spend_targets(id) on delete cascade,
  period_start date not null,
  status       text not null check (status in ('done', 'skipped')),
  updated_at   timestamptz not null default now(),
  constraint card_target_checks_target_period_key unique (target_id, period_start)
);

-- ---------------------------------------------------------------------------
-- 4. card_cashback_receipts — đã nhận hoàn tiền của kỳ. transaction_id null = user tick tay.
--    delete_credit_card xoá GD trước (-> set null) rồi thẻ (-> cascade) nên xoá thẻ không vướng FK.
-- ---------------------------------------------------------------------------
create table if not exists public.card_cashback_receipts (
  id             uuid primary key default gen_random_uuid(),
  user_id        uuid not null default auth.uid() references auth.users(id) on delete cascade,
  card_id        uuid not null references public.credit_cards(id) on delete cascade,
  period_start   date not null,
  transaction_id uuid references public.transactions(id) on delete set null,
  confirmed_at   timestamptz not null default now(),
  constraint card_cashback_receipts_card_period_key unique (card_id, period_start)
);
-- Một GD hoàn tiền chỉ xác nhận cho MỘT kỳ.
create unique index if not exists card_cashback_receipts_tx_key
  on public.card_cashback_receipts (transaction_id) where transaction_id is not null;

-- ---------------------------------------------------------------------------
-- 5. RLS. Insert/update kiểm bản ghi cha thuộc chính user: FK một mình cho gắn vào thẻ/mục tiêu
--    của người khác (bài học own_rule_insert). Subquery chạy dưới RLS của bảng cha.
-- ---------------------------------------------------------------------------
alter table public.card_spend_targets enable row level security;
alter table public.card_target_checks enable row level security;
alter table public.card_cashback_receipts enable row level security;

drop policy if exists own_target_select on public.card_spend_targets;
create policy own_target_select on public.card_spend_targets
  for select to authenticated using (auth.uid() = user_id);
drop policy if exists own_target_insert on public.card_spend_targets;
create policy own_target_insert on public.card_spend_targets
  for insert to authenticated
  with check (auth.uid() = user_id
    and exists (select 1 from public.credit_cards c where c.id = card_id and c.user_id = auth.uid()));
drop policy if exists own_target_update on public.card_spend_targets;
create policy own_target_update on public.card_spend_targets
  for update to authenticated using (auth.uid() = user_id)
  with check (auth.uid() = user_id
    and exists (select 1 from public.credit_cards c where c.id = card_id and c.user_id = auth.uid()));
drop policy if exists own_target_delete on public.card_spend_targets;
create policy own_target_delete on public.card_spend_targets
  for delete to authenticated using (auth.uid() = user_id);

drop policy if exists own_check_select on public.card_target_checks;
create policy own_check_select on public.card_target_checks
  for select to authenticated using (auth.uid() = user_id);
drop policy if exists own_check_insert on public.card_target_checks;
create policy own_check_insert on public.card_target_checks
  for insert to authenticated
  with check (auth.uid() = user_id
    and exists (select 1 from public.card_spend_targets s where s.id = target_id and s.user_id = auth.uid()));
drop policy if exists own_check_update on public.card_target_checks;
create policy own_check_update on public.card_target_checks
  for update to authenticated using (auth.uid() = user_id)
  with check (auth.uid() = user_id
    and exists (select 1 from public.card_spend_targets s where s.id = target_id and s.user_id = auth.uid()));
drop policy if exists own_check_delete on public.card_target_checks;
create policy own_check_delete on public.card_target_checks
  for delete to authenticated using (auth.uid() = user_id);

-- Receipt trỏ GD thì GD phải của user, của ĐÚNG thẻ này và là tiền hoàn về (kind = 'cashback', amount > 0).
drop policy if exists own_receipt_select on public.card_cashback_receipts;
create policy own_receipt_select on public.card_cashback_receipts
  for select to authenticated using (auth.uid() = user_id);
drop policy if exists own_receipt_insert on public.card_cashback_receipts;
create policy own_receipt_insert on public.card_cashback_receipts
  for insert to authenticated
  with check (auth.uid() = user_id
    and exists (select 1 from public.credit_cards c where c.id = card_id and c.user_id = auth.uid())
    and (transaction_id is null or exists (
      select 1 from public.transactions t
      where t.id = card_cashback_receipts.transaction_id and t.user_id = auth.uid()
        and t.card_id = card_cashback_receipts.card_id and t.kind = 'cashback' and t.amount > 0)));
drop policy if exists own_receipt_update on public.card_cashback_receipts;
create policy own_receipt_update on public.card_cashback_receipts
  for update to authenticated using (auth.uid() = user_id)
  with check (auth.uid() = user_id
    and exists (select 1 from public.credit_cards c where c.id = card_id and c.user_id = auth.uid())
    and (transaction_id is null or exists (
      select 1 from public.transactions t
      where t.id = card_cashback_receipts.transaction_id and t.user_id = auth.uid()
        and t.card_id = card_cashback_receipts.card_id and t.kind = 'cashback' and t.amount > 0)));
drop policy if exists own_receipt_delete on public.card_cashback_receipts;
create policy own_receipt_delete on public.card_cashback_receipts
  for delete to authenticated using (auth.uid() = user_id);

revoke all on public.card_spend_targets, public.card_target_checks, public.card_cashback_receipts from anon, authenticated;
grant select, insert, update, delete
  on public.card_spend_targets, public.card_target_checks, public.card_cashback_receipts to authenticated;

-- ---------------------------------------------------------------------------
-- 6. User bị khoá: chặn ngay cả với access token còn hạn (quy ước 20261028100000).
-- ---------------------------------------------------------------------------
do $$
declare t text;
begin
  foreach t in array array['card_spend_targets', 'card_target_checks', 'card_cashback_receipts'] loop
    execute format('drop policy if exists not_suspended on public.%I', t);
    execute format(
      'create policy not_suspended on public.%I as restrictive for all to authenticated
         using (not (select public.is_suspended())) with check (not (select public.is_suspended()))', t);
  end loop;
end $$;
