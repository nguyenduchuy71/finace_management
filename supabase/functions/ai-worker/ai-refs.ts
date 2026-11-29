// Khớp tài khoản/thẻ cho verdict. Model không chắc bank hay thẻ -> thử CẢ HAI loại và chỉ nhận khi
// tổng đúng 1 kết quả (TK + thẻ cùng đuôi = mơ hồ = null). `source` của tin = bank_name (so chính xác).

import type { SupabaseClient } from 'https://esm.sh/@supabase/supabase-js@2'
import { resolveRefs } from '../parse-transaction/ingest.ts'
import type { ParsedTransaction } from '../parse-transaction/types.ts'
import type { AiVerdict, Refs } from './ai-types.ts'

export async function resolveAiRefs(
  db: SupabaseClient,
  verdict: AiVerdict,
  source: string | null,
  userId: string,
): Promise<Refs | null> {
  if (!source) return null
  const base = { bank_name: source, account_ref: verdict.last4 } as ParsedTransaction
  const [bank, card] = await Promise.all([
    resolveRefs(db, { ...base, source_type: 'bank' }, userId),
    resolveRefs(db, { ...base, source_type: 'credit_card' }, userId),
  ])
  const found = [bank, card].filter((r) => r.account_id || r.card_id)
  return found.length === 1 ? found[0] : null
}
