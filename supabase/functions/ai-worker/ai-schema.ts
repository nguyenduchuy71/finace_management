// Schema + prompt DÙNG CHUNG (bản đã đo ở PoC: Qwen3-4B-Instruct-2507, ctx 4096). `claim` trả kèm để
// worker không giữ bản riêng — đổi prompt = deploy edge, và PHẢI chạy lại eval PoC trước khi deploy.
// Model trả `direction` + `amount` DƯƠNG; dấu do code ghép (model nhỏ hay sai dấu khi tin không có "-").
// Chỉ dùng tính năng JSON Schema mà grammar của llama.cpp hỗ trợ (không oneOf, pattern đơn giản).

export const AI_VERDICT_SCHEMA = {
  type: 'object',
  properties: {
    kind: { type: 'string', enum: ['transaction', 'card_reminder', 'promo', 'unknown'] },
    direction: { type: ['string', 'null'], enum: ['in', 'out', null] },
    amount: { type: ['integer', 'null'], minimum: 1 },
    date: { type: ['string', 'null'], pattern: '^\\d{4}-\\d{2}-\\d{2}$' },
    last4: { type: ['string', 'null'], maxLength: 4 },
    merchant: { type: ['string', 'null'], maxLength: 80 },
  },
  required: ['kind', 'direction', 'amount', 'date', 'last4', 'merchant'],
  additionalProperties: false,
} as const

export const SYSTEM_PROMPT = `You classify Vietnamese bank notifications (SMS/app push). Output JSON only.
kind:
- "transaction": money ALREADY moved on an account/card: spending, transfer in/out, refund, cashback credited to a card, card repayment. Usually shows an account/card number and an amount.
- "card_reminder": credit card statement or payment reminder only: "Sao kê", "sao ke", "Tong du no", "Dư nợ cuối kỳ", "toi thieu"/"tối thiểu", due date. Never "transaction".
- "promo": marketing: offers, vouchers, points campaigns, installment invitations ("trả góp", "đăng ký"), interest-rate ads, app updates. Amounts or percentages in an offer do not make it a transaction. Also bank service notices: maintenance/system upgrade, fraud warnings, Apple Pay/wallet setup, verification requests without an amount, surveys, holiday schedules, card activation, password changes, declined or failed transactions where no money moved ("không thành công", "từ chối"), and utility bill reminders (electricity, water, phone).
- "unknown": anything else.
Fields (all null unless kind is "transaction"):
- direction: "out" = money leaves the user: card spending ("giao dịch", "chi tiêu", "SU DUNG", "thuc hien GD", "thanh toán ... cho"/"tại" a shop), "-", "giảm", transfer out. "in" = money arrives: "+", "tăng", "nhận", "ghi có", refund/"hoàn", payment INTO a card.
- amount: positive integer VND without separators ("1.500.000" = "1,500,000" = 1500000). Never use [SO_DU] or limits.
- date: YYYY-MM-DD; null if the year is missing.
- last4: last 4 characters of the account/card number ("****0265" -> "0265"); null if none.
- merchant: shop or counterparty if stated, else null.
Masked tokens: [SO_DU] balance, ****1234 account/card, [TEN] person name, [SDT] phone, [OTP] code.`

const NULLS = { direction: null, amount: null, date: null, last4: null, merchant: null }

// Mẫu TỰ ĐẶT (tổng hợp, đã che) — không bao giờ dùng mẫu của bộ eval để tránh rò nhãn.
export const FEW_SHOT: ReadonlyArray<{ text: string; verdict: Record<string, unknown> }> = [
  {
    text: 'Thẻ ****1111 giao dịch 125,500 VND tại CUA HANG Z ngày 03/02/2026 08:15. Hạn mức khả dụng: [SO_DU]',
    verdict: { kind: 'transaction', direction: 'out', amount: 125500, date: '2026-02-03', last4: '1111', merchant: 'CUA HANG Z' },
  },
  {
    text: 'TK ****9999 +2.300.000 VND\nSD: [SO_DU]\nND: [TEN] chuyen khoan',
    verdict: { kind: 'transaction', direction: 'in', amount: 2300000, date: null, last4: '9999', merchant: null },
  },
  {
    text: 'The ****4444: sao ke ky 15/01. Tong du no 3,200,000 VND, thanh toan toi thieu 160,000 VND truoc 30/01/26.',
    verdict: { kind: 'card_reminder', ...NULLS },
  },
  {
    text: 'Nhận ngay voucher 30% khi mở thẻ mới, tích +5,000 điểm cho đơn từ 200.000đ. Xem ngay!',
    verdict: { kind: 'promo', ...NULLS },
  },
  {
    text: 'THÔNG BÁO BẢO TRÌ HỆ THỐNG Từ 23:00 ngày 05/02 đến 02:00 ngày 06/02, dịch vụ chuyển tiền tạm gián đoạn.',
    verdict: { kind: 'promo', ...NULLS },
  },
]

export type ChatMessage = { role: 'system' | 'user' | 'assistant'; content: string }

/** Phần cố định đặt ĐẦU để cache_prompt của llama.cpp tái dùng KV giữa các tin. */
export function promptPrefix(): ChatMessage[] {
  const msgs: ChatMessage[] = [{ role: 'system', content: SYSTEM_PROMPT }]
  for (const s of FEW_SHOT) {
    msgs.push({ role: 'user', content: s.text }, { role: 'assistant', content: JSON.stringify(s.verdict) })
  }
  return msgs
}

export function buildMessages(maskedText: string): ChatMessage[] {
  return [...promptPrefix(), { role: 'user', content: maskedText }]
}
