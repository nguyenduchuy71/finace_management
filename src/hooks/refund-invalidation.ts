import type { QueryClient } from '@tanstack/react-query'
import { QK } from './query-keys'

/** Hoàn credit AI (xoá thẻ/TK, Hoàn tác) đổi số dư credit và mở lại tin ở hộp "Chưa phân loại". */
export function refundedKeys(qc: QueryClient) {
  return [QK.credits, QK.unparsedMessages].map((queryKey) => qc.invalidateQueries({ queryKey }))
}
