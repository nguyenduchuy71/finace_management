import type { CreditCardTransaction } from '@/types/creditCard'
import { mapCreditCardTransaction } from './mappers'
import { fetchAllTransactions } from './transaction-fetch'

/**
 * Mọi GD thẻ (mọi thẻ của user, cả chi lẫn hoàn tiền) trong `[fromISO, beforeISO)` — nguồn tính tiến độ
 * mục tiêu và gợi ý hoàn tiền. Tự lật trang; vượt trần thì báo lỗi thay vì cắt cụt (quyết định #11).
 */
export async function getCardsPeriodActivity(fromISO: string, beforeISO: string): Promise<CreditCardTransaction[]> {
  const res = await fetchAllTransactions(
    (q) => q.not('card_id', 'is', null),
    mapCreditCardTransaction,
    { dateFrom: fromISO, dateBefore: beforeISO },
  )
  return res.data
}
