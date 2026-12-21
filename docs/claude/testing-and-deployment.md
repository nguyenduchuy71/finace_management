<!-- Tách từ CLAUDE.md (import bằng @). Test và deploy. -->

## Testing

| Loại | File | Cần Docker |
|---|---|---|
| Unit | `src/**/*.test.{ts,tsx}` | Không |
| Integration | `src/**/*.integration.test.ts` | Có (`supabase start`) |
| Parser (Deno) | `supabase/functions/parse-transaction/parsers.test.ts` | Có |
| AI classifier (Deno) | `supabase/functions/ai-worker/*.test.ts`, `resolve-unparsed/undo-ai.test.ts` | Có |
| AI classifier (SQL) | `supabase/tests/ai-classifier.sql` (Postgres 17 tạm, hướng dẫn ở đầu file) | Có |
| AI worker (repo private) | `worker.test.ts` (`deno test --allow-all worker.test.ts`, fetch giả) | Không |

Component test mock ở tầng service (`vi.mock('@/services/...')`), không chạm DB.
Integration test chạy trên Supabase local với `supabase/seeds/seed.sql` — số liệu cố định,
kỳ vọng ghi ở cuối file seed. `src/test/integration-setup.ts` chặn không cho trỏ vào
production (bảo vệ khỏi `db reset` xoá data thật).

**Chạy integration:** `.env`/`.env.local` trỏ remote nên guard sẽ chặn. Tạo `.env.test.local` (gitignored, ưu tiên cao
nhất) trỏ về local: `VITE_SUPABASE_URL=http://127.0.0.1:54321` + `VITE_SUPABASE_ANON_KEY` lấy từ `supabase status -o env`.
Cổng 54321/54322 phải trống (các stack Supabase của dự án khác dùng cùng cổng).

**Quy ước test:**
- Các file integration **dùng chung 1 DB** với `services.integration.test.ts` (assert tổng cố định theo seed) → mọi dữ liệu
  tạo ra phải dọn sạch, kể cả khi test fail (`afterAll` + dọn dữ liệu sót ở `beforeAll`; xoá thẻ bằng RPC `delete_credit_card`).
- Form dài: điền bằng `fireEvent.change`, **không** `userEvent.type` từng phím — chậm gấp chục lần khi cả bộ chạy song
  song và vượt timeout 5s.
- Component dùng hook thật cần 1 test **mount thật** (render loop từng lọt qua hàng trăm test xanh vì không test nào mount nó).
- Sau khi thêm test, **phá code có chủ đích** (mutation thủ công) để chắc test thật sự bắt được lỗi. **Sao lưu file trước** và khôi phục
  từ bản sao. **Không** `git checkout <file>` để khôi phục: nó xoá mất thay đổi chưa commit.
- **Test UI timeout trên máy đang tải cao** thường do tranh CPU khi vitest chạy song song mặc định. Chạy `--maxWorkers=6` để phân biệt
  timeout do tải với lỗi thật.

Integration hộp tin seed `unparsed_messages` bằng service_role **local**: thêm `VITE_TEST_SERVICE_ROLE_KEY` (SERVICE_ROLE_KEY của
`supabase status -o env`) vào `.env.test.local` — file chỉ nạp ở mode test, không vào bundle.

**Thanh toán:** `src/services/payments.integration.test.ts` (tạo đơn bằng service_role, fulfill, tự dọn); SQL: `supabase/tests/payment-orders-rls.sql`,
`payment-fulfill.sql` (3 giai đoạn seq/setup/assert, có tranh chấp nhiều session — hướng dẫn ở đầu file). Deno: `_shared/*.test.ts`.

