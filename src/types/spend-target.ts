import { z } from 'zod'
import { MccSchema } from './creditCard'

/** Trạng thái user tự đặt cho mục tiêu trong một kỳ (bảng card_target_checks). Không có dòng = tự động / chưa xong. */
export const TargetCheckStatusSchema = z.enum(['done', 'skipped'])
export type TargetCheckStatus = z.infer<typeof TargetCheckStatusSchema>

/** Trạng thái hiển thị của mục tiêu trong kỳ (suy ra khi đọc, không lưu). */
export const TargetStatusSchema = z.enum(['done', 'pending', 'skipped'])
export type TargetStatus = z.infer<typeof TargetStatusSchema>

/** Ngày VN đầu kỳ (`date` của Postgres): khoá kỳ của trạng thái và xác nhận hoàn tiền. */
export const PeriodKeySchema = z.string().regex(/^\d{4}-\d{2}-\d{2}$/)

/** Tối đa MCC mỗi mục tiêu; khớp check `cardinality(mccs) <= 10` ở DB. */
export const MAX_TARGET_MCCS = 10

export const SpendTargetSchema = z.object({
  id: z.string(),
  cardId: z.string(),
  label: z.string(),
  /** null = không yêu cầu số tiền (chỉ đếm số giao dịch). */
  targetAmount: z.number().int().positive().nullable(),
  minTxCount: z.number().int().positive().nullable(),
  /** Rỗng = mục tiêu theo dõi tay (app không tự tính). */
  mccs: z.array(MccSchema).max(MAX_TARGET_MCCS),
  note: z.string().nullable(),
  sort: z.number().int(),
})

export const TargetCheckSchema = z.object({
  targetId: z.string(),
  periodStart: PeriodKeySchema,
  status: TargetCheckStatusSchema,
})

export const CashbackReceiptSchema = z.object({
  cardId: z.string(),
  periodStart: PeriodKeySchema,
  /** null = user tick tay "đã nhận" (không gắn giao dịch). */
  transactionId: z.string().nullable(),
})

export type SpendTarget = z.infer<typeof SpendTargetSchema>
export type TargetCheck = z.infer<typeof TargetCheckSchema>
export type CashbackReceipt = z.infer<typeof CashbackReceiptSchema>

/** Giá trị đã chuẩn hoá để ghi mục tiêu (output của form). */
export interface SpendTargetInput {
  label: string
  targetAmount: number | null
  minTxCount: number | null
  mccs: string[]
  note: string | null
}
