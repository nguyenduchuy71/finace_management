import { supabase } from '@/lib/supabase'
import {
  CashbackReceiptSchema, TargetCheckSchema,
  type CashbackReceipt, type TargetCheck, type TargetCheckStatus,
} from '@/types/spend-target'
import { toApiError } from './api-errors'

/**
 * Trạng thái theo kỳ của mục tiêu (card_target_checks) và xác nhận đã nhận hoàn tiền (card_cashback_receipts).
 * Khoá kỳ là ngày VN đầu kỳ (`yyyy-MM-dd`, xem utils/spend-target-period.ts). Không gửi `user_id` (default auth.uid()).
 */

interface TargetCheckRow { target_id: string; period_start: string; status: string }
interface CashbackReceiptRow { card_id: string; period_start: string; transaction_id: string | null }

const RECEIPT_ERRORS: Record<string, string> = {
  // unique (transaction_id): một khoản hoàn tiền chỉ xác nhận cho một kỳ
  '23505': 'Khoản hoàn tiền này đã được xác nhận cho kỳ khác.',
  // RLS: giao dịch không phải hoàn tiền của đúng thẻ này
  '42501': 'Không xác nhận được khoản hoàn tiền này cho thẻ.',
}

export async function listTargetChecks(periodStarts: readonly string[]): Promise<TargetCheck[]> {
  if (periodStarts.length === 0) return []
  const { data, error } = await supabase
    .from('card_target_checks')
    .select('target_id, period_start, status')
    .in('period_start', [...periodStarts])
  if (error) throw toApiError(error)
  return ((data ?? []) as TargetCheckRow[]).map((r) =>
    TargetCheckSchema.parse({ targetId: r.target_id, periodStart: r.period_start, status: r.status }))
}

/** Đặt trạng thái kỳ; `null` = bỏ override (về tự động / chưa xong). */
export async function setTargetCheck(targetId: string, periodStart: string, status: TargetCheckStatus | null): Promise<void> {
  const { error } = status === null
    ? await supabase.from('card_target_checks').delete().eq('target_id', targetId).eq('period_start', periodStart)
    : await supabase.from('card_target_checks').upsert(
      { target_id: targetId, period_start: periodStart, status, updated_at: new Date().toISOString() },
      { onConflict: 'target_id,period_start' },
    )
  if (error) throw toApiError(error)
}

/** Xác nhận hoàn tiền từ kỳ `sincePeriodStart` trở đi (đủ để biết GD nào đã gắn kỳ khác). */
export async function listCashbackReceipts(sincePeriodStart: string): Promise<CashbackReceipt[]> {
  const { data, error } = await supabase
    .from('card_cashback_receipts')
    .select('card_id, period_start, transaction_id')
    .gte('period_start', sincePeriodStart)
  if (error) throw toApiError(error)
  return ((data ?? []) as CashbackReceiptRow[]).map((r) =>
    CashbackReceiptSchema.parse({ cardId: r.card_id, periodStart: r.period_start, transactionId: r.transaction_id }))
}

/** Đánh dấu đã nhận hoàn tiền của kỳ; `transactionId = null` = tick tay (không gắn GD). */
export async function setCashbackReceipt(cardId: string, periodStart: string, transactionId: string | null): Promise<void> {
  const { error } = await supabase.from('card_cashback_receipts').upsert(
    { card_id: cardId, period_start: periodStart, transaction_id: transactionId, confirmed_at: new Date().toISOString() },
    { onConflict: 'card_id,period_start' },
  )
  if (error) throw toApiError(error, RECEIPT_ERRORS)
}

export async function clearCashbackReceipt(cardId: string, periodStart: string): Promise<void> {
  const { error } = await supabase
    .from('card_cashback_receipts')
    .delete()
    .eq('card_id', cardId)
    .eq('period_start', periodStart)
  if (error) throw toApiError(error)
}
