import { assertEquals } from 'https://deno.land/std@0.203.0/assert/mod.ts'
import { handleAiWorker } from './ai-worker-handler.ts'
import { NOW, SECRET, depsWith, post, world } from './ai-test-fixtures.ts'

const d = () => depsWith(world())

Deno.test('405 non-POST', async () => {
  const r = await handleAiWorker(new Request('http://x', { method: 'GET' }), d())
  assertEquals(r.status, 405)
})

Deno.test('503 khi cfg null (thiếu AI_WORKER_SECRET)', async () => {
  const r = await handleAiWorker(post({ action: 'claim' }), { ...d(), cfg: null })
  assertEquals(r.status, 503)
})

Deno.test('401 sai / thiếu secret', async () => {
  assertEquals((await handleAiWorker(post({ action: 'claim' }, { 'x-ai-worker-secret': 'nope' }), d())).status, 401)
  assertEquals((await handleAiWorker(post({ action: 'claim' }, {}), d())).status, 401)
})

Deno.test('413 body > 64KB, 400 json hỏng / không phải object / action lạ', async () => {
  assertEquals((await handleAiWorker(post('x'.repeat(70_000)), d())).status, 413)
  assertEquals((await handleAiWorker(post('{oops'), d())).status, 400)
  assertEquals((await handleAiWorker(post('[1]'), d())).status, 400)
  const r = await handleAiWorker(post({ action: 'drop table' }), d())
  assertEquals(r.status, 400)
  assertEquals((await r.json()).error, 'invalid_action')
})

Deno.test('200 claim rỗng', async () => {
  const r = await handleAiWorker(post({ action: 'claim' }), d())
  assertEquals(r.status, 200)
  assertEquals(await r.json(), { job_id: null, messages: [] })
  assertEquals(NOW.getTime() > 0 && SECRET.length > 0, true)
})

Deno.test('lỗi bất ngờ -> 500 không lộ nội dung', async () => {
  const db = world(); db.rpc = () => { throw new Error('SECRET RAW TEXT 4111') }
  const r = await handleAiWorker(post({ action: 'claim' }), depsWith(db))
  assertEquals(r.status, 500)
  assertEquals(await r.text(), '{"error":"internal_error"}')
})
