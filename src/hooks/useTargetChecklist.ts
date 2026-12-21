import { useMemo } from 'react'
import { useQuery } from '@tanstack/react-query'
import { format } from 'date-fns'
import type { CreditCard } from '@/types/creditCard'
import { getCardsPeriodActivity } from '@/services/card-period-activity'
import { listCardIdsWithCashbackRules } from '@/services/cashbackRules'
import { toVietnamDate } from '@/utils/dates'
import { previousTargetPeriod, targetPeriod } from '@/utils/spend-target-period'
import { buildCardChecklist } from '@/utils/spend-target-progress'
import { useCreditCards } from './useCreditCards'
import { useSpendTargets } from './useSpendTargets'
import { useTargetChecks, useCashbackReceipts } from './useTargetPeriodState'
import { useNow } from './useNow'
import { CARDS_WITH_RULES_KEY } from './useCashbackRules'
import { QK } from './query-keys'

const RECEIPT_LOOKBACK_MS = 62 * 86_400_000

/**
 * Tham số query suy từ kỳ của các thẻ có mục tiêu. Chỉ là chuỗi khoá kỳ / mốc ISO nên giữ nguyên giữa các
 * lần `now` nhích từng phút — queryKey chỉ đổi khi có thẻ sang kỳ mới (KHÔNG đưa `now` vào queryKey).
 */
function deriveRange(cards: readonly CreditCard[], nowISO: string) {
  if (cards.length === 0) return null
  const current = cards.map((c) => targetPeriod(c, nowISO))
  const previous = cards.map((c) => previousTargetPeriod(c, nowISO))
  const fromISO = current.reduce((m, p) => (p.startISO < m ? p.startISO : m), current[0].startISO)
  const toISO = current.reduce((m, p) => (p.endISO > m ? p.endISO : m), current[0].endISO)
  // Receipt của kỳ trước nữa cũng có thể đã dùng GD hoàn tiền đang nằm trong cửa sổ gợi ý.
  const earliestPrev = previous.reduce((m, p) => (p.startISO < m ? p.startISO : m), previous[0].startISO)
  const receiptsSince = format(toVietnamDate(new Date(Date.parse(earliestPrev) - RECEIPT_LOOKBACK_MS).toISOString()), 'yyyy-MM-dd')
  const keys = [...new Set(current.map((p) => p.key))].sort()
  return { fromISO, toISO, receiptsSince, keys }
}

/**
 * Checklist mục tiêu cà thẻ kỳ hiện tại của mọi thẻ có mục tiêu (tính khi đọc).
 * GD kỳ dùng key `cardCycleExpenses` (KHÔNG `creditCardTransactions`: useUpdateTransactionMcc patch mọi cache đó
 * theo dạng infinite `pages`); sửa MCC / sửa GD / hộp tin / hoàn tác AI đã invalidate `cardCycleExpenses`.
 */
export function useTargetChecklist() {
  const nowISO = useNow()
  const cards = useCreditCards()
  const targets = useSpendTargets()

  const cardsWithTargets = useMemo(() => {
    const ids = new Set((targets.data ?? []).map((t) => t.cardId))
    return (cards.data?.data ?? []).filter((c) => ids.has(c.id))
  }, [cards.data, targets.data])

  const range = deriveRange(cardsWithTargets, nowISO)
  const rangeKey = range ? [range.fromISO, range.toISO] : []
  const checks = useTargetChecks(range?.keys ?? [], range !== null)
  const receipts = useCashbackReceipts(range?.receiptsSince ?? null)
  const activity = useQuery({
    queryKey: [...QK.cardCycleExpenses, 'targets', ...rangeKey],
    queryFn: () => getCardsPeriodActivity(rangeKey[0], rangeKey[1]),
    enabled: range !== null,
  })
  const ruleCards = useQuery({
    queryKey: CARDS_WITH_RULES_KEY,
    queryFn: listCardIdsWithCashbackRules,
    select: (ids) => new Set(ids),
    enabled: range !== null,
  })

  const checklist = useMemo(() => {
    if (!targets.data || !cards.data) return null
    if (cardsWithTargets.length === 0) return []
    if (!checks.data || !receipts.data || !activity.data || !ruleCards.data) return null
    return buildCardChecklist({
      cards: cardsWithTargets, targets: targets.data, checks: checks.data,
      receipts: receipts.data, txs: activity.data, cardIdsWithRules: ruleCards.data, nowISO,
    })
  }, [cards.data, targets.data, cardsWithTargets, checks.data, receipts.data, activity.data, ruleCards.data, nowISO])

  const queries = [cards, targets, checks, receipts, activity, ruleCards]
  return {
    /** null khi đang tải (hoặc lỗi); [] khi chưa thẻ nào có mục tiêu. */
    checklist,
    cardCount: cards.data?.data.length ?? 0,
    isLoading: checklist === null && !queries.some((q) => q.isError),
    isError: queries.some((q) => q.isError),
    refetch: () => Promise.all(queries.filter((q) => q.isError).map((q) => q.refetch())),
  }
}
