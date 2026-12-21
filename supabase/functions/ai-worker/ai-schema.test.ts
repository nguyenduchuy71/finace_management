import { assertEquals, assert, assertFalse } from 'https://deno.land/std@0.203.0/assert/mod.ts'
import { AI_VERDICT_SCHEMA, buildMessages, FEW_SHOT, promptPrefix, SYSTEM_PROMPT } from './ai-schema.ts'
import { parseAiVerdict } from './ai-verdict.ts'
import { maskForAi } from './ai-mask.ts'

Deno.test('schema: mọi field required, không additionalProperties, không oneOf/anyOf/allOf', () => {
  assertEquals(Object.keys(AI_VERDICT_SCHEMA.properties).sort(), [...AI_VERDICT_SCHEMA.required].sort())
  assertEquals(AI_VERDICT_SCHEMA.additionalProperties, false)
  assertFalse(/oneOf|anyOf|allOf|\$ref/.test(JSON.stringify(AI_VERDICT_SCHEMA)))
})

Deno.test('few-shot: verdict hợp lệ theo parseAiVerdict, đã che sẵn (mask không đổi gì)', () => {
  for (const s of FEW_SHOT) {
    assert(parseAiVerdict(s.verdict).ok, s.text)
    assertEquals(maskForAi(s.text, []), s.text)
  }
})

Deno.test('few-shot: đủ 5 mẫu tổng hợp, đủ kind', () => {
  assertEquals(FEW_SHOT.length, 5)
  assertEquals(new Set(FEW_SHOT.map((s) => s.verdict.kind)).size, 3)
})

Deno.test('ngân sách prompt (ký tự ≈ token*3) và thứ tự: tiền tố cố định rồi tin', () => {
  const prefix = promptPrefix()
  const chars = prefix.reduce((n, m) => n + m.content.length, 0)
  assert(SYSTEM_PROMPT.length < 2400, `system ${SYSTEM_PROMPT.length}`)
  assert(chars < 4200, `prefix ${chars}`)
  const msgs = buildMessages('TIN')
  assertEquals(msgs.slice(0, prefix.length), prefix)
  assertEquals(msgs.at(-1), { role: 'user', content: 'TIN' })
})

Deno.test('prompt: card_reminder chỉ thẻ tín dụng; hoá đơn + thông báo dịch vụ là promo (2026-12-21)', () => {
  assert(/credit card statement or payment reminder only/.test(SYSTEM_PROMPT))
  assert(/utility bill/i.test(SYSTEM_PROMPT))
  assert(/maintenance/.test(SYSTEM_PROMPT))
  assert(FEW_SHOT.some((s) => s.verdict.kind === 'promo' && /bảo trì/iu.test(s.text)))
})
