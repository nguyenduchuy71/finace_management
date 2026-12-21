import { assertEquals, assert } from 'https://deno.land/std@0.203.0/assert/mod.ts'
import { handleAiWorker } from './ai-worker-handler.ts'
import { JOB, M1, M2, PROMO_VERDICT, TX_VERDICT, depsWith, post, world, msg, RAW, type RpcHandler } from './ai-test-fixtures.ts'

const report = (items: unknown, extra: Record<string, unknown> = {}, job = JOB) => post({ action: 'report', job_id: job, items, ...extra })
const apply = (db: ReturnType<typeof world>) => db.rpcCalls.filter((c) => c.name === 'ai_apply_result')

Deno.test('report: tx verdict -> nháp (autowrite tắt ở server), promo -> suggest; trả đếm', async () => {
  const db = world()
  const r = await handleAiWorker(report([{ id: M1, verdict: TX_VERDICT }, { id: M2, verdict: PROMO_VERDICT }]), depsWith(db))
  assertEquals(r.status, 200)
  const b = await r.json()
  assertEquals([b.applied, b.skipped, b.rejected, b.invalid], [2, 0, 0, 0])
  const [a1, a2] = apply(db)
  assertEquals(a1.args.p_job_id, JOB)
  const patch = a1.args.p_patch as Record<string, Record<string, unknown>>
  assertEquals([patch.ai_kind, patch.suggested_kind, patch.ai_draft.would_autowrite], ['transaction', 'transaction', true])
  assertEquals(patch.ai_draft.failed_guards, ['autowrite_disabled'])
  // Fixture RAW có số tiền: AI promo một mình không được ẩn tin -> unknown (decide, 2026-12-21)
  assertEquals((a2.args.p_patch as Record<string, unknown>).suggested_kind, 'unknown')
  assertEquals(db.rpcCalls.some((c) => c.name === 'ai_resolve_unparsed'), false) // KHÔNG BAO GIỜ khi cờ server tắt
})

Deno.test('report: id ngoài job -> rejected; job hết lease -> rejected hết; không ghi gì', async () => {
  const db = world()
  const other = '44444444-4444-4444-8444-444444444444'
  const b = await (await handleAiWorker(report([{ id: other, verdict: PROMO_VERDICT }, { id: M1, verdict: PROMO_VERDICT }]), depsWith(db))).json()
  assertEquals([b.rejected, b.applied], [1, 1])
  const expired = world({ job: { expires_at: '2026-11-29T00:00:00+07:00' } })
  const b2 = await (await handleAiWorker(report([{ id: M1, verdict: PROMO_VERDICT }]), depsWith(expired))).json()
  assertEquals([b2.rejected, b2.applied], [1, 0])
  assertEquals(expired.rpcCalls.length, 0)
  const done = world({ job: { status: 'done' } })
  assertEquals((await (await handleAiWorker(report([{ id: M1, verdict: PROMO_VERDICT }]), depsWith(done))).json()).rejected, 1)
  const none = world(); none.tables.ai_classify_jobs = []
  assertEquals((await (await handleAiWorker(report([{ id: M1, verdict: PROMO_VERDICT }]), depsWith(none))).json()).rejected, 1)
})

Deno.test('report: verdict hỏng / null -> invalid (không ghi); tin user vừa tự xử lý / tắt opt-in / bị khoá -> skipped', async () => {
  const db = world({ msgs: [msg(M1), msg(M2, { resolved: true })] })
  const b = await (await handleAiWorker(report([{ id: M1, verdict: { kind: 'bogus' } }, { id: M2, verdict: PROMO_VERDICT }]), depsWith(db))).json()
  assertEquals([b.invalid, b.skipped, b.applied], [1, 1, 0])
  assertEquals(db.rpcCalls.length, 0)
  const nul = await (await handleAiWorker(report([{ id: M1, verdict: null }]), depsWith(world()))).json()
  assertEquals(nul.invalid, 1)
  for (const settings of [{ ai_classify_enabled: false, ai_autowrite_enabled: false }, { suspended_at: '2026-11-01T00:00:00Z' }]) {
    const s = world({ settings })
    assertEquals((await (await handleAiWorker(report([{ id: M1, verdict: PROMO_VERDICT }]), depsWith(s))).json()).skipped, 1)
    assertEquals(s.rpcCalls.length, 0)
  }
  const done = world({ msgs: [msg(M1, { ai_classified_at: '2026-11-29T00:00:00Z' })] })
  assertEquals((await (await handleAiWorker(report([{ id: M1, verdict: PROMO_VERDICT }]), depsWith(done))).json()).skipped, 1)
})

