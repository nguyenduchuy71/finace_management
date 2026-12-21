import { Button } from '@/components/ui/button'
import { useSetCashbackReceipt } from '@/hooks/useTargetPeriodState'
import { formatDisplayDate } from '@/utils/dates'
import { formatVND } from '@/utils/currency'
import type { CardCashbackState, CardChecklist } from '@/utils/spend-target-progress'

/**
 * Hoàn tiền của kỳ TRƯỚC: đã nhận (bỏ đánh dấu được) · có GD hoàn tiền gợi ý (xác nhận 1 chạm) · chưa nhận (tick tay).
 * Chỉ ghi khi user bấm; RLS chặn gắn GD không phải hoàn tiền của đúng thẻ.
 */
export function CashbackReceiptRow({ entry: { card }, cashback }: { entry: CardChecklist; cashback: CardCashbackState }) {
  const { previousPeriod, receipt, receiptTx, suggestion } = cashback
  const mutation = useSetCashbackReceipt()
  const base = { cardId: card.id, periodStart: previousPeriod.key }
  const busy = mutation.isPending

  let text: React.ReactNode
  let action: React.ReactNode
  if (receipt) {
    text = <>Hoàn tiền kỳ trước: <span className="font-medium text-foreground">Đã nhận</span>
      {receiptTx && <> <span className="money text-cashback">+{formatVND(receiptTx.amount)}</span></>}</>
    action = (
      <Button size="sm" variant="ghost" disabled={busy} onClick={() => mutation.mutate({ ...base, clear: true })}
        aria-label={`Bỏ đánh dấu đã nhận hoàn tiền — ${card.cardName}`}>Bỏ đánh dấu</Button>
    )
  } else if (suggestion) {
    text = <>Có khoản hoàn <span className="money font-medium text-cashback">+{formatVND(suggestion.amount)}</span>{' '}
      ngày {formatDisplayDate(suggestion.transactionDate).slice(0, 5)}</>
    action = (
      <Button size="sm" disabled={busy} onClick={() => mutation.mutate({ ...base, transactionId: suggestion.id })}
        aria-label={`Xác nhận đã nhận hoàn tiền kỳ trước — ${card.cardName}`}>Xác nhận</Button>
    )
  } else {
    text = <>Hoàn tiền kỳ trước: <span className="font-medium text-foreground">Chưa nhận</span></>
    action = (
      <Button size="sm" variant="outline" disabled={busy} onClick={() => mutation.mutate({ ...base, transactionId: null })}
        aria-label={`Đánh dấu đã nhận hoàn tiền kỳ trước — ${card.cardName}`}>Đánh dấu đã nhận</Button>
    )
  }

  return (
    <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-dashed px-3 py-2 text-xs text-muted-foreground">
      <span>{text}</span>
      <span className="[&_button]:min-h-[44px] sm:[&_button]:min-h-8">{action}</span>
    </div>
  )
}
