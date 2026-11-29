import type { ResolveFormInput } from '@/types/resolve-form'
import type { AiDraft, ResolveTxInput, TxResolveKind } from '@/types/unparsed'
import { toVnLocalInput } from '@/utils/dates'

/** Nháp đủ nguồn tiền (đúng MỘT trong accountId/cardId) mới xác nhận 1 chạm được. */
export function isDraftConfirmable(d: AiDraft): boolean {
  return Boolean(d.accountId) !== Boolean(d.cardId)
}

/**
 * Nháp -> đầu vào `resolveUnparsed`. CHỈ lấy trường của `p_tx`: `kind` đi riêng,
 * `failedGuards` (và would_autowrite) là dữ liệu nội bộ của hàng rào, không gửi lên server.
 */
export function draftToResolve(d: AiDraft): { kind: TxResolveKind; tx: ResolveTxInput } {
  return {
    kind: d.kind,
    tx: {
      amount: d.amount,
      transactionDate: d.transactionDate,
      description: d.description,
      merchantName: d.merchantName,
      category: d.category,
      accountId: d.accountId,
      cardId: d.cardId,
    },
  }
}

/** Nháp -> giá trị điền sẵn của form "Ghi thành giao dịch" (nguồn tiền để trống nếu nháp không có). */
export function draftToForm(d: AiDraft): ResolveFormInput {
  const source = d.accountId ? `account:${d.accountId}` : d.cardId ? `card:${d.cardId}` : ''
  return {
    kind: d.kind,
    source,
    direction: d.amount > 0 ? 'income' : 'expense',
    amount: String(Math.abs(d.amount)),
    localDateTime: toVnLocalInput(d.transactionDate),
    description: d.description ?? d.merchantName ?? '',
  }
}
