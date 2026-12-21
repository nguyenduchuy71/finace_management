<!-- Tách từ CLAUDE.md (import bằng @). AI nightly classifier cho hộp tin: luồng, quyết định, DB, hoàn tác. -->

## AI nightly classifier (hộp tin chưa phân loại)

Mỗi đêm 00:00 ICT, runner GitHub Actions của repo **PRIVATE** `vi-jade-ai-worker` chạy model mở tự host
(Qwen3-4B-Instruct-2507 Q4_K_M qua llama.cpp `b12387`, CPU 2 vCPU) phân loại tin `no_match` / `invalid_parse` /
`invalid_payload` của user đã bật opt-in. Không dùng nhà cung cấp AI bên thứ ba. Lần gọi AI **không trừ credit**.
Credit chỉ trừ khi giao dịch được ghi: **auto-ghi** (tắt mặc định) hoặc user bấm "Xác nhận" nháp (1 credit, như phân loại tay).

Kiến trúc **pull**: runner chỉ có `AI_WORKER_URL` + `AI_WORKER_SECRET`, KHÔNG có service_role. Mọi truy cập DB đi qua
edge function `ai-worker`. **AI không dùng pg_cron / pg_net / Vault** (khác đối soát thanh toán).

```
cron 0 17 * * * UTC (repo private) -> worker.ts
  claim   POST ai-worker {action:'claim'}   -> ai_claim_candidates (RPC) -> maskForAi (server) -> {job_id, prompt, messages[{id, masked_text}]}
  classify llama-server 127.0.0.1:8080 (nội dung không rời máy runner)
  report  POST ai-worker {action:'report', job_id, items[{id, verdict}]} (<= 20/lô) -> parse -> hàng rào -> decide -> ai_apply_result / ai_resolve_unparsed
  final   POST ai-worker {action:'report', job_id, items:[], final:{elapsed_s, processed, actions}} -> job done
```