Deno.test('report: RPC trả false (đã xử lý / lease mất ở DB) -> skipped; gửi lại cùng lô không đổi gì', async () => {
  const db = world({}, { ai_apply_result: () => ({ data: false, error: null }) })
  const b = await (await handleAiWorker(report([{ id: M1, verdict: PROMO_VERDICT }]), depsWith(db))).json()
  assertEquals([b.skipped, b.applied], [1, 0])
})

Deno.test('report: > 20 item / job_id sai / items không phải mảng -> 400', async () => {
  const many = Array.from({ length: 21 }, () => ({ id: M1, verdict: null }))
  assertEquals((await handleAiWorker(report(many), depsWith(world()))).status, 400)
  assertEquals((await handleAiWorker(report([], {}, 'not-a-uuid'), depsWith(world()))).status, 400)
  assertEquals((await handleAiWorker(post({ action: 'report', job_id: JOB, items: 'x' }), depsWith(world()))).status, 400)
  assertEquals((await handleAiWorker(report([{ id: 'zzz', verdict: null }]), depsWith(world()))).status, 400)
})

Deno.test('report: final -> job done + stats chỉ số (whitelist, không chuỗi tự do)', async () => {
  const db = world()
  await handleAiWorker(report([], { final: { elapsed_s: 300, processed: 20, actions: { draft: 12, mark: 3, evil: 99, suggest: 'x' }, note: 'RAW TEXT' } }), depsWith(db))
  const u = db.updates.find((x) => x.table === 'ai_classify_jobs')!
  assertEquals(u.values.status, 'done')
  assertEquals(u.filters, [['id', JOB], ['status', 'in_progress']])
  assertEquals(u.values.stats, { actions: { draft: 12, mark: 3 }, elapsed_s: 300, processed: 20, s_per_msg: 15 })
  assert(!JSON.stringify(u.values).includes('RAW TEXT'))
})

Deno.test('report: dry-run chỉ probe ai_kind, không nháp/gợi ý/ghi', async () => {
  const db = world()
  const b = await (await handleAiWorker(report([{ id: M1, verdict: TX_VERDICT }, { id: M2, verdict: PROMO_VERDICT }]), depsWith(db, { AI_DRY_RUN: 'true', AI_AUTOWRITE_ENABLED: 'true' }))).json()
  assertEquals([b.dry_run, b.applied], [2, 0])
  for (const c of apply(db)) assertEquals([c.args.p_mode, Object.keys(c.args.p_patch as object)], ['probe', ['ai_kind']])
  assertEquals(db.rpcCalls.some((c) => c.name === 'ai_resolve_unparsed'), false)
})

// ---- autowrite (cờ server BẬT + user bật + mọi hàng rào qua)
const env = { AI_AUTOWRITE_ENABLED: 'true' }
const okRaw = { msgs: [msg(M1, { raw_text: RAW.replace('Chu the NGUYEN VAN A', '') }), msg(M2)] }

Deno.test('autowrite: lưu nháp rồi gọi ai_resolve_unparsed với đúng p_job_id + p_tx 7 trường', async () => {
  const db = world(okRaw)
  const b = await (await handleAiWorker(report([{ id: M1, verdict: TX_VERDICT }]), depsWith(db, env))).json()
  assertEquals(b.actions.autowrite, 1)
  const names = db.rpcCalls.map((c) => c.name)
  assertEquals(names, ['ai_apply_result', 'ai_resolve_unparsed'])
  const a = db.rpcCalls[1].args
  assertEquals([a.p_job_id, a.p_user, a.p_msg_id, a.p_kind], [JOB, '33333333-3333-4333-8333-333333333333', M1, 'normal'])
  assertEquals(Object.keys(a.p_tx as object).sort(), ['amount', 'card_id', 'description', 'merchant_name', 'transaction_date'])
  assertEquals((a.p_tx as Record<string, unknown>).amount, -125500)
})

