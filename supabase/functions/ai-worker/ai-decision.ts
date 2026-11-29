// Quyết định THUẦN từ verdict + hàng rào. Phase 3 (edge) chỉ áp dụng kết quả.
// Luật recall: regex nói `transaction` thì AI KHÔNG được hạ xuống promo (promo bị purge sau 7 ngày).

import { withKind, normalizeOwnerNames } from '../parse-transaction/internal-transfer.ts'
import type { ParsedTransaction } from '../parse-transaction/types.ts'
import { amountInText, dateWithin, notPromo } from './ai-guards.ts'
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
const vnDay = (iso: string) => new Date(Date.parse(iso) + VN_OFFSET_MS).toISOString().slice(0, 10)

/** Ngày của verdict; trùng ngày nhận tin (giờ VN) hoặc không có ngày thì dùng đúng giờ nhận tin. */
function transactionDate(date: string | null, receivedAt: string): string {
  if (!date || vnDay(receivedAt) === date) return receivedAt
  return `${date}T12:00:00+07:00`
}

export function decide(i: DecideInput): Decision {
  const { verdict: v } = i
  if (v.kind === 'unknown') return { action: AiDecisionAction.Mark }

  if (v.kind !== 'transaction') {
    const keep = i.regexSuggested === 'transaction' && v.kind === 'promo'
    const suggestedKind: SuggestedKind = keep ? 'transaction' : v.kind
    return { action: AiDecisionAction.Suggest, suggestedKind, aiSuggested: suggestedKind !== i.regexSuggested }
  }

  const amount = signedAmount(v)
  if (amount === null || v.direction === null) {
    // Thiếu số tiền/chiều: không dựng được giao dịch — chỉ gợi ý loại.
    return { action: AiDecisionAction.Suggest, suggestedKind: 'transaction', aiSuggested: i.regexSuggested !== 'transaction' }
  }

  const transaction_date = transactionDate(v.date, i.receivedAt)
  const failed: AiGuard[] = []
  if (!amountInText(i.raw, Math.abs(amount), v.direction)) failed.push(AiGuard.Amount)
  if (!dateWithin(transaction_date, i.receivedAt, i.cfg.dateWindowDays)) failed.push(AiGuard.Date)
  if (!i.refs) failed.push(AiGuard.Refs)
  if (!notPromo(i.raw)) failed.push(AiGuard.Promo)
  if (!i.userAutowrite) failed.push(AiGuard.UserAutowriteOff)
  if (!i.cfg.autowriteEnabled) failed.push(AiGuard.AutowriteDisabled)

  // Raw làm `description` chỉ để nhận diện chuyển nội bộ (không ghi ra ngoài).
  const probe = {
    description: i.raw, amount, kind: undefined,
  } as unknown as ParsedTransaction
  const kind = withKind(probe, normalizeOwnerNames(i.ownerNames)).kind === 'internal_transfer'
    ? 'internal_transfer' as const
    : 'normal' as const

  const tx: AiTx = { amount, transaction_date, ...i.refs }
  if (v.merchant) {
    tx.merchant_name = v.merchant
    tx.description = v.merchant
  }

  if (failed.length === 0) return { action: AiDecisionAction.Autowrite, kind, tx }

  const would_autowrite = failed.length === 1 && failed[0] === AiGuard.AutowriteDisabled
  return { action: AiDecisionAction.Draft, draft: { ...tx, kind, failed_guards: failed, would_autowrite } }
}