**RLS chéo 2 user** (integration chỉ có 1 test user): `supabase/tests/card-crud-rls.sql`, `card-cashback-tiers-rls.sql`, `unparsed-accounts-rls.sql`,
`api-keys-rls.sql`, `admin-rls.sql`, `card-spend-targets-rls.sql`, `credit-ledger-rls.sql`, `credit-security-fixes.sql`, `payment-reconcile-cron.sql` (dựng stub `net`/`vault`) chạy trên Postgres 17 tạm
(`docker run postgres:17-alpine` + `scratch-stub.sql` giả `auth.uid()`), hướng dẫn ở đầu file. Không chạy trên stack Supabase đang dùng.
`payment-fulfill.sql` và `admin-orders.sql` (admin xử lý đơn: `mark_paid` cộng đúng 1 lần kể cả 4 session song song) cũng có giai đoạn song song (lệnh ở đầu file).
`credit-concurrency.sql` cần nhiều session `psql` thật chạy song song (3 giai đoạn, lệnh ở đầu file): `FOR UPDATE` của `ingest_transaction` —
bỏ nó (hoặc bỏ kiểm số dư) là test đỏ. Trong file SQL, subquery cùng câu SELECT với lời gọi hàm ghi chỉ thấy dữ liệu TRƯỚC khi ghi:
đọc trạng thái sau hành động bằng câu lệnh riêng hoặc hàm plpgsql (`t.cnt`, `t.bal`).
`scratch-stub.sql` cho `auth.users.email_confirmed_at` mặc định `now()` (user test coi như đã xác nhận email — nếu không sẽ không có credit chào mừng); ca chưa xác nhận
insert `email_confirmed_at = null` tường minh. `credit-security-fixes.sql` phủ C1 (insert giao dịch bị chặn), phân loại tính phí (trừ 1 / unlimited / hết credit / người khác / khoá),
credit chào mừng sau xác nhận email, replay bỏ dòng hỏng, thứ tự replay, admin cộng → replay, `discard_backfilled_tx`.
**Seed giao dịch trong integration test**: `authenticated` không INSERT được `transactions` → dùng `createServiceClient()` (`src/test/integration-admin.ts`); phân loại tin
dùng `resolveViaRpc` (`src/test/integration-resolve.ts`, RPC service_role vì local không `functions serve`) và hoàn credit đã trừ bằng `restoreCreditAfterTest`.
Integration credit (`credit-ledger.integration.test.ts`) tự chứa: đưa số dư test user về 1 rồi khôi phục (xoá dòng sổ cái do test tạo, tính lại `balance = sum(delta)`).

---

## Deployment (Vercel)

- **Chỉ deploy qua GitHub Actions, SAU khi CI xanh** (`.github/workflows/ci.yml`): job `verify` (lint, unit, build,
  Deno check + test parser) → job `deploy` (`needs: verify`) bằng Vercel CLI. Push `main` (merge PR) → production; PR chỉ chạy `verify`, KHÔNG deploy preview
  (bỏ qua PR từ fork). Git Integration của Vercel **tắt** (`"git": { "deploymentEnabled": false }` trong `vercel.json`)
  — bật lại là Vercel deploy song song, không chờ CI.
- GitHub secrets bắt buộc: `VERCEL_TOKEN`, `VERCEL_ORG_ID`, `VERCEL_PROJECT_ID` (`vercel link` → `.vercel/project.json`).
  Thiếu thì job deploy fail rõ ràng (không deploy gì).
- Integration test không chạy ở CI (cần stack Supabase + seed bị gitignore) → chạy local trước khi merge.
- **Migration `20261101100000` (sửa bảo mật credit): `supabase db push` rồi deploy NGAY** `supabase functions deploy resolve-unparsed`, `parse-transaction`
  (`--no-verify-jwt`), `admin`, và deploy web (Vercel qua CI) — web cũ gọi RPC `resolve_unparsed` đã bị DROP (hộp tin lỗi), `parse-transaction` cũ không map
  `no_account`, và không có function `resolve-unparsed` thì web mới không phân loại được. Production **phải bật email confirmations + SMTP** trước/cùng lúc (credit chào mừng
  giờ chỉ cấp sau xác nhận; user đã có đã được backfill từ migration trước).
- Deploy function thanh toán (thủ công, sau `db push`): `supabase functions deploy create-payment`;
  `supabase functions deploy payment-ipn-momo --no-verify-jwt`; `supabase functions deploy payment-ipn-zalopay --no-verify-jwt`;
  `supabase functions deploy payment-reconcile --no-verify-jwt` (+ `supabase secrets set` các biến thanh toán ở CLAUDE.md).
- Install: `npm ci`; Build: `tsc -b && vite build` → `dist/`; Region: `sfo1`
- Env: `VITE_SUPABASE_URL` + `VITE_SUPABASE_ANON_KEY` đặt trong Vercel dashboard. Job deploy dùng `vercel deploy`
  (**build trên Vercel**), KHÔNG `vercel pull` + `--prebuilt`: biến loại Sensitive không kéo về được (`vercel pull` ghi
  `"[SENSITIVE]"`), build trên runner đóng gói chuỗi đó làm URL → production trắng trang "Invalid supabaseUrl" (2026-10-21).
  `vite.config.ts` làm `vite build` FAIL khi `VITE_SUPABASE_URL` không phải URL http(s) hợp lệ.

---

## AI nightly classifier — thứ tự deploy (production)

