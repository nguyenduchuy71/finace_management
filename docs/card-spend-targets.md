# Mục tiêu cà thẻ tín dụng

Thay tab CARD của Google Sheet: mỗi thẻ có nhiều **mục tiêu chi tiêu** cho mỗi kỳ (ví dụ "Ăn uống 3 triệu", "Tối thiểu 5 giao
dịch"), app theo dõi tiến độ và hỏi "đã nhận hoàn tiền kỳ trước chưa". Plan: `plans/261221-1303-card-spend-target-checklist/`.
Migration: `supabase/migrations/20261221100000_card_spend_targets.sql`. Hoàn tiền ước tính theo rule là tính năng khác: `credit-card-cashback.md`.

## 1. Mô hình

- **Lai tự động + tay.** Mục tiêu có MCC (`mccs`, 1..10 mã): app tự cộng giao dịch CHI của thẻ trong kỳ có MCC thuộc danh sách
  (`amount < 0`, `kind` là `normal` hoặc thiếu — bỏ `internal_transfer`, `cashback`, tiền vào). Mục tiêu không MCC: user tự đánh dấu.
- Điều kiện: `target_amount` (đ) và/hoặc `min_tx_count`; ít nhất một (CHECK ở DB + form). Có cả hai thì phải đạt cả hai.
- **Tính khi đọc**, không lưu tiến độ (như hoàn tiền, quyết định #9). DB chỉ lưu định nghĩa mục tiêu, override theo kỳ và xác nhận hoàn tiền.
- Trạng thái kỳ: override (`card_target_checks.status` = `done` | `skipped`) thắng; không có override thì mục tiêu MCC = `done` khi đạt,
  ngược lại `pending`; mục tiêu tay = `pending`. UI: "Tự động / Chưa xong · Đã xong · Không cà"; chọn lựa chọn đầu = xoá override.
- Chỉ **thẻ tín dụng** (thẻ debit của sheet chưa hỗ trợ).

## 2. Kỳ (`src/utils/spend-target-period.ts`)

- Chọn theo thẻ: `credit_cards.target_period` = `statement_cycle` (mặc định, trùng `computeCurrentCycle`) hoặc `calendar_month`
  (tháng dương lịch theo giờ VN). Đặt ở form Sửa thẻ ("Kỳ mục tiêu cà"). Không ảnh hưởng chu kỳ sao kê / hoàn tiền ước tính.
- Kỳ là khoảng nửa mở `[startISO, endISO)`, mốc 00:00 VN. Khoá kỳ `period_start` = ngày VN đầu kỳ (`yyyy-MM-dd`, cột `date`).
- `daysUntilClose` làm tròn lên; màu theo `cycleUrgency` (≤ 3 ngày gấp, ≤ 7 sắp tới).

## 3. Hoàn tiền kỳ trước

- Chỉ thẻ có ≥ 1 rule hoàn tiền (`card_cashback_rules`) mới có dòng này và được đếm vào "thẻ chưa nhận hoàn tiền"
  (`listCardIdsWithCashbackRules`, key `['cashbackRules','cardIds']`; thêm/xoá rule invalidate key này). Thẻ không rule: `cashback = null`.
- Gợi ý: GD `kind = 'cashback'`, tiền vào, cùng thẻ, về trong `[kỳ trước.end, +45 ngày)` (`CASHBACK_SUGGEST_WINDOW_DAYS`), chưa gắn
  receipt nào → GD sớm nhất. User bấm "Xác nhận" mới ghi (`card_cashback_receipts.transaction_id`). Không có gợi ý → "Đánh dấu đã nhận"
  (receipt không GD). "Bỏ đánh dấu" xoá receipt.
- Một GD chỉ xác nhận cho MỘT kỳ (unique một phần trên `transaction_id`; lỗi `23505` → "Khoản hoàn tiền này đã được xác nhận cho kỳ khác.").
- Xoá GD hoàn tiền: receipt còn, `transaction_id` về null (vẫn tính "đã nhận").

## 4. Dữ liệu và quyền

```
credit_cards.target_period   'statement_cycle' | 'calendar_month' (default statement_cycle)
card_spend_targets       id, user_id, card_id → credit_cards (cascade), label 1..120, target_amount bigint > 0 | null,
                         min_tx_count 1..100 | null, mccs text[] (≤ 10, mỗi mã 4 chữ số), note ≤ 500, sort, created_at
card_target_checks       id, user_id, target_id → card_spend_targets (cascade), period_start date, status done|skipped,
                         updated_at — unique (target_id, period_start)
card_cashback_receipts   id, user_id, card_id → credit_cards (cascade), period_start date,
                         transaction_id → transactions (set null) | null, confirmed_at — unique (card_id, period_start),
                         unique (transaction_id) where not null
```
- Không RPC, không trigger: client ghi bảng trực tiếp dưới RLS (upsert `onConflict` theo 2 unique trên).
- RLS `auth.uid() = user_id`; insert/update kiểm **bản ghi cha thuộc user** (thẻ / mục tiêu); receipt có GD thì GD phải của user,
  của ĐÚNG thẻ đó và `kind = 'cashback'`. `anon` bị revoke; 3 bảng nằm trong RESTRICTIVE `not_suspended`.
- Xoá thẻ (`delete_credit_card`): xoá GD (receipt → null) rồi thẻ (cascade mục tiêu, override, receipt).

## 5. Code

| Lớp | File |
|---|---|
| Types | `types/spend-target.ts` (Zod + enum), `types/spend-target-form.ts`; `TargetPeriodSchema` ở `types/creditCard.ts` |
| Services | `spend-targets.ts` (CRUD mục tiêu), `spend-target-period-state.ts` (override + receipt), `card-period-activity.ts` (GD mọi thẻ trong khoảng) |
| Utils | `spend-target-period.ts`, `spend-target-progress.ts` (`computeTargetProgress`, `suggestCashbackReceipt`, `buildCardChecklist`, `summarizeChecklist`) |
| Hooks | `useSpendTargets`, `useTargetPeriodState`, `useTargetChecklist` (ghép thẻ + mục tiêu + override + receipt + GD, đọc `useNow`) |
| UI | `features/creditCards/targets/*`: `SpendTargetsSection` (tab "Từng thẻ", dưới khối chu kỳ), `SpendTargetsEditorDialog` + `SpendTargetForm`, `TargetChecklist` (tab `?view=targets`) + `TargetChecklistSearch` |

**Tìm thẻ ở tab Mục tiêu:** ô tìm lọc `checklist` ở client bằng `matchesCardQuery` (`utils/card-search.ts`, cùng luật với ô chọn thẻ:
tên thẻ / ngân hàng không dấu, 4 số cuối). State cục bộ (không URL/store). Tóm tắt tính theo danh sách ĐÃ LỌC; hint "n thẻ chưa có mục tiêu"
theo tổng. Không khớp → thông báo riêng + "Xoá tìm kiếm", không dùng EmptyState "Chưa có mục tiêu".

**Query key:** GD kỳ dùng `['cardCycleExpenses', 'targets', from, to]` — KHÔNG đặt dưới `creditCardTransactions`
(`useUpdateTransactionMcc` patch mọi cache đó theo dạng infinite `pages`, cache thường sẽ vỡ). Nhờ chung tiền tố `cardCycleExpenses`,
sửa MCC / sửa GD / mutation thẻ / hoàn tác AI / hộp tin đều làm tiến độ cập nhật. Khoảng = hợp các kỳ hiện tại của thẻ có mục tiêu;
`now` KHÔNG nằm trong queryKey (đổi mỗi phút). Khác: `spendTargets`, `targetChecks`, `cashbackReceipts` (sửa/xoá thẻ invalidate cả ba).

## 6. Giới hạn đã biết

- Tiến độ chỉ đúng khi GD đã được gán MCC (SMS ngân hàng VN không có MCC). Thẻ có mục tiêu MCC hiện số "GD chưa gán MCC" của kỳ.
- Đổi ngày sao kê / kỳ mục tiêu giữa kỳ làm khoá kỳ đổi: override cũ không còn khớp (không mất, chỉ không hiện).
- Điều kiện kết hợp phức tạp (vd "cà thứ 6 và ≥ 500k/GD") không mô hình hoá: ghi vào `note` và đánh dấu tay.
- Không import trong app: dữ liệu sheet nạp một lần bằng SQL (phase 6 của plan, file chứa dữ liệu thật, không commit).

## 7. Kiểm thử

- SQL RLS chéo 2 user: `supabase/tests/card-spend-targets-rls.sql` (Postgres 17 tạm, hướng dẫn ở đầu `card-crud-rls.sql`).
- Unit: `spend-target-period.test.ts` (biên kỳ, kẹp ngày 31, giao năm), `spend-target-progress.test.ts`, `spend-target-form.test.ts`,
  `spend-targets.test.ts` (service); render: `features/creditCards/targets/*.test.tsx` (`SpendTargetsSection` và `TargetChecklist` mount THẬT hook).
