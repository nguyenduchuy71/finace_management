// Hàng rào đối chiếu verdict của model với văn bản GỐC (chưa che tên/TK, nhưng số dư bị che để
// số dư không bị đọc nhầm là số tiền giao dịch).

import { classifyUnparsed } from '../parse-transaction/classify-unparsed.ts'
import { maskBalance } from './ai-mask.ts'
import { AiDirection } from './ai-types.ts'

const DAY_MS = 86_400_000
// Số nhóm nghìn cùng MỘT dấu tách (. , hoặc space) hoặc số thuần. "1.5" -> 1 và 5, không bao giờ 15.
// Loại số dính ngày/giờ (`/` `:`), đuôi TK/thẻ (chữ, `*`) và phần thập phân.
const NUMBER_TOKEN = /(?<![\p{L}\d.,/:*•])(?:\d{1,3}([., ])\d{3}(?:\1\d{3})*|\d+)(?![\d/:]|[.,]\d)/gu

function tokenValue(tok: string): number {
  return Number(tok.replace(/[., ]/g, ''))
}

/** Dấu +/- đứng ngay trước số (cho phép 1 khoảng trắng), chỉ tính khi đứng đầu từ. */
function signBefore(text: string, idx: number): '+' | '-' | null {
  let i = idx - 1
  if (text[i] === ' ') i--
  const c = text[i]
  if (c !== '+' && c !== '-') return null
  const prev = text[i - 1]
  return prev === undefined || /[\s:(]/.test(prev) ? c : null
}

/**
 * Số tiền có trong tin. Có ít nhất một lần xuất hiện CÓ dấu thì chỉ xét các lần đó (dấu phải khớp
 * `direction`; bản không dấu thứ hai không cứu được chiều sai); không thì chấp nhận bản không dấu.
 */
export function amountInText(raw: string, amount: number, direction: AiDirection): boolean {
  const text = maskBalance(raw)
  const signedOk: boolean[] = []
  let unsignedSeen = false
  for (const m of text.matchAll(NUMBER_TOKEN)) {
    if (tokenValue(m[0]) !== amount) continue
    const sign = signBefore(text, m.index)
    if (sign === null) unsignedSeen = true
    else signedOk.push((sign === '+') === (direction === AiDirection.In))
  }
  return signedOk.length > 0 ? signedOk.some(Boolean) : unsignedSeen
}

/** |txDate − receivedAt| ≤ days. Ngày không giờ (YYYY-MM-DD) tính 12:00 giờ VN. */
export function dateWithin(txDate: string, receivedAt: string, days: number): boolean {
  const t = Date.parse(/^\d{4}-\d{2}-\d{2}$/.test(txDate) ? `${txDate}T12:00:00+07:00` : txDate)
  const r = Date.parse(receivedAt)
  if (Number.isNaN(t) || Number.isNaN(r)) return false
  return Math.abs(t - r) <= days * DAY_MS
}

/** false khi parser regex nhìn tin này là quảng cáo / nhắc sao kê (AI nói "giao dịch" thì không ghi). */
export function notPromo(raw: string): boolean {
  const k = classifyUnparsed(raw.normalize('NFC'))
  return k !== 'promo' && k !== 'card_reminder'
}

/**
 * 4 ký tự cuối TK/thẻ của verdict phải có trong tin (số: không dính chữ số khác; dạng x265: so không phân biệt hoa thường).
 * null = tin không có số TK (MoMo) -> không kiểm. Chặn model bịa last4 làm ghi nhầm sang TK/thẻ khác của user.
 */
export function last4InText(raw: string, last4: string | null): boolean {
  if (last4 === null) return true
  if (/^\d{4}$/.test(last4)) return new RegExp(`(?<!\\d)${last4}(?!\\d)`).test(raw)
  return raw.toLowerCase().includes(last4.toLowerCase())
}
