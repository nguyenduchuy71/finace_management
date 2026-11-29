import { assertEquals, assert, assertFalse } from 'https://deno.land/std@0.203.0/assert/mod.ts'
import type { SupabaseClient } from 'https://esm.sh/@supabase/supabase-js@2'
import { resolveAiRefs } from './ai-refs.ts'
import { AiDirection, type AiVerdict } from './ai-types.ts'

type Row = Record<string, string>
function fakeDb(tables: Record<string, Row[]>): SupabaseClient {
  return {
    from(table: string) {
      let rows = tables[table] ?? []
      const q = {
        select: () => q,
        eq: (c: string, v: string) => { rows = rows.filter((r) => r[c] === v); return q },
        like: (c: string, p: string) => { const s = p.replace(/^%/, ''); rows = rows.filter((r) => r[c].endsWith(s)); return q },
        limit: (n: number) => Promise.resolve({ data: rows.slice(0, n).map((r) => ({ id: r.id })), error: null }),
      }
      return q
    },
  } as unknown as SupabaseClient
}
const v = (last4: string | null): AiVerdict =>
  ({ kind: 'transaction', direction: AiDirection.Out, amount: 1, date: null, last4, merchant: null })
const acc: Row = { id: 'a1', user_id: 'u1', bank_name: 'LPBank', account_number: '****x265' }
const card: Row = { id: 'c1', user_id: 'u1', bank_name: 'LPBank', card_number: '****x265' }

Deno.test('1 TK khớp -> account_id', async () => {
  assertEquals(await resolveAiRefs(fakeDb({ accounts: [acc] }), v('x265'), 'LPBank', 'u1'), { account_id: 'a1' })
})

Deno.test('1 thẻ khớp -> card_id', async () => {
  assertEquals(await resolveAiRefs(fakeDb({ credit_cards: [card] }), v('x265'), 'LPBank', 'u1'), { card_id: 'c1' })
})

Deno.test('TK + thẻ cùng đuôi -> null (mơ hồ)', async () => {
  assertEquals(await resolveAiRefs(fakeDb({ accounts: [acc], credit_cards: [card] }), v('x265'), 'LPBank', 'u1'), null)
})

Deno.test('source null -> null', async () => {
  assertEquals(await resolveAiRefs(fakeDb({ accounts: [acc] }), v('x265'), null, 'u1'), null)
})

Deno.test('không khớp / bank khác / user khác -> null', async () => {
  const db = fakeDb({ accounts: [acc] })
  assertEquals(await resolveAiRefs(db, v('9999'), 'LPBank', 'u1'), null)
  assertEquals(await resolveAiRefs(db, v('x265'), 'BIDV', 'u1'), null)
  assertEquals(await resolveAiRefs(db, v('x265'), 'LPBank', 'u2'), null)
})

Deno.test('MoMo không có last4: đúng 1 TK MoMo -> khớp', async () => {
  const momo: Row = { id: 'm1', user_id: 'u1', bank_name: 'MoMo', account_number: '****0123' }
  assertEquals(await resolveAiRefs(fakeDb({ accounts: [momo] }), v(null), 'MoMo', 'u1'), { account_id: 'm1' })
  assertEquals(await resolveAiRefs(fakeDb({ accounts: [acc] }), v(null), 'LPBank', 'u1'), null)
})
