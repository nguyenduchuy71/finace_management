<!-- Tách từ CLAUDE.md (import bằng @ qua testing-and-deployment.md). Rollout, đo, giám sát, xoay secret AI classifier. -->

## AI classifier — vận hành

Thứ tự deploy: `testing-and-deployment.md` → "AI nightly classifier — thứ tự deploy". Kiến trúc: `ai-classifier.md`.

### Rollout

| Giai đoạn | Cấu hình | Việc |
|---|---|---|
| Tuần 0 | `AI_AUTOWRITE_ENABLED=false`; chủ app bật opt-in ở Cài đặt | Gợi ý + nháp 1 chạm chạy THẬT. `would_autowrite` chỉ để đo |
| 2 tuần đo | như trên | Chạy truy vấn đo bên dưới mỗi tuần |
| Bật auto-ghi | `AI_AUTOWRITE_ENABLED=true` + user bật cờ con | Chỉ khi đủ TẤT CẢ tiêu chí dưới |

`AI_DRY_RUN=true` là chế độ TÙY CHỌN để kiểm tra pipeline: chỉ ghi `ai_kind`, không gợi ý/nháp (tin vẫn ở hàng đợi, không
đốt `ai_attempts`, vẫn tiêu quota đêm; mỗi tin tối đa 1 lần/đêm). Không cần cho rollout thường.
Kiểm không claim lặp: `select count(distinct m), sum(1) from ai_classify_jobs j, unnest(j.message_ids) m where night = (now() at time zone 'Asia/Ho_Chi_Minh')::date;`
(hai số phải gần bằng nhau; chỉ lệch khi tin verdict invalid được claim lại ở real mode, tối đa `AI_CLASSIFY_MAX_ATTEMPTS`).

**Tiêu chí bật auto-ghi** (phải đủ cả):
1. Precision ≥ 99% trên bộ tin thật có nhãn: eval-set phase 0 mở rộng bằng tin dry-run mà user đã chốt, mục tiêu ≥ 200 mẫu `transaction`.
2. 2 tuần dry-run sạch: precision `would_autowrite` ≥ 99%, 0 giao dịch thật bị gắn promo, ≥ 95% đêm xong trong ngân sách phút
   (`WORKER_BUDGET_MIN`=55 trên runner).

Sau khi bật: theo dõi tỉ lệ Hoàn tác hằng tuần (`ai_undone_at`); tăng bất thường → đặt `AI_AUTOWRITE_ENABLED=false`
(`supabase secrets set AI_AUTOWRITE_ENABLED=false`, rồi deploy lại `ai-worker` để chắc chắn env mới được nạp).

### Truy vấn đo (tuần 0 → 2 tuần)

```sql
-- Verdict AI so với lựa chọn cuối của user (tin đã resolved bởi user, trong 14 ngày)
select ai_kind, kind, count(*) from unparsed_messages
 where ai_classified_at > now() - interval '14 days' and resolved group by 1,2 order by 1,2;

-- Nháp would_autowrite có khớp giao dịch user ghi tay không (số tiền + TK/thẻ)
select count(*) filter (where (m.ai_draft->>'amount')::bigint = t.amount
                         and coalesce(m.ai_draft->>'account_id', m.ai_draft->>'card_id') = coalesce(t.account_id, t.card_id)::text) as match,
       count(*) as total
  from unparsed_messages m join transactions t on t.id = m.transaction_id
 where (m.ai_draft->>'would_autowrite')::boolean;

-- Thông lượng theo đêm
select night, sum(msg_count), max((stats->>'elapsed_s')::int), avg((stats->>'s_per_msg')::numeric)
  from ai_classify_jobs group by 1 order by 1 desc;
```

Precision nháp: số nháp user xác nhận mà giao dịch khớp nháp (số tiền + TK/thẻ) / tổng nháp đã xử lý. DB KHÔNG lưu việc user có sửa nháp
trước khi xác nhận, nên đo gián tiếp bằng so khớp như truy vấn thứ hai.

Volume trước rollout (read-only, chỉ chạy khi user cho phép):

```sql
select user_id, date_trunc('day', received_at) d, count(*) from unparsed_messages
 where reason in ('no_match','invalid_parse','invalid_payload') and received_at > now() - interval '30 days'
 group by 1,2 order by 3 desc limit 20;
```

Số đo 2026-11-29 (prod): tối đa 24 tin/ngày, backlog 333 đang mở; trần 50/user dọn backlog trong ~7 đêm.

### Giám sát hằng ngày

```sql
-- Đêm qua có chạy không? (> 48h = kiểm workflow)
select max(claimed_at) from ai_classify_jobs;

-- Job expired nhiều = worker treo / lease hết trước khi report
select status, count(*) from ai_classify_jobs where claimed_at > now() - interval '3 days' group by 1;

-- Số tin mỗi đêm (trần 200/đêm tổng)
select night, count(*) jobs, sum(msg_count) msgs from ai_classify_jobs group by 1 order by 1 desc limit 14;
```

- Workflow lỗi (vd 401, llama không lên): GitHub gửi email cho chủ repo.
- Cron có thể trễ hoặc bị bỏ: nếu `max(claimed_at)` cũ, chạy `workflow_dispatch` tay. Theo plan phase 7 (kiểm 2026-11-29), luật
  GitHub tự tắt `schedule` sau 60 ngày không hoạt động chỉ áp cho repo PUBLIC; repo worker là PRIVATE. Vẫn kiểm `max(claimed_at)` định kỳ.
- `ai_attempts`: mỗi claim thật tăng 1 cho mọi tin trong lô (kể cả lease hỏng, verdict invalid). Tin đạt `AI_CLASSIFY_MAX_ATTEMPTS`
  (3) rời hàng đợi AI vĩnh viễn (vẫn hiện ở hộp tin cho user tự phân loại). Lô `expired` đã tốn lượt thử của mọi tin trong lô.

### Xoay secret `AI_WORKER_SECRET`

Phạm vi thiệt hại khi lộ (S1 review phase 3): kẻ có secret chỉ claim được (≤ `AI_CLAIM_MAX_PER_HOUR`/giờ, nhận tin đã che) và
đốt `ai_attempts` của tin. Ảnh hưởng là **sẵn sàng dịch vụ**, không lộ dữ liệu thêm ngoài tin đã che. Xoay ngay khi nghi lộ.

1. Sinh secret mới (không echo, không lưu vào shell history): `openssl rand -hex 32`.
2. Supabase: `supabase secrets set AI_WORKER_SECRET=<mới>` rồi `supabase functions deploy ai-worker --no-verify-jwt`.
   Secret cũ mất hiệu lực NGAY (không có dual-key).
3. Repo private → Settings → Secrets → cập nhật `AI_WORKER_SECRET` cùng giá trị.
4. Kiểm: `workflow_dispatch` một lần; log phải có `done:` không có 401.

Giữa bước 2 và 3 lượt cron sẽ nhận 401 và worker thoát 1 (GitHub gửi email). Làm 2 và 3 liền nhau, tránh 00:00–00:30 ICT (giờ cron).
Nghi lộ: xem job bất thường (cron chỉ chạy 1 lần/đêm lúc 00:00 ICT; `claimed_at` ngoài khung đó là bất thường, trừ lần dispatch tay):

```sql
select id, claimed_at, msg_count, status from ai_classify_jobs order by claimed_at desc limit 20;
```
