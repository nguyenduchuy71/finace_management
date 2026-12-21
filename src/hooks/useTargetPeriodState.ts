import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { toast } from 'sonner'
import {
  listTargetChecks, setTargetCheck, listCashbackReceipts, setCashbackReceipt, clearCashbackReceipt,
} from '@/services/spend-target-period-state'
import { getErrorMessage } from '@/services/api-errors'
import type { TargetCheckStatus } from '@/types/spend-target'
import { QK } from './query-keys'

/** Trạng thái kỳ của mọi mục tiêu cho các khoá kỳ đang xem (đã sắp xếp để queryKey ổn định). */
export function useTargetChecks(periodStarts: readonly string[], enabled = true) {
  return useQuery({
    queryKey: [...QK.targetChecks, ...periodStarts],
    queryFn: () => listTargetChecks(periodStarts),
    enabled,
  })
}

export function useSetTargetCheck() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (v: { targetId: string; periodStart: string; status: TargetCheckStatus | null }) =>
      setTargetCheck(v.targetId, v.periodStart, v.status),
    onSuccess: () => qc.invalidateQueries({ queryKey: QK.targetChecks }),
    onError: (err) => { toast.error(getErrorMessage(err, 'Không lưu được trạng thái mục tiêu.')) },
  })
}

export function useCashbackReceipts(sincePeriodStart: string | null) {
  return useQuery({
    queryKey: [...QK.cashbackReceipts, sincePeriodStart],
    queryFn: () => listCashbackReceipts(sincePeriodStart as string),
    enabled: sincePeriodStart !== null,
  })
}

/** Đánh dấu (`transactionId`: GD gợi ý, hoặc null = tick tay) hay bỏ đánh dấu (`clear`) đã nhận hoàn tiền kỳ. */
export function useSetCashbackReceipt() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (v: { cardId: string; periodStart: string } & ({ clear: true } | { clear?: false; transactionId: string | null })) =>
      v.clear ? clearCashbackReceipt(v.cardId, v.periodStart) : setCashbackReceipt(v.cardId, v.periodStart, v.transactionId),
    onSuccess: () => qc.invalidateQueries({ queryKey: QK.cashbackReceipts }),
    onError: (err) => { toast.error(getErrorMessage(err, 'Không lưu được xác nhận hoàn tiền.')) },
  })
}
