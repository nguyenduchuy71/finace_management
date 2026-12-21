import { Target } from 'lucide-react'
import { EmptyState } from '@/components/empty-state/EmptyState'
import { Button } from '@/components/ui/button'
import { Skeleton } from '@/components/ui/skeleton'
import { useTargetChecklist } from '@/hooks/useTargetChecklist'
import { CardTargetGroup } from './CardTargetGroup'
import { TargetChecklistSummary } from './TargetChecklistSummary'

/** Tab "Mục tiêu": checklist kỳ hiện tại của mọi thẻ có mục tiêu + xác nhận hoàn tiền kỳ trước. */
export function TargetChecklist({ onManageTargets }: { onManageTargets: () => void }) {
  const { checklist, cardCount, isLoading, isError, refetch } = useTargetChecklist()

  if (isError) {
    // Lỗi tải KHÔNG hiện như "chưa có mục tiêu": user sẽ đi tạo lại mục tiêu đã có.
    return (
      <div role="alert" className="rounded-lg border border-destructive/40 p-8 text-center">
        <p className="font-medium">Không tải được mục tiêu</p>
        <p className="mt-1 text-sm text-muted-foreground">Kiểm tra kết nối rồi thử lại. Mục tiêu của bạn không bị mất.</p>
        <Button className="mt-4" variant="outline" onClick={() => refetch()}>Thử lại</Button>
      </div>
    )
  }
  if (isLoading || checklist === null) {
    return (
      <div className="space-y-3" aria-busy="true" aria-label="Đang tải mục tiêu">
        <Skeleton className="h-5 w-64" />
        <Skeleton className="h-32 w-full rounded-2xl" />
        <Skeleton className="h-32 w-full rounded-2xl" />
      </div>
    )
  }
  if (checklist.length === 0) {
    return (
      <EmptyState
        bordered icon={Target}
        title="Chưa có mục tiêu cà thẻ nào"
        description="Chọn một thẻ ở mục “Từng thẻ” rồi bấm “Quản lý mục tiêu” để thêm, ví dụ “Ăn uống 3 triệu” với MCC 5812."
        action={<Button onClick={onManageTargets}>Đến mục Từng thẻ</Button>}
      />
    )
  }

  const withoutTargets = cardCount - checklist.length
  return (
    <div className="space-y-3">
      <TargetChecklistSummary list={checklist} />
      <ul className="space-y-3">
        {checklist.map((entry) => <CardTargetGroup key={entry.card.id} entry={entry} />)}
      </ul>
      {withoutTargets > 0 && (
        <p className="text-xs text-muted-foreground">{withoutTargets} thẻ chưa có mục tiêu.</p>
      )}
    </div>
  )
}
