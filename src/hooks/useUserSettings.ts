import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { toast } from 'sonner'
import { getUserSettings, updateAiPreferences, updateOwnerNames } from '@/services/user-settings'
import { deleteMyAccount } from '@/services/account-deletion'
import { queryClient } from '@/lib/query-client'
import { QK } from './query-keys'

const USER_SETTINGS_KEY = QK.userSettings

export function useUserSettings() {
  return useQuery({ queryKey: USER_SETTINGS_KEY, queryFn: getUserSettings })
}

export function useUpdateOwnerNames() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (names: string[]) => updateOwnerNames(names),
    onSuccess: async () => {
      await qc.invalidateQueries({ queryKey: USER_SETTINGS_KEY })
      toast.success('Đã lưu tên chủ tài khoản')
    },
  })
}

export function useUpdateAiPreferences() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (prefs: { classify: boolean; autowrite: boolean }) => updateAiPreferences(prefs),
    onSuccess: async (settings) => {
      await qc.invalidateQueries({ queryKey: USER_SETTINGS_KEY })
      toast.success(!settings.aiClassifyEnabled ? 'Đã tắt AI phân loại hộp tin'
        : settings.aiAutowriteEnabled ? 'Đã lưu: AI được phép tự ghi giao dịch' : 'Đã lưu: AI chỉ gợi ý, không tự ghi giao dịch')
    },
  })
}

/**
 * Xoá tài khoản (service tự đăng xuất cục bộ), rồi xoá cache như nút đăng xuất ở
 * AppHeader để không lộ dữ liệu cũ cho phiên sau. ProtectedRoute tự đưa về /login.
 */
export function useDeleteMyAccount() {
  return useMutation({
    mutationFn: deleteMyAccount,
    onSuccess: () => {
      queryClient.clear()
      toast.success('Đã xoá tài khoản và toàn bộ dữ liệu')
    },
  })
}
