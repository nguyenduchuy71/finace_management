import { AI_UNDO_WINDOW_DAYS } from '@/config/ai-config'
import { useState } from 'react'
import { Link } from 'react-router-dom'
import { Sparkles } from 'lucide-react'
import { Card } from '@/components/ui/card'
import { useUpdateAiPreferences, useUserSettings } from '@/hooks/useUserSettings'
import { getErrorMessage } from '@/services/api-errors'
import { formatDisplayDate } from '@/utils/dates'
import type { UserSettings } from '@/types/api-key'

/** Hai ô chọn: con chỉ bật được khi cha bật (CHECK ở DB); tắt cha thì DB tự tắt con. */
function AiClassifyForm({ settings }: { settings: UserSettings }) {
  const update = useUpdateAiPreferences()
  const [error, setError] = useState<string | null>(null)
  const { aiClassifyEnabled: classify, aiAutowriteEnabled: autowrite } = settings

  async function save(next: { classify: boolean; autowrite: boolean }) {
    setError(null)
    try {
      await update.mutateAsync(next)
    } catch (err) {
      setError(getErrorMessage(err, 'Không lưu được. Vui lòng thử lại.'))
    }
  }

  return (
    <div className="mt-4 space-y-3">
      <label className="flex items-start gap-3 text-sm">
        <input
          type="checkbox" className="mt-0.5 h-4 w-4 accent-primary"
          checked={classify} disabled={update.isPending}
          onChange={(e) => save({ classify: e.target.checked, autowrite: e.target.checked ? autowrite : false })}
        />
        <span className="font-medium">AI phân loại hộp tin</span>
      </label>
      <label className="ml-7 flex items-start gap-3 text-sm">
        <input
          type="checkbox" className="mt-0.5 h-4 w-4 accent-primary"
          checked={autowrite} disabled={!classify || update.isPending}
          onChange={(e) => save({ classify: true, autowrite: e.target.checked })}
        />
        <span>
          <span className="font-medium">Cho phép AI tự ghi giao dịch</span>
          <span className="block text-xs text-muted-foreground">
            Giao dịch do AI ghi vẫn tính 1 credit. Bấm nhãn AI trên giao dịch để hoàn tác; xoá thẻ/tài khoản cũng hoàn credit cho giao dịch AI trong {AI_UNDO_WINDOW_DAYS} ngày.
          </span>
        </span>
      </label>
      {settings.aiConsentAt && (
        <p className="text-xs text-muted-foreground">Đồng ý lúc {formatDisplayDate(settings.aiConsentAt)}</p>
      )}
      {error && <p role="alert" className="text-xs text-destructive">{error}</p>}
    </div>
  )
}

/** Opt-in AI phân loại tin chưa phân loại (mặc định tắt). Nội dung gửi đi đã che — chi tiết ở /privacy#ai. */
export function AiClassifySection() {
  const settings = useUserSettings()
  return (
    <Card className="p-5">
      <div className="flex items-start gap-3">
        <Sparkles className="mt-0.5 h-5 w-5 text-primary" />
        <div>
          <h2 className="font-semibold">AI phân loại hộp tin</h2>
          <p className="body-sm text-muted-foreground">
            Mỗi đêm (khoảng 0h giờ Việt Nam), tin chưa phân loại được che số dư, số tài khoản/thẻ (trừ 4 số cuối), tên, số điện thoại
            và mã OTP rồi giao cho một mô hình AI mã nguồn mở do chúng tôi tự chạy trên máy ảo GitHub tại Mỹ; máy ảo bị xoá sau mỗi lần chạy.
            Kết quả hiện ở hộp tin dưới dạng gợi ý để bạn xác nhận. Tắt bất cứ lúc nào.{' '}
            <Link to="/privacy#ai" className="underline">Chi tiết quyền riêng tư</Link>
          </p>
        </div>
      </div>
      {settings.isPending && <p className="mt-4 text-sm text-muted-foreground">Đang tải…</p>}
      {settings.isError && <p role="alert" className="mt-4 text-sm text-destructive">{settings.error.message}</p>}
      {settings.isSuccess && <AiClassifyForm settings={settings.data} />}
    </Card>
  )
}
