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
  const accounts = useAccounts().data?.data
  const cards = useCreditCards().data?.data
  const confirmable = isDraftConfirmable(draft)
  const account = accounts?.find((a) => a.id === draft.accountId)
  const card = cards?.find((c) => c.id === draft.cardId)
  const source = account ? `${account.bankName} ${account.accountNumber}`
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
        {confirmable ? (
          <Button size="sm" onClick={onConfirm} disabled={disabled}>Xác nhận</Button>
        ) : (
          <Button size="sm" onClick={onReview} disabled={disabled}>Xem &amp; ghi</Button>
        )}
        <span className="text-xs text-muted-foreground">Ghi giao dịch tốn 1 credit.</span>
      </div>
    </div>
  )
}