Chi tiết kiến trúc: `ai-classifier.md`. Rollout, tiêu chí bật auto-ghi, giám sát, xoay secret: `ai-classifier-ops.md`.
AI KHÔNG dùng pg_cron / pg_net / Vault: runner kéo việc qua edge `ai-worker`.

1. `supabase db push` (migration `20261129100000` → `20261129130000`, sau đó `20261221110000`: dry-run claim mỗi tin tối đa 1 lần/đêm). Cột mới mặc định tắt, luồng cũ không đổi.
2. NGAY sau đó: `supabase functions deploy resolve-unparsed` (action `undo_ai`) và `supabase functions deploy ai-worker --no-verify-jwt`.
   Function mới trên DB cũ lỗi (thiếu RPC/cột) → luôn `db push` TRƯỚC. `parse-transaction` KHÔNG cần deploy lại.
3. `supabase secrets set AI_WORKER_SECRET=<ngẫu nhiên ≥ 32 byte> AI_AUTOWRITE_ENABLED=false` (+ `AI_CLASSIFY_MAX_PER_RUN=200`,
   `AI_CLASSIFY_MAX_PER_USER=50` nếu muốn tường minh). `AI_DRY_RUN` mặc định `false` cho rollout (xem ops; `true` chỉ đo `ai_kind`).
4. Repo PRIVATE `vi-jade-ai-worker` → Settings → Secrets and variables → Actions: `AI_WORKER_URL=https://<ref>.supabase.co/functions/v1/ai-worker`
   và `AI_WORKER_SECRET` (cùng giá trị bước 3). Bật Actions; kiểm Billing còn phút (2.000 phút/tháng cho private).
   Workflow chỉ chạy trên `main` (`if: github.ref == 'refs/heads/main'`).
5. `workflow_dispatch` một lần (cache lạnh, ~2 phút setup). Kiểm log chỉ có số đếm (`done: jobs=… applied=…`), và:
   `select id, status, msg_count, stats from ai_classify_jobs order by claimed_at desc limit 3;` → `status='done'`, có `stats.s_per_msg`.
6. Web (CI push `main`) SAU bước 1: Settings select cột `ai_*`, transactionQuery embed `unparsed_messages`.

Quy tắc an toàn cho repo worker: **phải PRIVATE** (log Actions và eval-set chứa nội dung đã che); không đặt service_role / DB URL vào repo;
không `echo` nội dung tin, không upload artifact; `llama-server` chỉ bind `127.0.0.1`.

Test trước deploy (CI đã chạy `deno check ../ai-worker/index.ts` + `deno test` trong job verify): SQL `ai-classifier.sql` trên scratch PG17
(lệnh ở đầu file) và `npm run test:integration` local cho `unparsed-inbox.integration.test.ts`.

## Mục tiêu cà thẻ — thứ tự deploy

`supabase db push` (migration `20261221100000`) TRƯỚC khi web mới lên: web mới select `credit_cards.target_period` (mapper bắt buộc)
và 3 bảng mới — web mới trên DB cũ làm trang thẻ lỗi. Không edge function nào đổi. Nạp dữ liệu từ sheet: phase 6 của plan (SQL 1 lần, không commit).

## Quên mật khẩu (production) — làm tay một lần

Luồng: `/forgot-password` → `resetPasswordForEmail(redirectTo = <origin>/reset-password)` → email → `/reset-password` (phiên khôi phục) → `updateUser({ password })`.
1. Supabase Auth → URL Configuration: **Site URL** = domain Vercel production; **Redirect URLs** thêm `https://<domain>/reset-password`
   (và URL preview nếu muốn thử ở preview). Thiếu thì GoTrue bỏ `redirect_to`, đưa user về Site URL: user có phiên khôi phục ở trang chủ
   nhưng không thấy form đặt mật khẩu. Local đã chạy được với `config.toml` hiện tại (đã thử E2E qua Mailpit 2026-11-10).
2. SMTP: SMTP mặc định chỉ 2 email/giờ (dùng chung với email xác nhận đăng ký) — user sẽ gặp "Gửi quá nhiều lần". Cần SMTP riêng (mục 1 checklist dưới).
3. Captcha (khi bật): GoTrue kiểm captcha cả ở `/recover` — trang Quên mật khẩu đã gửi `captchaToken`.

## Checklist bật `enable_signup` (production) — chỉ tài liệu, làm tay

