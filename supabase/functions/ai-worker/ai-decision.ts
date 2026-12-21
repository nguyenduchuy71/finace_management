// Quyết định THUẦN từ verdict + hàng rào. Phase 3 (edge) chỉ áp dụng kết quả.
// Luật recall: regex nói `transaction` thì AI KHÔNG được hạ xuống promo (promo bị purge sau 7 ngày).
// Regex nói `promo` thì AI không đổi sang `card_reminder` (card_reminder chỉ cho thẻ tín dụng).

import { detectInternalTransfer, normalizeOwnerNames, normalizeVN } from '../parse-transaction/internal-transfer.ts'
import { amountInText, dateWithin, last4InText, notPromo } from './ai-guards.ts'
import { signedAmount } from './ai-verdict.ts'
import {
  AiDecisionAction, AiGuard, type AiTx, type AiVerdict, type Decision, type Refs, type SuggestedKind,
} from './ai-types.ts'

export interface DecideInput {
  verdict: AiVerdict
  raw: string // văn bản GỐC (chưa che)
  receivedAt: string // ISO
  regexSuggested: SuggestedKind | null
  refs: Refs | null
  ownerNames: readonly string[]
  userAutowrite: boolean
  cfg: { dateWindowDays: number; autowriteEnabled: boolean }
}

const VN_OFFSET_MS = 7 * 3_600_000
// Số tiền có đơn vị: tin có tiền thì AI không được tự ẩn thành promo (promo bị purge sau 7 ngày).
const MONEY = /\d{1,3}(?:[.,]\d{3})+\s*(?:VND|đ|₫)/i
const PLACEHOLDER = /\[(?:SO_DU|TEN|SDT|OTP)\]|\*{4}/

function vnDay(iso: string): string {
  const t = Date.parse(iso)
  return Number.isNaN(t) ? '' : new Date(t + VN_OFFSET_MS).toISOString().slice(0, 10)
}

/** Ngày của verdict phải xuất hiện (ngày+tháng) trong tin: dd/mm, dd-mm, dd.mm, ddmm(yy), yyyy-mm-dd. */
function dateInText(raw: string, iso: string): boolean {
  const [y, mo, d] = iso.split('-')
  const [dn, mn] = [Number(d), Number(mo)]
  const sep = new RegExp(`(?<!\\d)0?${dn}[/.-]0?${mn}(?!\\d)`)
  const compact = new RegExp(`(?<!\\d)${d}${mo}(?:\\d{4}|\\d{2})?(?!\\d)`)
  return sep.test(raw) || compact.test(raw) || raw.includes(iso) || raw.includes(`${y}${mo}${d}`)
}

/** Ngày của verdict (chỉ khi có trong tin); trùng ngày nhận tin (giờ VN) hoặc không có thì dùng giờ nhận tin. */
function transactionDate(date: string | null, raw: string, receivedAt: string): string {
  if (!date || !dateInText(raw, date) || vnDay(receivedAt) === date) return receivedAt
  return `${date}T12:00:00+07:00`
}

export function decide(i: DecideInput): Decision {
  const { verdict: v } = i
  if (v.kind === 'unknown') return { action: AiDecisionAction.Mark }

  if (v.kind !== 'transaction') {
    // Regex đã nói `transaction` thì AI không được hạ xuống loại nào khác (recall).
    // Regex đã nói `promo` (hoá đơn, thông báo dịch vụ) thì AI không đổi sang `card_reminder` (quyết định 2026-12-21).
    const keep = i.regexSuggested === 'transaction' || (i.regexSuggested === 'promo' && v.kind === 'card_reminder')
    // AI một mình gắn promo cho tin CÓ số tiền: để `unknown` (user thấy) thay vì ẩn + xoá một giao dịch có thể là thật.
    const unsafePromo = v.kind === 'promo' && i.regexSuggested !== 'promo' && MONEY.test(i.raw)
    const suggestedKind: SuggestedKind = keep && i.regexSuggested ? i.regexSuggested : unsafePromo ? 'unknown' : v.kind
    return { action: AiDecisionAction.Suggest, suggestedKind, aiSuggested: suggestedKind !== i.regexSuggested }
  }

  const amount = signedAmount(v)
  if (amount === null || v.direction === null) {
    // Thiếu số tiền/chiều: không dựng được giao dịch — chỉ gợi ý loại.
    return { action: AiDecisionAction.Suggest, suggestedKind: 'transaction', aiSuggested: i.regexSuggested !== 'transaction' }
  }

  const transaction_date = transactionDate(v.date, i.raw, i.receivedAt)
  const failed: AiGuard[] = []
  if (!amountInText(i.raw, Math.abs(amount), v.direction)) failed.push(AiGuard.Amount)
  if (!dateWithin(transaction_date, i.receivedAt, i.cfg.dateWindowDays)) failed.push(AiGuard.Date)
  if (!i.refs || !last4InText(i.raw, v.last4)) failed.push(AiGuard.Refs)
  if (!notPromo(i.raw)) failed.push(AiGuard.Promo)
  if (!i.userAutowrite) failed.push(AiGuard.UserAutowriteOff)
  if (!i.cfg.autowriteEnabled) failed.push(AiGuard.AutowriteDisabled)

  // Raw chỉ dùng để nhận diện chuyển nội bộ (không ghi ra ngoài).
  const kind = detectInternalTransfer(i.raw, amount, normalizeOwnerNames(i.ownerNames))
    ? 'internal_transfer' as const
    : 'normal' as const

  // Merchant của model chỉ nhận khi có THẬT trong tin và không phải placeholder; không thì bỏ (không trượt guard).
  const tx: AiTx = { amount, transaction_date, ...i.refs }
  if (v.merchant && !PLACEHOLDER.test(v.merchant) && normalizeVN(i.raw).includes(normalizeVN(v.merchant))) {
    tx.merchant_name = v.merchant
    tx.description = v.merchant
  }

  if (failed.length === 0) return { action: AiDecisionAction.Autowrite, kind, tx }

  const would_autowrite = failed.length === 1 && failed[0] === AiGuard.AutowriteDisabled
  return { action: AiDecisionAction.Draft, draft: { ...tx, kind, failed_guards: failed, would_autowrite } }
}
