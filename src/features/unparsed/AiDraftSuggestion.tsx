import { Sparkles } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { useAccounts } from '@/hooks/useAccounts'
import { useCreditCards } from '@/hooks/useCreditCards'
import type { AiDraft } from '@/types/unparsed'
import { isDraftConfirmable } from '@/utils/ai-draft'
import { formatVND } from '@/utils/currency'
import { formatDisplayDateTime } from '@/utils/dates'

interface Props {
  draft: AiDraft
  disabled: boolean
  /** Ghi ngay bằng nháp (chỉ khi nháp có đúng 1 nguồn tiền). */
  onConfirm: () => void
  /** Mở dialog điền sẵn để kiểm tra/chọn nguồn tiền. */
  onReview: () => void
}

/** Khối "AI gợi ý" trên một tin: tóm tắt nháp + Xác nhận 1 chạm (hoặc Xem & ghi khi thiếu/không rõ TK/thẻ). */
export function AiDraftSuggestion({ draft, disabled, onConfirm, onReview }: Props) {
  const accountsQ = useAccounts()
  const cardsQ = useCreditCards()
  const loading = accountsQ.isPending || cardsQ.isPending
  const account = accountsQ.data?.data.find((a) => a.id === draft.accountId)
  const card = cardsQ.data?.data.find((c) => c.id === draft.cardId)
  // Xác nhận 1 chạm chỉ khi nguồn tiền của nháp còn tồn tại (đã bị xoá -> "Xem & ghi" để chọn lại, tránh 409 account_gone).
  const confirmable = isDraftConfirmable(draft) && Boolean(account ?? card)
  const source = loading ? 'đang tải tài khoản/thẻ…' : account ? `${account.bankName} ${account.accountNumber}`
    : card ? `${card.bankName} ${card.cardName} ${card.cardNumber}`
    : 'chưa rõ tài khoản/thẻ'

  return (
    <div className="space-y-2 rounded-lg border border-primary/30 bg-primary/5 p-3 text-sm">
      <p className="flex flex-wrap items-center gap-x-1.5 gap-y-1">
        <Sparkles className="size-4 shrink-0 text-primary" aria-hidden="true" />
        <strong>AI gợi ý:</strong>
        <span className="money">{draft.amount > 0 ? '+' : '–'}{formatVND(Math.abs(draft.amount))}</span>
        <span>· {formatDisplayDateTime(draft.transactionDate)}</span>
        <span>· {source}</span>
      </p>
      <div className="flex flex-wrap items-center gap-2">
        {loading ? (
          <Button size="sm" disabled>Đang tải…</Button>
        ) : confirmable ? (
          <Button size="sm" onClick={onConfirm} disabled={disabled}>Xác nhận</Button>
        ) : (
          <Button size="sm" onClick={onReview} disabled={disabled}>Xem &amp; ghi</Button>
        )}
        <span className="text-xs text-muted-foreground">Ghi giao dịch tốn 1 credit.</span>
      </div>
    </div>
  )
}
