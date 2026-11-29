import { useMutation, useQueryClient } from '@tanstack/react-query'
import { toast } from 'sonner'
import { undoAiTransaction } from '@/services/ai-undo'
import { getErrorMessage } from '@/services/api-errors'
import { QK } from './query-keys'

/** Mọi thứ dẫn xuất từ giao dịch + hộp tin + số dư credit (hoàn 1 credit) phải tải lại sau Hoàn tác. */
const KEYS = [
  QK.transactions, QK.creditCardTransactions, QK.dashboardStats, QK.cardCycleExpenses,
  QK.unparsedMessages, QK.credits,
]

export function useUndoAiTransaction() {
  const qc = useQueryClient()
  const refresh = () => Promise.all(KEYS.map((queryKey) => qc.invalidateQueries({ queryKey })))
  return useMutation({
    mutationFn: (transactionId: string) => undoAiTransaction(transactionId),
    onSuccess: async (refunded) => {
      await refresh()
      toast.success(refunded ? 'Đã hoàn tác, hoàn lại 1 credit. Tin đã quay lại hộp.' : 'Đã hoàn tác. Tin đã quay lại hộp.')
    },
    // Quá hạn / đã hoàn tác ở nơi khác: tải lại để dòng phản ánh đúng trạng thái.
    onError: async (err) => {
      toast.error(getErrorMessage(err, 'Không hoàn tác được.'))
      await refresh()
    },
  })
}
