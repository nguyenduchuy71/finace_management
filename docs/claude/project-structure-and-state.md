<!-- Tách từ CLAUDE.md (import bằng @). Cấu trúc thư mục, store, hook, type. -->

## Project Structure

```
src/
├── pages/               # DashboardPage, BankAccountsPage, CreditCardsPage
├── features/
│   ├── accounts/        # AccountTabs, RecordedTransactionsView, AccountFormDialog, DeleteAccountDialog
│   ├── unparsed/        # UnparsedInbox, UnparsedMessageItem (tin `no_credit` → "Chờ nạp credit", ẩn nút phân loại), ResolveUnparsedDialog, UnparsedCountBadge,
│   │                    #   AiDraftSuggestion (nháp AI: Xác nhận 1 chạm → resolve thường, tốn 1 credit; hoặc mở dialog điền sẵn)
│   ├── transactions/    # TransactionList (nhóm theo ngày), TransactionRow, TransactionListSkeleton, TransactionEmptyState,
│   │                    #   DayGroupHeader, LoadMoreFooter, TransactionListError (lỗi tải dùng chung 3 danh sách)
│   ├── creditCards/     # CreditCardSelector + MultiCardPicker (cùng dùng CardSearchListbox), CardVisual (thẻ vật lý),
│   │                    #   CycleProgress, MultiCardTransactionList (?view=all), CardFormDialog, DeleteCardDialog,
│   │                    #   BillingCycleGroup, BillingCycleInfoCard, CreditCardTransactionRow (chọn MCC, nút Sửa),
│   │                    #   MccPicker (chọn MCC có tìm kiếm), EditCardTransactionDialog,
│   │                    #   CashbackSummary / CashbackRulesEditor / CashbackRuleForm, BankLogo
│   │                    #   targets/: mục tiêu cà thẻ — SpendTargetsSection ("Từng thẻ"), SpendTargetsEditorDialog + SpendTargetForm,
│   │                    #   TargetChecklist (?view=targets, ô tìm TargetChecklistSearch) + CardTargetGroup / CashbackReceiptRow / TargetProgressRow (docs/card-spend-targets.md)
│   ├── dashboard/       # StatCard, NetCashFlowCard, CategoryChart, DashboardDatePicker, BudgetProgressSection (bố cục bento)
│   ├── chatbot/         # TẮT 2026-11-29: AppShell không mount ChatButton/ChatPanel; code còn lại, chưa xoá (ChatPanel, ChatMessage, ChatInput,
│   │                    #   ChatSettings, ChatButton, chat-context, useChatApi, regenerate-registry, ConversationStarters)
│   ├── settings/        # ApiKeysSection, CreateApiKeyDialog (key hiện 1 lần, chặn Esc/X), OwnerNamesSection,
│   │                    #   DeleteAccountSection, SuspendedBanner (AppShell — user bị khoá thấy app TRỐNG vì RLS),
│   │                    #   AiClassifySection (opt-in AI phân loại + con "Cho phép AI tự ghi"; mặc định tắt)
│   ├── credits/         # CreditBalanceBadge (header; cảnh báo < 10 credit hoặc có tin treo), CreditSection + CreditLedgerList (/settings; list dùng chung drawer admin)
│   ├── admin/           # AdminUsersList, AdminUserDialog (chỉ metadata + sổ cái credit), AdminCreditDialog (điều chỉnh ±credit), AdminActionDialog (lý do 5..500), AdminOrdersList + AdminOrderDialog (tab "Đơn thanh toán": lọc, mark_paid/mark_failed), AdminAuditList,
│   │                    #   SuspensionBadge (Hoạt động / Bị khoá / Lệch trạng thái)
│   ├── legal/           # PrivacyPage, TermsPage (default export, lazy), LegalLayout (+ LegalValue: marker "[chưa điền]" khi env trống)
│   ├── landing/         # LandingPage + Header/Hero/Features/HowItWorks/Security (trang chủ công khai, số liệu minh hoạ tĩnh)
│   └── auth/            # AuthProvider (xoá cache khi đổi user / mất phiên), LoginPage (báo riêng user_banned), SignupPage,
│                        #   ProtectedRoute, MfaGate + mfa.ts (TOTP; `supabase.auth.mfa` chỉ ở đây),
│                        #   CaptchaWidget + use-captcha-token (Turnstile cho Login/Signup/Quên mật khẩu; tắt khi thiếu VITE_TURNSTILE_SITE_KEY),
│                        #   ForgotPasswordPage + ResetPasswordPage (password-recovery.ts, password-policy.ts MIN_PASSWORD=8),
│                        #   AuthCard (khung trang auth), PasswordInput (nút hiện/ẩn)
│   ├── onboarding/      # SetupChecklist (3 bước: TK/thẻ → API key → tin đầu tiên; suy ra từ dữ liệu, ẩn theo user ở localStorage)
├── components/
│   ├── layout/          # AppShell, AppHeader, MobileTabBar (< md), PageHeader, nav-items.ts,
│   │                    #   BrandMark (+ APP_NAME — tên sản phẩm một chỗ), ThemeToggleButton
│   ├── empty-state/     # EmptyState (icon + tiêu đề + mô tả + hành động)
│   ├── filters/         # FilterBar (< sm: ô tìm + sheet "Bộ lọc (n)"), SearchInput, DateRangePicker, CategoryFilter, ExportButton
│   ├── entity-actions/  # EntityActionsMenu (menu ⋯ Sửa/Xoá cạnh thẻ/TK đang chọn; mở dialog sau khi trả focus về nút ⋯)
│   ├── budget/          # BudgetProgressBar, BudgetSettings
│   ├── form/            # FormField (nhãn+gợi ý+lỗi), form-aria (describedBy)
│   └── ui/              # shadcn components + CategoryBadge, TransactionKindBadge, MeterBar (thanh tiến độ), dropdown-menu,
│                        #   dialog-surface-classes (Dialog/AlertDialog: < sm bottom sheet, cuộn trong viewport, footer dính),
│                        #   use-return-focus (đóng dialog điều khiển bằng state -> focus về phần tử đã mở nó),
│                        #   AiResolvedBadge (badge "AI ghi" + nút Hoàn tác trong cửa sổ 7 ngày)
├── hooks/               # useAccounts, useTransactions, useCreditCards, useCreditCardTransactions, useMultiCardTransactions,
│                        #   useUndoAiTransaction (Hoàn tác AI: tải lại giao dịch, hộp tin, dashboard, credit),
│                        #   useCreditCardMutations, useUpdateTransactionMcc, useUpdateCardTransaction, useCashbackRules,
│                        #   useCycleCashback, useNow, useListboxKeyboard,
│                        #   useCredits (useCreditBalance / useCreditLedger / useHeldCount),
│                        #   useDashboardStats, useBudgetAlerts, useDebounced, useCountUp, useAuth
├── config/              # legal-config (đọc VITE_LEGAL_*), legal-env-guard (thuần; vite.config.ts dùng), supported-banks,
│                        #   ai-config (VITE_AI_UNDO_WINDOW_DAYS; isWithinAiUndoWindow — chỉ ẩn/hiện nút, server là nguồn sự thật)
├── lib/supabase.ts      # Supabase client singleton
├── lib/query-client.ts  # QueryClient dùng chung (AppHeader `.clear()` khi đăng xuất) — tách khỏi App.tsx vì file đó chỉ export component
├── services/            # supabase-js: accounts, account-mutations, creditCards, credit-card-mutations, cashbackRules,
│                        #   dashboard, exports, unparsed-messages, credits (số dư / sổ cái / số tin treo — chỉ ĐỌC); mappers (snake_case→camelCase + Zod),
│                        #   api-errors (toApiError; getErrorMessage cho catch ở component), query-cursor (keyset cursor, sanitizeSearch), transactionQuery (filter;
│                        #   embed `ai:unparsed_messages!transaction_id` cho dấu "AI ghi"),
│                        #   ai-undo (undoAiTransaction → resolve-unparsed `undo_ai`); unparsed-messages có mapAiDraft
├── stores/              # filterStore, dashboardStore, budgetStore, categoryOverrideStore, chatStore (không còn được mount — chat tắt), themeStore
├── types/               # api.ts, account.ts, creditCard.ts, credit-card-form.ts, cashback.ts, cashback-form.ts,
│                        #   form-fields.ts (moneyAmountField), budget.ts, categories.ts, unparsed.ts (AiDraftSchema, ResolveKind, TX_RESOLVE_KINDS)
├── utils/               # dates, currency, categories, csv, billingCycle, mcc (+ mcc-codes sinh tự động, mcc-keywords,
│                        #   mcc-search), cashback, cashflow, category-colors,
│                        #   cycle-progress, group-by-day, budget-level (ngưỡng 80/100%),
│                        #   dashboard-periods (preset kỳ theo lịch VN, isWholeCalendarMonth), date-range-selection,
│                        #   ai-draft (isDraftConfirmable, draftToResolve, draftToForm: nháp AI → payload/form resolve),
│                        #   card-search (matchesCardQuery: tìm thẻ không dấu — ô chọn thẻ + tab Mục tiêu)
├── test/                # fixtures/, integration-setup.ts
└── lib/utils.ts         # cn() = clsx + twMerge
```

