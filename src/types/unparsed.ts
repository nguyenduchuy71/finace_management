import { z } from 'zod'
import { CategorySchema, type Category } from './categories'

/** Gợi ý của máy lúc nạp (edge function `classifyUnparsed`). null = tin cũ chưa backfill. */
export const SuggestedKindSchema = z.enum(['transaction', 'card_reminder', 'promo', 'unknown'])

/** Loại user chốt khi xử lý tin — 3 loại đầu tạo giao dịch (khớp `transactions.kind`). */
export const ResolveKindSchema = z.enum(['normal', 'internal_transfer', 'cashback', 'card_reminder', 'promo'])

export const TX_RESOLVE_KINDS = ['normal', 'internal_transfer', 'cashback'] as const
export type TxResolveKind = (typeof TX_RESOLVE_KINDS)[number]

/**
 * Nháp giao dịch do AI dựng (`unparsed_messages.ai_draft`, jsonb snake_case — khớp `p_tx` của
 * resolve_unparsed_charged cộng `kind`/`failed_guards`/`would_autowrite`, xem ai-worker/ai-decision.ts).
 * Tới từ model nên validate chặt; nháp hỏng bị bỏ ở mapper chứ không làm vỡ cả hộp.
 */
export const AiDraftSchema = z.object({
  kind: z.enum(['normal', 'internal_transfer']),
  amount: z.number().int().refine((n) => n !== 0, 'amount ≠ 0'),
  transactionDate: z.string().datetime({ offset: true }),
  accountId: z.string().uuid().optional(),
  cardId: z.string().uuid().optional(),
  merchantName: z.string().optional(),
  description: z.string().optional(),
  // Một nhãn lạ không được làm mất cả nháp (số tiền/ngày/nguồn vẫn dùng được): bỏ riêng category.
  category: CategorySchema.optional().catch(undefined),
  failedGuards: z.array(z.string()),
})
export type AiDraft = z.infer<typeof AiDraftSchema>

export const UnparsedMessageSchema = z.object({
  id: z.string(),
  rawText: z.string(),
  source: z.string().nullable(),
  receivedAt: z.string().datetime(),
  suggestedKind: SuggestedKindSchema.nullable(),
  /** Hết credit nên tin được giữ (reason no_credit): chờ nạp, user KHÔNG tự ghi được. */
  onHold: z.boolean().optional(),
  /** Nháp AI hợp lệ (null = không có / hỏng). Ghi nháp tốn 1 credit như phân loại tay. */
  aiDraft: AiDraftSchema.nullable().optional(),
  /** Loại AI gợi ý (null = AI chưa chạy / không gợi ý). */
  aiKind: SuggestedKindSchema.nullable().optional(),
})

export type SuggestedKind = z.infer<typeof SuggestedKindSchema>
export type ResolveKind = z.infer<typeof ResolveKindSchema>
export type UnparsedMessage = z.infer<typeof UnparsedMessageSchema>

/** Giao dịch tạo từ tin — đúng một trong accountId / cardId. */
export interface ResolveTxInput {
  amount: number              // VND, dương = thu, âm = chi, khác 0
  transactionDate: string     // ISO-8601 CÓ offset (RPC từ chối nếu thiếu)
  description?: string
  merchantName?: string
  category?: Category
  accountId?: string
  cardId?: string
}

export const RESOLVE_KIND_LABEL: Record<ResolveKind, string> = {
  normal: 'Chi/thu thường',
  internal_transfer: 'Chuyển nội bộ',
  cashback: 'Nhận cashback',
  card_reminder: 'Nhắc thanh toán thẻ',
  promo: 'Quảng cáo / bỏ qua',
}
