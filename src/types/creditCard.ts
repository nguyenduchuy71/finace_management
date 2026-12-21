import { z } from 'zod'
import { TransactionKindSchema } from './account'

/** MCC: đúng 4 chữ số (khớp check `^[0-9]{4}$` ở DB). Nguồn duy nhất — dùng `.nullable()` / `.optional()` tại chỗ. */
export const MccSchema = z.string().regex(/^\d{4}$/, 'MCC phải gồm 4 chữ số')

/** Kỳ của mục tiêu cà thẻ: theo kỳ sao kê (mặc định) hoặc tháng dương lịch. Khớp check `target_period` ở DB. */
export const TargetPeriodSchema = z.enum(['statement_cycle', 'calendar_month'])
export type TargetPeriod = z.infer<typeof TargetPeriodSchema>

export const CreditCardSchema = z.object({
  id: z.string(),
  bankName: z.string(),
  cardName: z.string(),
  cardNumber: z.string(),         // masked: "****5678"
  // amex: BIN 34xx/37xx, chỉ 15 số. Phải khớp constraint card_type ở DB
  // (xem migration 20260907153000_add_amex_card_type.sql).
  cardType: z.enum(['visa', 'mastercard', 'jcb', 'amex']),
  currency: z.literal('VND'),
  creditLimit: z.number().int(),
  currentBalance: z.number().int(),
  statementDate: z.number().int().min(1).max(31),   // day of month: 15
  paymentDueDate: z.number().int().min(1).max(31),  // day of month: 5
  // Trần hoàn tiền tổng cho cả thẻ mỗi kỳ sao kê; null = không giới hạn (xem docs/credit-card-cashback.md)
  cashbackMonthlyCap: z.number().int().positive().nullable(),
  targetPeriod: TargetPeriodSchema,
  lastUpdated: z.string().datetime(),
})

export const CreditCardTransactionSchema = z.object({
  id: z.string(),
  cardId: z.string(),
  amount: z.number().int(),
  description: z.string(),
  merchantName: z.string(),
  category: z.string().optional(),
  // MCC 4 chữ số do user gán tay (SMS ngân hàng không có); thiếu = chưa phân loại
  mcc: MccSchema.optional(),
  kind: TransactionKindSchema.optional(),
  type: z.enum(['purchase', 'payment', 'refund', 'fee']),
  status: z.enum(['pending', 'posted']),
  transactionDate: z.string().datetime(),
  /** Giao dịch do AI tự ghi: thời điểm ghi (quyết định cửa sổ Hoàn tác). null/thiếu = giao dịch thường. */
  aiResolvedAt: z.string().datetime().nullable().optional(),
  postedDate: z.string().datetime().optional(),
  billingCycleStart: z.string().datetime().optional(),
  billingCycleEnd: z.string().datetime().optional(),
})

export type CreditCard = z.infer<typeof CreditCardSchema>
export type CreditCardTransaction = z.infer<typeof CreditCardTransactionSchema>
