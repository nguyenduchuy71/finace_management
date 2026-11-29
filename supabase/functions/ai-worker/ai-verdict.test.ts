import { assertEquals, assert } from 'https://deno.land/std@0.203.0/assert/mod.ts'
import { parseAiVerdict, signedAmount } from './ai-verdict.ts'
import { AiDirection } from './ai-types.ts'

const ok = { kind: 'transaction' as const, direction: 'out', amount: 125500, date: '2026-02-03', last4: '1111', merchant: 'CUA HANG Z' }
const invalid = (o: unknown) => assertEquals(parseAiVerdict(o), { ok: false, code: 'invalid_output' })

Deno.test('hợp lệ', () => {
  assertEquals(parseAiVerdict(ok), { ok: true, verdict: { ...ok, direction: AiDirection.Out } })
})

Deno.test('last4 có x / null cả loạt', () => {
  assert(parseAiVerdict({ ...ok, last4: 'x265' }).ok)
  assert(parseAiVerdict({ kind: 'promo', direction: null, amount: null, date: null, last4: null, merchant: null }).ok)
})

Deno.test('thiếu / thừa field, không phải object', () => {
  const missing: Record<string, unknown> = { ...ok }
  delete missing.merchant
  invalid(missing)
  invalid({ ...ok, reason: 'x' })
  invalid(null); invalid([]); invalid('x')
})

Deno.test('amount âm / 0 / thập phân / chuỗi', () => {
  for (const amount of [-5, 0, 1.5, '100']) invalid({ ...ok, amount })
})

Deno.test('enum lạ (kind, direction)', () => {
  invalid({ ...ok, kind: 'cashback' })
  invalid({ ...ok, direction: 'sideways' })
})

Deno.test('ngày: chuẩn hoá có giờ, từ chối ngày không tồn tại / sai dạng', () => {
  const v = parseAiVerdict({ ...ok, date: '2026-02-03 08:15' })
  assert(v.ok && v.verdict.date === '2026-02-03')
  const w = parseAiVerdict({ ...ok, date: '2026-02-03T08:15:00+07:00' })
  assert(w.ok && w.verdict.date === '2026-02-03')
  for (const date of ['2026-02-30', '03/02/2026', '1999-01-01', 5]) invalid({ ...ok, date })
})

Deno.test('last4 sai dạng, merchant quá dài; merchant rỗng -> null', () => {
  invalid({ ...ok, last4: '12345' }); invalid({ ...ok, last4: 'ab12' })
  invalid({ ...ok, merchant: 'x'.repeat(81) })
  const v = parseAiVerdict({ ...ok, merchant: '  ' })
  assert(v.ok && v.verdict.merchant === null)
})

Deno.test('signedAmount: out âm, in dương, thiếu -> null', () => {
  const base = { kind: 'transaction' as const, date: null, last4: null, merchant: null }
  assertEquals(signedAmount({ ...base, direction: AiDirection.Out, amount: 5 }), -5)
  assertEquals(signedAmount({ ...base, direction: AiDirection.In, amount: 5 }), 5)
  assertEquals(signedAmount({ ...base, direction: null, amount: 5 }), null)
  assertEquals(signedAmount({ ...base, direction: AiDirection.In, amount: null }), null)
})
