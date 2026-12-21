import { useState } from 'react'
import { Button } from '@/components/ui/button'
import {
  Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle,
} from '@/components/ui/dialog'
import { useDialogBusyGuard } from '@/hooks/useDialogBusyGuard'
import { useDeleteSpendTarget, useSpendTargets } from '@/hooks/useSpendTargets'
import { getErrorMessage } from '@/services/api-errors'
import type { CreditCard } from '@/types/creditCard'
import type { SpendTarget } from '@/types/spend-target'
import { formatVND } from '@/utils/currency'
import { SpendTargetForm } from './SpendTargetForm'

interface SpendTargetsEditorDialogProps {
  card: CreditCard
  open: boolean
  onOpenChange: (open: boolean) => void
}

type Mode = { kind: 'list' } | { kind: 'new' } | { kind: 'edit'; targetId: string }

function describeTarget(t: SpendTarget): string {
  const parts: string[] = []
  if (t.targetAmount !== null) parts.push(`chi ${formatVND(t.targetAmount)}/kỳ`)
  if (t.minTxCount !== null) parts.push(`tối thiểu ${t.minTxCount} giao dịch`)
  parts.push(t.mccs.length > 0 ? `MCC ${t.mccs.join(', ')}` : 'theo dõi tay')
  return parts.join(' · ')
}

/** Dòng mục tiêu: Sửa, Xoá cần bấm xác nhận lần hai (cùng kiểu rule hoàn tiền — không mở dialog lồng). */
function TargetRow({ target, onEdit }: { target: SpendTarget; onEdit: () => void }) {
  const del = useDeleteSpendTarget()
  const [confirming, setConfirming] = useState(false)
  const [error, setError] = useState<string | null>(null)

  async function onDelete() {
    setError(null)
    try {
      await del.mutateAsync(target.id)
    } catch (err) {
      setError(getErrorMessage(err, 'Không xoá được mục tiêu.'))
      setConfirming(false)
    }
  }

  return (
    <li className="rounded-md border p-3">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <p className="text-sm font-medium break-words">{target.label}</p>
          <p className="text-xs text-muted-foreground">{describeTarget(target)}</p>
        </div>
        <div className="flex shrink-0 gap-2">
          <Button size="sm" variant="outline" disabled={del.isPending} onClick={onEdit} aria-label={`Sửa mục tiêu ${target.label}`}>
            Sửa
          </Button>
          {confirming ? (
            <Button
              size="sm" variant="destructive" disabled={del.isPending}
              onClick={onDelete} aria-label={`Xác nhận xoá mục tiêu ${target.label}`}
            >{del.isPending ? 'Đang xoá…' : 'Xác nhận xoá'}</Button>
          ) : (
            <Button size="sm" variant="outline" onClick={() => setConfirming(true)} aria-label={`Xoá mục tiêu ${target.label}`}>
              Xoá
            </Button>
          )}
        </div>
      </div>
      {confirming && <p className="mt-2 text-xs text-muted-foreground">Xoá cả trạng thái của mục tiêu ở mọi kỳ.</p>}
      {error && <p role="alert" className="mt-2 text-xs text-destructive">{error}</p>}
    </li>
  )
}

function EditorBody({ card, onClose, setBusy }: { card: CreditCard; onClose: () => void; setBusy: (b: boolean) => void }) {
  const targets = useSpendTargets()
  const [mode, setMode] = useState<Mode>({ kind: 'list' })
  const list = (targets.data ?? []).filter((t) => t.cardId === card.id)
  // Mục tiêu đang sửa bị xoá ở nơi khác: quay về danh sách thay vì sửa một mục không còn.
  const editing = mode.kind === 'edit' ? list.find((t) => t.id === mode.targetId) ?? null : null
  const showForm = mode.kind === 'new' || editing !== null
  const backToList = () => setMode({ kind: 'list' })

  return (
    <>
      <DialogHeader>
        <DialogTitle>Mục tiêu cà — {card.cardName}</DialogTitle>
        <DialogDescription>
          Mục tiêu có MCC được app tự cộng từ giao dịch đã gán MCC; mục tiêu không có MCC bạn tự đánh dấu.
          Hạn là {card.targetPeriod === 'calendar_month' ? 'cuối tháng dương lịch' : 'cuối kỳ sao kê'} (đổi trong Sửa thẻ).
        </DialogDescription>
      </DialogHeader>

      {showForm ? (
        <SpendTargetForm key={editing?.id ?? 'new'} cardId={card.id} target={editing} onDone={backToList} setBusy={setBusy} />
      ) : (
        <div className="space-y-3">
          {targets.isLoading && <p className="text-sm text-muted-foreground">Đang tải mục tiêu…</p>}
          {targets.isError && (
            <p role="alert" className="text-sm text-destructive">Không tải được mục tiêu. Đóng hộp thoại và thử lại.</p>
          )}
          {targets.isSuccess && list.length === 0 && (
            <p className="text-sm text-muted-foreground">Thẻ này chưa có mục tiêu nào.</p>
          )}
          {list.length > 0 && (
            <ul className="space-y-2">
              {list.map((t) => <TargetRow key={t.id} target={t} onEdit={() => setMode({ kind: 'edit', targetId: t.id })} />)}
            </ul>
          )}
          <div className="flex justify-between">
            <Button type="button" variant="outline" onClick={onClose}>Đóng</Button>
            <Button type="button" disabled={!targets.isSuccess} onClick={() => setMode({ kind: 'new' })}>Thêm mục tiêu</Button>
          </div>
        </div>
      )}
    </>
  )
}

export function SpendTargetsEditorDialog({ card, open, onOpenChange }: SpendTargetsEditorDialogProps) {
  // Đang lưu thì không cho đóng: lỗi của lần lưu sẽ không còn chỗ hiển thị.
  const { setBusy, handleOpenChange } = useDialogBusyGuard(onOpenChange)
  return (
    <Dialog open={open} onOpenChange={handleOpenChange}>
      <DialogContent className="sm:max-w-2xl">
        <EditorBody key={card.id} card={card} setBusy={setBusy} onClose={() => onOpenChange(false)} />
      </DialogContent>
    </Dialog>
  )
}
