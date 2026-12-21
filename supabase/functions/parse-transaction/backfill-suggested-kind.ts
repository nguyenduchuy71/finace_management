// Luật THUẦN cho backfill-unparsed.ts: có ghi lại suggested_kind của một tin chưa parse được không.
// - Cùng kind: không ghi (thống kê chỉ đếm thay đổi thật).
// - Gợi ý do AI đặt (ai_suggested = true): giữ, chỉ cho NÂNG lên `transaction` (recall: không giấu giao dịch).

import type { SuggestedKind } from './classify-unparsed.ts'

export interface CurrentSuggestion {
  current: SuggestedKind | null
  aiSuggested: boolean
}

/** Kind mới cần ghi, hoặc null nếu giữ nguyên. */
export function nextSuggestedKind(row: CurrentSuggestion, fresh: SuggestedKind): SuggestedKind | null {
  if (fresh === row.current) return null
  if (row.aiSuggested && fresh !== 'transaction') return null
  return fresh
}
