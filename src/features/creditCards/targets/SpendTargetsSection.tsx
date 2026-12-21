import { useState } from 'react'
import { Target } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Skeleton } from '@/components/ui/skeleton'
import { useTargetChecklist } from '@/hooks/useTargetChecklist'
import type { CreditCard } from '@/types/creditCard'
import { SpendTargetsEditorDialog } from './SpendTargetsEditorDialog'
import { TargetPeriodLabel } from './TargetPeriodLabel'
import { TargetRows } from './TargetRows'

/** Mục tiêu cà của thẻ đang chọn ở tab "Từng thẻ": tiến độ kỳ hiện tại + mở dialog quản lý. */
export function SpendTargetsSection({ card }: { card: CreditCard }) {
  const { checklist, isLoading, isError, refetch } = useTargetChecklist()
  const [editorOpen, setEditorOpen] = useState(false)
  const entry = checklist?.find((c) => c.card.id === card.id) ?? null

  return (
    <section aria-labelledby="spend-targets-heading" className="space-y-3 rounded-2xl border bg-card p-4 shadow-sm sm:p-5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="space-y-1">
          <h3 id="spend-targets-heading" className="flex items-center gap-2 text-sm font-semibold">
            <Target aria-hidden className="h-4 w-4 text-muted-foreground" /> Mục tiêu cà kỳ này
          </h3>
          {entry && <TargetPeriodLabel period={entry.period} monthly={card.targetPeriod === 'calendar_month'} />}
        </div>
        <Button size="sm" variant="outline" className="min-h-[44px] sm:min-h-8" onClick={() => setEditorOpen(true)}>
          Quản lý mục tiêu
        </Button>
      </div>

      {isError ? (
        <div role="alert" className="flex flex-wrap items-center justify-between gap-2 text-sm">
          <span className="text-destructive">Không tải được mục tiêu.</span>
          <Button size="sm" variant="outline" onClick={() => refetch()}>Thử lại</Button>
        </div>
      ) : isLoading ? (
        <Skeleton className="h-16 w-full" />
      ) : entry ? (
        <>
          {entry.unassignedMccCount > 0 && (
            <p className="text-xs text-muted-foreground">
              {entry.unassignedMccCount} giao dịch kỳ này chưa gán MCC — gán MCC ở danh sách bên dưới để tiến độ tính đủ.
            </p>
          )}
          <TargetRows entry={entry} />
        </>
      ) : (
        <p className="text-sm text-muted-foreground">
          Chưa có mục tiêu cho thẻ này. Bấm “Quản lý mục tiêu” để thêm, ví dụ “Ăn uống 3 triệu” với MCC 5812.
        </p>
      )}

      <SpendTargetsEditorDialog card={card} open={editorOpen} onOpenChange={setEditorOpen} />
    </section>
  )
}
