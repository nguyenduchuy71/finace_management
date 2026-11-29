import { assertEquals, assert, assertStringIncludes } from 'https://deno.land/std@0.203.0/assert/mod.ts'
import { handleAiWorker } from './ai-worker-handler.ts'
import { JOB, M1, M2, USER, FakeDb, depsWith, post, RAW } from './ai-test-fixtures.ts'

const claimed = {
  job_id: JOB,
  messages: [
    { id: M1, user_id: USER, raw_text: RAW + ' SDT 0912345678', source: 'LPBank', received_at: '2026-11-29T20:00:00+07:00', suggested_kind: 'unknown', owner_names: ['NGUYEN VAN A'] },
    { id: M2, user_id: USER, raw_text: 'Ban nhan 50,000 VND', source: 'MoMo', received_at: '2026-11-29T21:00:00+07:00', suggested_kind: 'unknown', owner_names: [] },
  ],
}

Deno.test('claim: response không chứa raw/số dư/tên chủ/user_id/source; chỉ {id, masked_text}', async () => {
  const db = new FakeDb({}, { ai_claim_candidates: () => ({ data: claimed, error: null }) })
  const r = await handleAiWorker(post({ action: 'claim', model: 'qwen' }), depsWith(db))
  assertEquals(r.status, 200)
  const text = await r.text()
  for (const leak of ['9,999,999', 'NGUYEN VAN A', USER, 'LPBank', 'MoMo', '0912345678', 'user_id', 'owner_names', 'raw_text']) {
    assert(!text.includes(leak), `leak: ${leak}`)
  }
  const body = JSON.parse(text)
  assertEquals(body.job_id, JOB)
  assertEquals(body.messages.map((m: { id: string }) => m.id), [M1, M2])
  assertEquals(Object.keys(body.messages[0]).sort(), ['id', 'masked_text'])
  assertStringIncludes(body.messages[0].masked_text, '[SO_DU]')
  assertEquals(body.prompt.prefix[0].role, 'system')
  assertEquals(body.prompt.schema.required.length, 6)
})

Deno.test('claim: truyền đúng giới hạn từ cfg vào RPC', async () => {
  const db = new FakeDb({}, {})
  await handleAiWorker(post({ action: 'claim', model: 'm' }), depsWith(db, { AI_CLASSIFY_MAX_PER_RUN: '120', AI_CLASSIFY_MAX_PER_USER: '30' }))
  const a = db.rpcCalls[0].args
  assertEquals([db.rpcCalls[0].name, a.p_limit, a.p_max_per_run, a.p_max_per_user, a.p_model], ['ai_claim_candidates', 20, 120, 30, 'm'])
})

Deno.test('claim: 54000 -> 429; lỗi khác -> 500; model quá dài -> 400', async () => {
  const mk = (code: string) => new FakeDb({}, { ai_claim_candidates: () => ({ data: null, error: { code } }) })
  assertEquals((await handleAiWorker(post({ action: 'claim' }), depsWith(mk('54000')))).status, 429)
  assertEquals((await handleAiWorker(post({ action: 'claim' }), depsWith(mk('XX000')))).status, 500)
  assertEquals((await handleAiWorker(post({ action: 'claim', model: 'x'.repeat(101) }), depsWith(mk('54000')))).status, 400)
})

Deno.test('claim: dry-run -> p_count_attempt=false; chạy thật -> true (M1)', async () => {
  for (const [env, want] of [[{ AI_DRY_RUN: 'true' }, false], [{}, true]] as const) {
    const db = new FakeDb({}, {})
    await handleAiWorker(post({ action: 'claim' }), depsWith(db, env))
    assertEquals(db.rpcCalls[0].args.p_count_attempt, want)
  }
})
