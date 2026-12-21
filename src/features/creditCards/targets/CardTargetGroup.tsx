import { ChevronDown } from 'lucide-react'
import type { CardChecklist } from '@/utils/spend-target-progress'
import { BankLogo } from '../BankLogo'
import { CashbackReceiptRow } from './CashbackReceiptRow'
import { TargetPeriodLabel } from './TargetPeriodLabel'
import { TargetRows } from './TargetRows'

function GroupHeader({ entry }: { entry: CardChecklist }) {
  const { card, period, rows } = entry
  const done = rows.filter((r) => r.status !== 'pending').length
  return (
    <div className="flex min-w-0 flex-1 items-center gap-3">
      <BankLogo bankName={card.bankName} />
      <div className="min-w-0 flex-1 space-y-0.5">
        <p className="truncate text-sm font-semibold">
          {card.cardName} <span className="font-normal text-muted-foreground">{card.cardNumber.slice(-4)}</span>
        </p>
        <TargetPeriodLabel period={period} monthly={card.targetPeriod === 'calendar_month'} />
      </div>
      <span className="money shrink-0 text-xs text-muted-foreground">
        <span aria-hidden>{done}/{rows.length}</span>
        <span className="sr-only">{done} trên {rows.length} mục đã xong</span>
      </span>
    </div>
  )
}

function GroupBody({ entry, withCashback = true }: { entry: CardChecklist; withCashback?: boolean }) {
  return (
    <div className="space-y-2">
      {entry.unassignedMccCount > 0 && (
        <p className="text-xs text-muted-foreground">
          {entry.unassignedMccCount} giao dịch kỳ này chưa gán MCC — gán ở mục “Từng thẻ” để tiến độ tính đủ.
        </p>
      )}
      <TargetRows entry={entry} />
      {withCashback && entry.cashback && <CashbackReceiptRow entry={entry} cashback={entry.cashback} />}
    </div>
  )
}

/**
 * Nhóm mục tiêu của một thẻ. Thẻ đã xong hết (Đã xong / Không cà) thu gọn trong <details> để danh sách
 * tập trung vào việc còn phải làm; mở ra vẫn sửa được.
 */
export function CardTargetGroup({ entry }: { entry: CardChecklist }) {
  if (entry.settled) {
    // Hoàn tiền kỳ trước chưa nhận vẫn là việc phải làm: để ngoài phần thu gọn.
    const { cashback } = entry
    const cashbackPending = cashback !== null && cashback.receipt === null
    return (
      <li className="space-y-2 rounded-2xl border bg-card p-4 shadow-sm">
        <details className="group">
          <summary className="flex min-h-[44px] cursor-pointer list-none items-center gap-2 [&::-webkit-details-marker]:hidden">
            <GroupHeader entry={entry} />
            <ChevronDown aria-hidden className="h-4 w-4 shrink-0 text-muted-foreground transition-transform group-open:rotate-180" />
          </summary>
          <div className="mt-3"><GroupBody entry={entry} withCashback={!cashbackPending} /></div>
        </details>
        {cashbackPending && <CashbackReceiptRow entry={entry} cashback={cashback} />}
      </li>
    )
  }
  return (
    <li className="space-y-3 rounded-2xl border bg-card p-4 shadow-sm">
      <GroupHeader entry={entry} />
      <GroupBody entry={entry} />
    </li>
  )
}
