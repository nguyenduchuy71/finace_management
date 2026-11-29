import { useState } from 'react'
import { Badge } from './badge'
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent,
  AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle,
} from './alert-dialog'
import { useUndoAiTransaction } from '@/hooks/useUndoAiTransaction'
import { isWithinAiUndoWindow } from '@/config/ai-config'

const BADGE_CLASS = 'border-transparent bg-primary/10 text-primary text-xs px-1.5 py-0'

interface Props {
  transactionId: string
  /** Thời điểm AI ghi (embed `ai_resolved_at`); null/thiếu = giao dịch thường -> không hiện gì. */
  aiResolvedAt?: string | null
}

/**
 * Dấu "AI" trên giao dịch do AI tự ghi. Trong cửa sổ Hoàn tác, bấm vào mở xác nhận "Hoàn tác" (xoá giao dịch +
 * hoàn 1 credit — thay cho Xoá thường); quá hạn thì chỉ là nhãn. Server vẫn kiểm lại quyền + hạn.
 */
export function AiResolvedBadge({ transactionId, aiResolvedAt }: Props) {
  // Dòng thường (đa số) không dựng hook/mutation nào.
  if (!aiResolvedAt) return null
  if (!isWithinAiUndoWindow(aiResolvedAt)) {
    return <Badge variant="outline" className={BADGE_CLASS} title="Giao dịch do AI ghi">AI</Badge>
  }
  return <UndoableAiBadge transactionId={transactionId} />
}

/** Dòng giao dịch biến mất sau Hoàn tác -> focus không được rơi về <body>: chuyển vào vùng nội dung chính. */
function focusMain() {
  const main = document.querySelector('main')
  if (!main) return
  if (!main.hasAttribute('tabindex')) main.setAttribute('tabindex', '-1')
  main.focus({ preventScroll: true })
}

function UndoableAiBadge({ transactionId }: { transactionId: string }) {
  const [open, setOpen] = useState(false)
  const undo = useUndoAiTransaction()
  return (
    <>
      <button
        type="button" onClick={() => setOpen(true)} disabled={undo.isPending}
        title="Giao dịch do AI ghi — bấm để hoàn tác" aria-label="Giao dịch do AI ghi, hoàn tác"
        className="inline-flex rounded-md focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
      >
        <Badge variant="outline" className={`cursor-pointer ${BADGE_CLASS}`}>AI · Hoàn tác</Badge>
      </button>
      <AlertDialog open={open} onOpenChange={setOpen}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Hoàn tác giao dịch do AI ghi?</AlertDialogTitle>
            <AlertDialogDescription>
              Giao dịch sẽ bị xoá, bạn được hoàn lại 1 credit và tin gốc quay lại hộp "Chưa phân loại" để xử lý lại.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Giữ lại</AlertDialogCancel>
            <AlertDialogAction disabled={undo.isPending} onClick={() => undo.mutate(transactionId, { onSuccess: focusMain })}>Hoàn tác (hoàn 1 credit)</AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
  )
}