---

## State Management (`src/stores/`)

| Store | Persisted | Description |
|---|---|---|
| `filterStore` | No | accountId, cardId, cardIds (mục "Nhiều thẻ"), dateFrom, dateTo, searchQuery, txType, category. `resetFilters` reset `cardIds` như `cardId` |
| `dashboardStore` | No | `period` (mặc định `this_month`; preset tính lại lúc đọc theo lịch VN) + khoảng tuỳ chọn. Đọc khoảng ngày qua `useDashboardDateRange()` |
| `budgetStore` | localStorage | Budget amounts per Category |
| `categoryOverrideStore` | localStorage | User overrides for transaction categories |
| `chatStore` | localStorage | Chat messages, isOpen, apiConfig (không còn được mount — trợ lý chat tắt 2026-11-29) |
| `themeStore` | localStorage | 'light' \| 'dark' |

**Important:** Multi-field selectors must use `useShallow` to prevent infinite re-renders (Zustand v5).

---

## Custom Hooks (`src/hooks/`)

| Hook | Returns |
|---|---|
| `useAccounts()` | `{ data: BankAccount[], ... }` |
| `useTransactions()` | Infinite query, reads from filterStore |
| `useCreditCards()` | `{ data: CreditCard[], ... }` |
| `useCreditCardTransactions()` | Infinite query, reads from filterStore |
| `useMultiCardTransactions()` | Infinite query cho "Nhiều thẻ", đọc `filterStore.cardIds`. QueryKey **phải** bắt đầu bằng `['creditCardTransactions']` để optimistic patch MCC và invalidate khi sửa/xoá thẻ vẫn áp dụng |
| `useCountUp(target, durationMs = 600)` | Số chạy tăng dần tới `target`; `prefers-reduced-motion` → trả `target` ngay |
| `useCreateCreditCard()` / `useUpdateCreditCard(card)` / `useDeleteCreditCard()` | Mutations; invalidate thẻ, giao dịch thẻ, dashboard, rule, chi tiêu chu kỳ |
| `useCardTransactionCount(cardId)` | Đếm giao dịch của thẻ (luôn lấy mới) cho dialog xoá |
| `useUpdateTransactionMcc()` | Gán/bỏ MCC, optimistic ở mọi trang cache, hoàn tác đúng giao dịch khi lỗi |
| `useUpdateCardTransaction()` | Sửa giao dịch thẻ (patch chỉ gồm trường đã đổi); invalidate giao dịch thẻ, chi tiêu chu kỳ, dashboard |
| `useListboxKeyboard(count, onSelect, spaceSelects?)` | Con trỏ + phím mũi tên/Home/End/Enter cho ô tìm điều khiển listbox (CardSearchListbox, MccPicker) |
| `useCashbackRules(cardId)` / `useSaveCashbackRule` / `useDeleteCashbackRule` | Rule hoàn tiền của thẻ (kèm bậc thang) |
| `useSetCardCashbackCap(cardId)` | Đặt/bỏ trần hoàn tiền cả thẻ; invalidate `['creditCards']` |
| `useCycleCashback(cardId, cycle, cardCap)` | `{ result, rules, isLoading, isError, refetch }` — rule + chi tiêu chu kỳ + trần thẻ → `computeCashback` |
| `useNow(intervalMs = 60000)` | Thời điểm hiện tại (ISO) tự cập nhật — để chu kỳ sao kê sang kỳ mới khi tab mở qua mốc cắt |
| `useDashboardStats()` | Thống kê kỳ đang xem; chỉ tải tháng trước + trả delta khi kỳ là đúng một tháng dương lịch (`compareAvailable`) |
| `useSetupProgress()` | `{ progress: { hasSource, hasKey, hasData } \| null }` cho checklist bắt đầu (null khi đang tải/lỗi) |
| `useBudgetAlerts(breakdown, budgets)` | `{ alerts, warningCount, overbudgetCount }` — fires Sonner toasts |
| `useDebounced(value, delayMs)` | Debounced value |
| `useUnparsedMessages(includePromo)` / `useUnparsedCount()` / `useResolveUnparsed()` | Hộp tin chưa phân loại (200 tin mới nhất, không phân trang) |
| `useSpendTargets()` / `useSaveSpendTarget(cardId)` / `useDeleteSpendTarget()` / `useTargetChecks` / `useSetTargetCheck` / `useCashbackReceipts` / `useSetCashbackReceipt` | Mục tiêu cà thẻ + trạng thái kỳ + xác nhận hoàn tiền |
| `useTargetChecklist()` | `{ checklist, cardCount, isLoading, isError, refetch }` — tiến độ kỳ hiện tại mọi thẻ có mục tiêu. GD kỳ dưới key `['cardCycleExpenses', 'targets', from, to]` (KHÔNG `creditCardTransactions`), `now` không nằm trong key |
| `useUndoAiTransaction()` | Mutation Hoàn tác giao dịch AI (`undo_ai`); thành công → invalidate giao dịch, hộp tin, dashboard, credit; lỗi → toast + tải lại |
| `useCreateAccount()` / `useUpdateAccount(a)` / `useDeleteAccount()` / `useAccountTransactionCount(id)` | CRUD tài khoản ngân hàng |
| `useApiKeys()` / `useCreateApiKey()` / `useRevokeApiKey()` | API key cho Shortcut; `mutateAsync` của tạo trả key đầy đủ (không toast key) |
| `useUserSettings()` / `useUpdateOwnerNames()` / `useDeleteMyAccount()` | Cài đặt user (gồm `suspendedAt`); xoá tài khoản qua edge function `delete-account` rồi `queryClient.clear()` |
| `useIsAdmin()` / `useAdminUsers()` / `useAdminUser(id)` / `useAdminAudit()` / `useAdminMutation()` / `useAdminOrders(filters)` / `useResolveOrder()` | Trang quản trị. **Không refetch khi focus**: mỗi `get_user` ghi audit `view_user`. Sau thao tác chỉ tải lại danh sách + nhật ký và chép dòng mới vào cache chi tiết — KHÔNG gọi lại `get_user` |

