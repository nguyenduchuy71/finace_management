import { DUE_SOON_DAYS, summarizeChecklist, type CardChecklist } from '@/utils/spend-target-progress'

export function TargetChecklistSummary({ list }: { list: readonly CardChecklist[] }) {
  const s = summarizeChecklist(list)
  return (
    <p className="flex flex-wrap gap-x-3 gap-y-1 text-sm text-muted-foreground">
      <span><span className="money font-semibold text-foreground">{s.done}/{s.total}</span> mục xong</span>
      <span aria-hidden>·</span>
      <span><span className="money font-semibold text-foreground">{s.dueSoon}</span> mục còn ≤ {DUE_SOON_DAYS} ngày</span>
      <span aria-hidden>·</span>
      <span><span className="money font-semibold text-foreground">{s.cashbackPending}</span> thẻ chưa nhận hoàn tiền</span>
    </p>
  )
}
