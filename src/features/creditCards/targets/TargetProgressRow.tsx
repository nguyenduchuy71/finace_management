import { MeterBar } from '@/components/ui/MeterBar'
import { cn } from '@/lib/utils'
import type { TargetCheckStatus, TargetStatus } from '@/types/spend-target'
import { formatVND } from '@/utils/currency'
import { formatMcc } from '@/utils/mcc'
import type { TargetProgress } from '@/utils/spend-target-progress'
import { TargetStatusControl } from './TargetStatusControl'

const STATUS_CHIP: Record<TargetStatus, { text: string; className: string }> = {
  done: { text: 'Đã xong', className: 'bg-primary/10 text-primary' },
  pending: { text: 'Chưa xong', className: 'bg-cashback-soft text-cashback' },
  skipped: { text: 'Không cà', className: 'bg-muted text-muted-foreground' },
}

interface TargetProgressRowProps {
  progress: TargetProgress
  onChangeStatus: (status: TargetCheckStatus | null) => void
  disabled?: boolean
}

/** Một mục tiêu trong kỳ: nhãn, MCC, tiến độ (tự tính hoặc "Theo dõi tay"), và điều khiển trạng thái. */
export function TargetProgressRow({ progress, onChangeStatus, disabled }: TargetProgressRowProps) {
  const { target, auto, status, spend, count, remaining, override } = progress
  const chip = STATUS_CHIP[status]
  const amount = target.targetAmount
  return (
    <li className="space-y-2 rounded-lg border p-3">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="min-w-0 space-y-1">
          <p className="text-sm font-medium break-words">{target.label}</p>
          {target.mccs.length > 0 && (
            <ul aria-label="MCC áp dụng" className="flex flex-wrap gap-1">
              {target.mccs.map((m) => (
                <li key={m} className="rounded bg-muted px-1.5 py-0.5 text-[11px] text-muted-foreground">{formatMcc(m)}</li>
              ))}
            </ul>
          )}
        </div>
        <span className={cn('shrink-0 rounded-full px-2.5 py-0.5 text-xs font-semibold', chip.className)}>{chip.text}</span>
      </div>

      {auto ? (
        <div className="space-y-1">
          {amount !== null && (
            <MeterBar
              percent={(spend / amount) * 100} label={`Tiến độ chi tiêu — ${target.label}`}
              fillClassName={status === 'done' ? 'bg-primary' : 'bg-warning'}
            />
          )}
          <p className="text-xs text-muted-foreground">
            {amount !== null && (
              <>Đã chi <span className="money font-medium text-foreground">{formatVND(spend)}</span> / <span className="money">{formatVND(amount)}</span>
                {remaining !== null && remaining > 0 && <> · còn <span className="money font-medium text-foreground">{formatVND(remaining)}</span></>}
              </>
            )}
            {amount !== null && target.minTxCount !== null && ' · '}
            {target.minTxCount !== null && <>Giao dịch <span className="money font-medium text-foreground">{count}/{target.minTxCount}</span></>}
          </p>
        </div>
      ) : (
        <p className="text-xs text-muted-foreground">
          Theo dõi tay
          {amount !== null && <> · cần <span className="money">{formatVND(amount)}</span></>}
          {target.minTxCount !== null && <> · tối thiểu {target.minTxCount} giao dịch</>}
        </p>
      )}

      {target.note && <p className="text-xs text-muted-foreground break-words">{target.note}</p>}

      <TargetStatusControl label={target.label} auto={auto} value={override} onChange={onChangeStatus} disabled={disabled} />
    </li>
  )
}
