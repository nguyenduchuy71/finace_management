import { cn } from '@/lib/utils'
import { formatCycleDateRange } from '@/utils/billingCycle'
import { cycleUrgency, type CycleUrgency } from '@/utils/cycle-progress'
import type { SpendTargetPeriod } from '@/utils/spend-target-period'

const URGENCY_CHIP: Record<CycleUrgency, string> = {
  calm: 'bg-primary/10 text-primary',
  soon: 'bg-cashback-soft text-cashback',
  urgent: 'bg-expense-soft text-expense',
}

/** Kỳ mục tiêu + số ngày còn lại (chữ luôn hiện, màu chỉ là tín hiệu phụ). Dùng chung với tab "Mục tiêu". */
export function TargetPeriodLabel({ period, monthly }: { period: SpendTargetPeriod; monthly: boolean }) {
  const { startDisplay, endDisplay } = formatCycleDateRange(period.startISO, period.endISO)
  return (
    <span className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
      <span className="money">{startDisplay.slice(0, 5)} – {endDisplay.slice(0, 5)}</span>
      {monthly && <span>· Theo tháng</span>}
      <span className={cn('rounded-full px-2 py-0.5 font-semibold', URGENCY_CHIP[cycleUrgency(period.daysUntilClose)])}>
        Còn {period.daysUntilClose} ngày
      </span>
    </span>
  )
}
