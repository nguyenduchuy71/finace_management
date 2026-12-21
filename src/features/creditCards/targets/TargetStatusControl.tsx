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
  const current = Math.max(0, options.findIndex((o) => o.status === value))

  /** Mẫu radio của WAI-ARIA: Tab vào lựa chọn đang bật, mũi tên chuyển + chọn luôn. */
  function onKeyDown(e: React.KeyboardEvent<HTMLDivElement>) {
    const step = e.key === 'ArrowRight' || e.key === 'ArrowDown' ? 1 : e.key === 'ArrowLeft' || e.key === 'ArrowUp' ? -1 : 0
    if (step === 0 || disabled) return
    e.preventDefault()
    const next = (current + step + options.length) % options.length
    const buttons = e.currentTarget.querySelectorAll<HTMLButtonElement>('[role="radio"]')
    buttons[next]?.focus()
    onChange(options[next].status)
  }

  return (
    <div role="radiogroup" aria-label={`Trạng thái kỳ này — ${label}`} onKeyDown={onKeyDown} className="inline-flex rounded-md border p-0.5">
      {options.map((o, i) => {
        const checked = i === current
        return (
          <button
            key={o.text} type="button" role="radio" aria-checked={checked} disabled={disabled}
            tabIndex={checked ? 0 : -1}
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
