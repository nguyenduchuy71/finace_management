import { cn } from '@/lib/utils'
import type { TargetCheckStatus } from '@/types/spend-target'

interface TargetStatusControlProps {
  /** Nhãn mục tiêu, để nút đọc được "Đã xong — Ăn uống" thay vì "Đã xong" lặp lại. */
  label: string
  /** Mục tiêu MCC (app tự tính) hay theo dõi tay — đổi nhãn lựa chọn "không override". */
  auto: boolean
  value: TargetCheckStatus | null
  onChange: (status: TargetCheckStatus | null) => void
  disabled?: boolean
}

/**
 * Ba lựa chọn cho trạng thái kỳ: không override (Tự động / Chưa xong) · Đã xong · Không cà.
 * Nhóm nút kiểu radio (một lựa chọn đang bật), mỗi nút cao ≥ 44px để bấm trên điện thoại.
 */
export function TargetStatusControl({ label, auto, value, onChange, disabled }: TargetStatusControlProps) {
  const options: { status: TargetCheckStatus | null; text: string }[] = [
    { status: null, text: auto ? 'Tự động' : 'Chưa xong' },
    { status: 'done', text: 'Đã xong' },
    { status: 'skipped', text: 'Không cà' },
  ]
  return (
    <div role="radiogroup" aria-label={`Trạng thái kỳ này — ${label}`} className="inline-flex rounded-md border p-0.5">
      {options.map((o) => {
        const checked = value === o.status
        return (
          <button
            key={o.text} type="button" role="radio" aria-checked={checked} disabled={disabled}
            onClick={() => { if (!checked) onChange(o.status) }}
            className={cn(
              'min-h-[44px] rounded px-2.5 text-xs font-medium transition-colors sm:min-h-8',
              'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-50',
              checked ? 'bg-primary text-primary-foreground' : 'text-muted-foreground hover:bg-muted hover:text-foreground',
            )}
          >{o.text}</button>
        )
      })}
    </div>
  )
}