⚠️ Thực tế (kiểm 2026-11-05): production ĐANG MỞ signup từ 2026-10-27 (user quyết định), xác nhận email bật nhưng dùng SMTP
mặc định (`rate_limit_email_sent = 2`/giờ) và CHƯA có captcha — mục 1 nên làm sớm nhất.

Production giữ `enable_signup = false` cho tới khi đủ TẤT CẢ:
1. Email confirmations bật + SMTP riêng (credit chào mừng chỉ cấp sau khi xác nhận email) + captcha production.
   Turnstile, ĐÚNG thứ tự: (a) tạo widget ở Cloudflare (domain Vercel); (b) đặt `VITE_TURNSTILE_SITE_KEY` ở Vercel Production rồi
   deploy — chỉ hiện widget, chưa bắt buộc; (c) PATCH `/config/auth` `security_captcha_enabled: true`,
   `security_captcha_provider: "turnstile"`, `security_captcha_secret`. Làm (c) trước (b) = mọi đăng nhập/đăng ký bị từ chối.
   Mẫu khối `[auth.email.smtp]` / `[auth.captcha]` có trong `supabase/config.toml` (comment).
2. `credit_settings` / `credit_packages` đúng giá; ít nhất 1 ví (MoMo hoặc ZaloPay) có merchant production, `supabase secrets set` key
   production, `PAYMENT_ENV=production`, thử nạp thật gói nhỏ nhất.
3. Biến pháp lý đã đặt ở Vercel Production: `VITE_LEGAL_OPERATOR_NAME`, `VITE_LEGAL_CONTACT_EMAIL`, `VITE_DATA_REGION`
   (thiếu thì build production FAIL); đọc lại `/privacy`, `/terms` trên bản deploy, nên nhờ luật sư rà.
4. `pg_cron` + `pg_net` bật ở production; job `purge-raw-text` và `payment-reconcile` có trong `cron.job` (xem `database-schema.md` và mục dưới); `parse_rate_by_source` beta ≥ 90%.
5. Rồi mới bật signup (config Auth qua Management API, xem memory production-supabase-ops).

### Lịch đối soát thanh toán (Supabase Cron)

Migration `20261103100000_payment_reconcile_cron.sql`: job `payment-reconcile` (`*/5 * * * *`) chạy `select public.invoke_payment_reconcile()`,
hàm này đọc URL + secret từ **Vault lúc chạy** rồi `net.http_post` tới edge function `payment-reconcile` (header `x-reconcile-secret`).
Không secret nào nằm trong migration hay `cron.job.command`. Thiếu extension / vault / secret thì hàm trả `skipped:*` và không làm gì (không lỗi).
Local: migration tự đặt lịch (pg_cron/pg_net/vault có sẵn) nhưng chưa có secret nên job im lặng; xem `select public.invoke_payment_reconcile()` → `skipped:no_secret`.
Mỗi lần chạy (kể cả `skipped:*`) ghi 1 dòng `payment_events` (source `reconcile`); tab admin "Đơn thanh toán" hiện banner cảnh báo khi kết quả gần nhất là `skipped:*`, quá 15 phút không có dòng mới, request pg_net trả non-2xx (nếu `net._http_response` đọc được), hoặc có đơn pending kẹt > 15 phút. Trên Supabase thật nếu service_role không đọc được `net._http_response` thì status_code luôn null (chỉ mất cảnh báo non-2xx); kiểm bằng `select * from net._http_response order by id desc limit 5`.

Production (một lần):
1. Dashboard → Database → Extensions: bật `pg_cron` và `pg_net` (Vault đã bật sẵn).
2. `supabase secrets set RECONCILE_SECRET=<chuỗi ngẫu nhiên dài>` và `supabase functions deploy payment-reconcile --no-verify-jwt`.
3. SQL (Management API / SQL editor), hai secret **phải khớp**: `payment_reconcile_secret` = `RECONCILE_SECRET`:
   `select vault.create_secret('https://<ref>.supabase.co/functions/v1/payment-reconcile', 'payment_reconcile_url');`
   `select vault.create_secret('<giá trị RECONCILE_SECRET>', 'payment_reconcile_secret');`
4. Nếu migration chạy khi chưa bật extension: chạy lại khối `do $cron$ … $cron$` ở cuối file (hoặc đúng dòng
   `select cron.schedule('payment-reconcile', '*/5 * * * *', 'select public.invoke_payment_reconcile()')`).
5. Kiểm: `select jobname, schedule from cron.job;` · `select * from cron.job_run_details order by start_time desc limit 5;` ·
   `select status_code, content from net._http_response order by id desc limit 5;` (mong 200). Đổi secret = `vault.update_secret`.