Deno.test('autowrite: lỗi RPC -> lùi về nháp kèm mã (22003 insufficient_credit / 55000 / lỗi lạ)', async () => {
  for (const [code, want] of [['22003', 'insufficient_credit'], ['55000', 'rpc_55000'], ['XX000', 'rpc_XX000']]) {
    const db = world(okRaw, { ai_resolve_unparsed: (() => ({ data: null, error: { code } })) as RpcHandler })
    const b = await (await handleAiWorker(report([{ id: M1, verdict: TX_VERDICT }]), depsWith(db, env))).json()
    assertEquals(b.applied, 1)
    const amend = db.rpcCalls[2]
    assertEquals(amend.args.p_mode, 'amend')
    const draft = (amend.args.p_patch as Record<string, Record<string, unknown>>).ai_draft
    assertEquals([draft.failed_guards, draft.would_autowrite], [[want], false])
  }
})

Deno.test('autowrite: bước lưu nháp trả false (lease mất) -> không gọi ai_resolve_unparsed', async () => {
  const db = world(okRaw, { ai_apply_result: () => ({ data: false, error: null }) })
  const b = await (await handleAiWorker(report([{ id: M1, verdict: TX_VERDICT }]), depsWith(db, env))).json()
  assertEquals([b.skipped, db.rpcCalls.some((c) => c.name === 'ai_resolve_unparsed')], [1, false])
})

Deno.test('autowrite: user chưa bật cờ con -> chỉ nháp, không ghi', async () => {
  const db = world({ ...okRaw, settings: { ai_autowrite_enabled: false } })
  await handleAiWorker(report([{ id: M1, verdict: TX_VERDICT }]), depsWith(db, env))
  assertEquals(db.rpcCalls.some((c) => c.name === 'ai_resolve_unparsed'), false)
})

// ---- review phase 3
Deno.test('(M5) autowrite: last4 model bịa không có trong tin -> nháp failed_guards [refs], KHÔNG gọi ai_resolve_unparsed', async () => {
  const db = world(okRaw)
  await handleAiWorker(report([{ id: M1, verdict: { ...TX_VERDICT, last4: '4242' } }]), depsWith(db, env))
  assertEquals(db.rpcCalls.some((c) => c.name === 'ai_resolve_unparsed'), false)
  assertEquals(((db.rpcCalls[0].args.p_patch as Record<string, Record<string, unknown>>).ai_draft).failed_guards, ['refs'])
})

Deno.test('(M6) autowrite: RPC lỗi rồi amend bị từ chối -> error, không báo autowrite', async () => {
  const db = world(okRaw, {
    ai_resolve_unparsed: () => ({ data: null, error: { code: '22003' } }),
    ai_apply_result: (a) => ({ data: a.p_mode !== 'amend', error: null }),
  })
  const b = await (await handleAiWorker(report([{ id: M1, verdict: TX_VERDICT }]), depsWith(db, env))).json()
  assertEquals([b.applied, b.errors, b.actions.autowrite], [0, 1, undefined])
})

Deno.test('(m1) final trên job hết lease -> không cập nhật job', async () => {
  const db = world({ job: { expires_at: '2026-11-29T00:00:00+07:00' } })
  await handleAiWorker(report([], { final: { elapsed_s: 1, processed: 0, actions: {} } }), depsWith(db))
  assertEquals(db.updates.length, 0)
})

Deno.test('(m3) id trùng trong một report -> 400; (m4) id chữ hoa vẫn được nhận', async () => {
  assertEquals((await handleAiWorker(report([{ id: M1, verdict: null }, { id: M1, verdict: null }]), depsWith(world()))).status, 400)
  const db = world()
  const b = await (await handleAiWorker(report([{ id: M1.toUpperCase(), verdict: PROMO_VERDICT }]), depsWith(db))).json()
  assertEquals([b.applied, b.rejected], [1, 0])
})