---

## Types (`src/types/`)

```typescript
// account.ts
BankAccount { id, bankName, accountName, accountNumber, accountType, currency, balance, lastUpdated }
Transaction { id, accountId, amount, description, merchantName?, category?, type, status, transactionDate, postedDate? }
// amount: positive = income, negative = expense

// creditCard.ts
CreditCard { id, bankName, cardName, cardNumber, cardType, currency, creditLimit, currentBalance, statementDate, paymentDueDate, lastUpdated }
CreditCardTransaction { id, cardId, amount, description, merchantName, category?, mcc?, type, status, transactionDate, billingCycleStart?, billingCycleEnd? }

// cashback.ts
CashbackRule { id, cardId, mcc: string | null, ratePercent, minCycleSpend, capPerCycle: number | null, tiers: { minSpend, ratePercent }[] }
CashbackResult { total, uncappedTotal, cardCap, cardCapped, byRule: RuleCashback[], unmatchedSpend }
// CreditCard cũng có cashbackMonthlyCap: number | null

// categories.ts
type Category = 'Ăn uống' | 'Mua sắm' | 'Di chuyển' | 'Giải trí' | 'Hóa đơn' | 'Khác'

// api.ts
PaginatedResponse<T> { data: T[], nextCursor: string | null, total: number }
ApiError { code: string, message: string, details?: unknown }
```