Contents: [Quyết định & hàng rào](#quyết-định--hàng-rào) · [Schema & RPC](#schema--rpc) · [Hoàn tác](#hoàn-tác) · [Giới hạn đã biết](#giới-hạn-đã-biết)

### Quyết định & hàng rào

`decide()` (thuần, `ai-decision.ts`) biến verdict thành một trong bốn hành động (`AiDecisionAction`):

| Verdict AI | Hành động | Kết quả trên tin |
|---|---|---|
| `unknown` | `mark` | `ai_kind='unknown'`, đặt `ai_classified_at`, tin ở lại hộp |
| `promo` / `card_reminder` | `suggest` | đổi `suggested_kind` (`ai_suggested=true` nếu khác regex); regex đã nói `transaction` thì GIỮ `transaction`; regex `promo` + AI `card_reminder` thì GIỮ `promo`; AI `promo` trên tin CÓ số tiền mà regex không nói promo → `unknown` (không ẩn/purge) |
| `transaction` thiếu số tiền / chiều | `suggest` | `suggested_kind='transaction'` |
| `transaction` có số tiền | `draft` hoặc `autowrite` | `ai_draft` (nháp 1 chạm); `autowrite` chỉ khi qua mọi hàng rào |

Hàng rào đối chiếu verdict với văn bản **gốc** (chưa che). Mã trong `ai_draft.failed_guards`:

| Mã | Kiểm tra |
|---|---|
| `amount` | số tiền có trong tin, đúng dấu theo chiều (`direction` in/out) |
| `date` | ngày giao dịch trong `AI_CLASSIFY_DATE_WINDOW_DAYS` ngày so với lúc nhận tin |
| `refs` | TK/thẻ resolve ra ĐÚNG 1 và `last4` của verdict có trong tin (MoMo `last4=null` không kiểm) |
| `promo` | regex `classify-unparsed` không thấy quảng cáo / nhắc sao kê |
| `user_autowrite_off` | user chưa bật "Cho phép AI tự ghi" |
| `autowrite_disabled` | cờ server `AI_AUTOWRITE_ENABLED` tắt |

`would_autowrite=true` khi **chỉ còn** `autowrite_disabled` lỗi: dùng để đo khi dry-run. `kind` = `internal_transfer`
nếu `detectInternalTransfer` nhận diện, còn lại `normal`. Autowrite chỉ ghi `normal` / `internal_transfer`.

`card_reminder` chỉ cho sao kê/hạn thanh toán thẻ tín dụng; thông báo dịch vụ và nhắc hoá đơn điện/nước là `promo` (prompt + `decide()`, 2026-12-21).

Luật recall: AI không bao giờ hạ tin regex `transaction` xuống promo; tin AI gắn promo bị xoá sau 7 ngày như tin regex
(`purgeStalePromos` đọc `suggested_kind`, không đọc `ai_suggested`).

### Schema & RPC

Migrations `20261129100000` → `20261129130000` + `20261221110000` (áp theo thứ tự; bản sau thay chữ ký bản trước):

- `user_settings`: `ai_classify_enabled`, `ai_autowrite_enabled` (default false, `CHECK` autowrite ⇒ classify),
  `ai_consent_at` (trigger `trg_user_settings_ai_flags` đặt khi bật; tắt classify thì tự tắt autowrite).
  Authenticated chỉ `UPDATE` hai cờ bật/tắt.
- `unparsed_messages`: `ai_kind` (`transaction|card_reminder|promo|unknown`), `ai_suggested`, `ai_draft` jsonb,
  `ai_classified_at`, `ai_attempts` smallint, `ai_resolved_at` (dấu "AI ghi"), `ai_undone_at`, `ai_tx_id` uuid (**không FK**,
  sống sau khi giao dịch bị xoá). Index `unparsed_ai_candidates_idx` (phần chưa phân loại).
- `ai_classify_jobs`: 1 dòng = 1 lần claim: `status` (`in_progress|done|expired`), `message_ids uuid[]`, `msg_count`,
  `model`, `night` (ngày ICT), `claimed_at`, `expires_at` (lease), `ended_at`, `stats` jsonb (chỉ số đếm, không nội dung).
  RLS bật, **không policy**, chỉ `service_role`.
- RPC (4 hàm công khai + 1 helper; tất cả `security invoker`, `revoke` public/anon/authenticated, `grant` service_role):

| Hàm | Vai trò | Lỗi chính |
|---|---|---|
| `ai_claim_candidates(p_limit, p_max_per_run, p_max_per_user, p_window_days, p_max_attempts, p_lease_minutes, p_max_claims_per_hour, p_model, p_count_attempt)` | Lock toàn cục (`hashtextextended`), expire lease hết hạn, rate limit/giờ, trần đêm TỔNG + mỗi user, tạo job, bump `ai_attempts` (trừ khi `p_count_attempt=false`) | `22023` tham số <= 0; `54000` quá claim/giờ |
| `ai_apply_result(p_job_id, p_msg_id, p_patch, p_mode)` | Ghi kết quả. `final` đặt `ai_classified_at`; `probe` chỉ `ai_kind` (dry-run); `amend` chỉ `ai_draft` | `22023` mode lạ; `false` = lease mất / user tắt AI / đã xử lý |
| `ai_resolve_unparsed(p_user, p_msg_id, p_kind, p_tx, p_job_id)` | Auto-ghi: kiểm lease TRƯỚC, rồi cờ user, rồi tin đã `ai_kind='transaction'`, rồi bọc `resolve_unparsed_charged` (trừ 1 credit) và đặt `ai_resolved_at`, `ai_tx_id` | `55000` lease mất; `42501` user chưa bật autowrite; `22023` kind/contract sai |
| `undo_ai_resolution(p_user, p_tx_id, p_window_days)` | Hoàn tác (xem dưới) | `42501` user khoá; `P0002` không có tin AI ghi; `55000` quá cửa sổ |
| `undo_ai_for_source(p_user, p_card_id, p_account_id, p_window_days)` | Hoàn tác mọi giao dịch AI của 1 thẻ/TK trong cửa sổ (trước khi xoá nguồn), trả số credit đã hoàn | `22023` không đúng một nguồn; `42501` user khoá |
| `_ai_job_owns(p_job_id, p_msg_id)` | Helper lease: job `in_progress`, `expires_at > now()`, tin thuộc `message_ids` | — |

- Lease fencing: mọi đường ghi của worker đều qua `_ai_job_owns`. Worker cũ báo muộn bị từ chối trong DB, không dựa vào edge.
- Quota: `night` = ngày dương lịch ICT. Đã dùng = tổng `msg_count` của MỌI job cùng đêm (kể cả `expired`, kể cả dry-run).
  Trần mỗi user đếm tin distinct trong các job cùng đêm. Lô claim sắp theo `received_at` cũ nhất trước.
- Ứng viên claim: user `ai_classify_enabled` và chưa khoá; tin chưa resolved, `kind` null, `reason` thuộc 3 loại trên,
  `ai_classified_at` null, `ai_attempts < AI_CLASSIFY_MAX_ATTEMPTS`, trong `AI_CLASSIFY_WINDOW_DAYS`, `raw_text <> ''`,
  không đang bị lease bởi job khác.
- **Attempt accounting:** mỗi lần claim thật (không dry-run) tăng `ai_attempts` cho mọi tin trong lô, KỂ CẢ khi report
  không về (worker crash, lease hết hạn) và khi verdict invalid (không đặt `ai_classified_at`). Đạt `MAX_ATTEMPTS` (mặc định 3)
  thì tin rời hàng đợi AI vĩnh viễn. Dry-run (`AI_DRY_RUN=true`) không đốt lượt thử (`p_count_attempt=false`), nhưng
  VẪN tiêu quota đêm. Dry-run claim mỗi tin tối đa 1 lần/đêm (`20261221110000`): probe không đánh dấu tin, trước đó
  cùng ~20 tin bị claim lại 10 lần/đêm tới hết quota (prod 2026-12-21).
- `guard_unparsed_update` có ngoại lệ hẹp cho Hoàn tác (xem dưới). Các ngoại lệ cũ (FK `set null`) giữ nguyên.
- Nháp `ai_draft` chỉ chứa số tiền, ngày, merchant ngắn đã kiểm có trong tin, refs, `kind`, mã guard. Không có `raw_text`.

### Hoàn tác

- Nút "Hoàn tác" trên badge "AI ghi" (`AiResolvedBadge`), chỉ hiện trong cửa sổ `VITE_AI_UNDO_WINDOW_DAYS` (mặc định 7).
  Web gọi `resolve-unparsed` với `{action:'undo_ai', transaction_id}` (`src/services/ai-undo.ts`).
- RPC `undo_ai_resolution`: tìm tin theo `ai_tx_id` (chạy được cả khi giao dịch đã mất), xoá giao dịch nếu còn, đưa tin về
  `resolved=false, kind=null, transaction_id=null, ai_resolved_at=null, ai_tx_id=null, ai_draft=null`, đặt `ai_undone_at`,
  hoàn 1 credit (`refund`, ref = id giao dịch) **đúng 1 lần** và chỉ khi có dòng `usage`. Tin KHÔNG gửi AI lại (`ai_classified_at` giữ).
- Ngoại lệ trigger `guard_unparsed_update` (chỉ khi `old.ai_resolved_at` có giá trị và lần update gỡ nó, đặt `ai_undone_at`,
  role không phải `authenticated`/`anon`). Không dùng GUC; client không thể mở lại tin.
- Cửa sổ kẹp 1..30 ngày trong DB (`AI_UNDO_WINDOW_DAYS`, mặc định 7); quá hạn → 410 `undo_expired`.

### Giới hạn đã biết

- **Xoá thẻ / TK hoàn credit cho giao dịch AI** (chủ app chốt 2026-11-29): `useDeleteCreditCard` / `useDeleteAccount` gọi
  `resolve-unparsed` `{action:'undo_ai_for_source', card_id|account_id}` TRƯỚC RPC xoá → RPC `undo_ai_for_source` (service_role,
  dùng chung helper `_undo_ai_core` với `undo_ai_resolution`) hoàn tác mọi giao dịch AI của nguồn đó còn trong cửa sổ (hoàn credit,
  mở lại tin). Lỗi → huỷ xoá. Lý do đi đường này: `delete_credit_card`/`delete_bank_account` chạy quyền `authenticated`, không ghi được sổ cái.
- **Không có trigger trên `transactions`.** Web không có nút xoá từng giao dịch; giao dịch AI chỉ xoá được qua nút Hoàn tác trên badge.
  Xoá tay bằng SQL / dashboard thì không tự hoàn — gọi `undo_ai` theo id giao dịch sau đó vẫn hoàn được (tìm theo `ai_tx_id`).
- Dry-run và autowrite đều tiêu quota đêm. Quota 200/đêm đủ dư so với volume đo 2026-11-29 (tối đa 24 tin/ngày/prod, backlog 333 dọn trong ~7 đêm với trần 50/user).
- Promo tự xoá sau 7 ngày (kể cả tin AI gắn promo): có chủ đích, vì AI không bao giờ hạ tin regex `transaction`.
