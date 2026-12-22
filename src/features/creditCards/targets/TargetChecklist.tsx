import { useMemo, useState } from 'react'
import { Target } from 'lucide-react'
import { EmptyState } from '@/components/empty-state/EmptyState'
import { Button } from '@/components/ui/button'
import { Skeleton } from '@/components/ui/skeleton'
import { useTargetChecklist } from '@/hooks/useTargetChecklist'
import { CardTargetGroup } from './CardTargetGroup'
import { matchesCardQuery } from '@/utils/card-search'
import { TargetChecklistSearch } from './TargetChecklistSearch'
import { TargetChecklistSummary } from './TargetChecklistSummary'

/** Tab "Mục tiêu": checklist kỳ hiện tại của mọi thẻ có mục tiêu + xác nhận hoàn tiền kỳ trước. */
export function TargetChecklist({ onManageTargets }: { onManageTargets: () => void }) {
  const { checklist, cardCount, isLoading, isError, refetch } = useTargetChecklist()
  const [query, setQuery] = useState('')
  // Tóm tắt + danh sách theo kết quả lọc; hint "thẻ chưa có mục tiêu" vẫn theo tổng.
  const visible = useMemo(
    () => (checklist ?? []).filter((entry) => matchesCardQuery(entry.card, query)),
    [checklist, query],
  )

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
  const filtering = query.trim() !== ''
  return (
    <div className="space-y-3">
      <TargetChecklistSearch value={query} onChange={setQuery} />
      {/* Vùng live luôn có mặt: nhiều trình đọc màn hình không đọc vùng vừa được chèn cùng nội dung. */}
      <p aria-live="polite" className="text-xs text-muted-foreground empty:hidden">
        {filtering && <>Đang hiện <span className="money">{visible.length}/{checklist.length}</span> thẻ</>}
      </p>
      {visible.length === 0 ? (
        // KHÔNG dùng EmptyState "Chưa có mục tiêu": user sẽ tưởng mất mục tiêu và đi tạo lại.
        <div className="rounded-lg border p-6 text-center">
          <p className="text-sm">Không có thẻ khớp “{query.trim()}”</p>
          <Button className="mt-3" variant="outline" onClick={() => setQuery('')}>Xoá tìm kiếm</Button>
        </div>
      ) : (
        <>
          <TargetChecklistSummary list={visible} />
          <ul className="space-y-3">
            {visible.map((entry) => <CardTargetGroup key={entry.card.id} entry={entry} />)}
          </ul>
        </>
      )}
      {withoutTargets > 0 && (
        <p className="text-xs text-muted-foreground">{withoutTargets} thẻ chưa có mục tiêu.</p>
      )}
    </div>
  )
}
