import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { toast } from 'sonner'
import { listSpendTargets, saveSpendTarget, deleteSpendTarget } from '@/services/spend-targets'
import type { SpendTargetInput } from '@/types/spend-target'
import { QK } from './query-keys'

/** Mọi mục tiêu cà thẻ của user (mọi thẻ) — dùng chung cho section "Từng thẻ" và tab "Mục tiêu". */
export function useSpendTargets() {
  return useQuery({ queryKey: QK.spendTargets, queryFn: listSpendTargets })
}

function useInvalidateTargets() {
  const qc = useQueryClient()
  return () => Promise.all([
    qc.invalidateQueries({ queryKey: QK.spendTargets }),
    qc.invalidateQueries({ queryKey: QK.targetChecks }),
  ])
}

/** Thêm (`id = null`) hoặc sửa mục tiêu của thẻ. Lỗi để form hiển thị (không toast ở đây). */
export function useSaveSpendTarget(cardId: string) {
  const invalidate = useInvalidateTargets()
  return useMutation({
    mutationFn: ({ id, values }: { id: string | null; values: SpendTargetInput }) => saveSpendTarget(cardId, id, values),
    onSuccess: async (_t, { id }) => {
      await invalidate()
      toast.success(id ? 'Đã cập nhật mục tiêu' : 'Đã thêm mục tiêu')
    },
  })
}

export function useDeleteSpendTarget() {
  const invalidate = useInvalidateTargets()
  return useMutation({
    mutationFn: (id: string) => deleteSpendTarget(id),
    onSuccess: async () => {
      await invalidate()
      toast.success('Đã xoá mục tiêu')
    },
  })
}
