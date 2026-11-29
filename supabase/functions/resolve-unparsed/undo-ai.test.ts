import { assertEquals } from 'https://deno.land/std@0.203.0/assert/mod.ts'
import { handleResolveUnparsed, type ResolveDeps, type RpcResult } from './handler.ts'

const URL_ = 'https://x/functions/v1/resolve-unparsed'
const USER = 'aaaaaaaa-0000-4000-a000-0000000000a1'
const TXID = 'aaaaaaaa-4444-4000-a000-000000000001'

type Call = { fn: string; params: Record<string, unknown> }
function deps(result: RpcResult, over: Partial<ResolveDeps> = {}): ResolveDeps & { calls: Call[] } {
  const calls: Call[] = []
  return {
    calls,
    authenticate: () => Promise.resolve(USER),
    rpc: (fn, params) => { calls.push({ fn, params }); return Promise.resolve(result) },
    ...over,
  }
}
const err = (code: string): RpcResult => ({ data: null, error: { code, message: 'internal detail' } })
const post = (body: unknown) => new Request(URL_, { method: 'POST', body: JSON.stringify(body) })
const undo = { action: 'undo_ai', transaction_id: TXID }

Deno.test('undo_ai: user từ JWT (không từ body), gọi RPC, refunded true', async () => {
  const d = deps({ data: true, error: null }, { undoWindowDays: 5 })
  const res = await handleResolveUnparsed(post({ ...undo, user_id: 'attacker', p_user: 'attacker' }), d)
  assertEquals(res.status, 200)
  assertEquals(await res.json(), { refunded: true })
  assertEquals(d.calls, [{ fn: 'undo_ai_resolution', params: { p_user: USER, p_tx_id: TXID, p_window_days: 5 } }])
})

Deno.test('undo_ai: refunded false khi RPC trả false/null; cửa sổ mặc định 7', async () => {
  for (const data of [false, null]) {
    const d = deps({ data, error: null })
    const res = await handleResolveUnparsed(post(undo), d)
    assertEquals(await res.json(), { refunded: false })
    assertEquals(d.calls[0].params.p_window_days, 7)
  }
})

Deno.test('undo_ai: không JWT -> 401, không gọi RPC', async () => {
  const d = deps({ data: true, error: null }, { authenticate: () => Promise.resolve(null) })
  const res = await handleResolveUnparsed(post(undo), d)
  assertEquals(res.status, 401)
  assertEquals(d.calls.length, 0)
})

Deno.test('undo_ai: ánh xạ lỗi RPC, không lộ message gốc', async () => {
  const cases: [string, number, string][] = [
    ['P0002', 404, 'not_found'], ['55000', 410, 'undo_expired'], ['42501', 403, 'suspended'],
    ['22023', 400, 'invalid_request'], ['XX000', 500, 'internal_error'], ['22003', 500, 'internal_error'],
  ]
  for (const [code, status, name] of cases) {
    const res = await handleResolveUnparsed(post(undo), deps(err(code)))
    assertEquals(res.status, status, code)
    assertEquals(await res.json(), { error: name })
  }
})

Deno.test('undo_ai: transaction_id thiếu/sai -> 400, không gọi RPC', async () => {
  for (const body of [{ action: 'undo_ai' }, { ...undo, transaction_id: 'nope' }, { ...undo, transaction_id: 5 }]) {
    const d = deps({ data: true, error: null })
    assertEquals((await handleResolveUnparsed(post(body), d)).status, 400)
    assertEquals(d.calls.length, 0)
  }
})

Deno.test('action lạ -> 400; action resolve tường minh vẫn chạy luồng resolve', async () => {
  const d = deps({ data: true, error: null })
  assertEquals((await handleResolveUnparsed(post({ action: 'drop_table', transaction_id: TXID }), d)).status, 400)
  assertEquals(d.calls.length, 0)

  const d2 = deps({ data: null, error: null })
  const res = await handleResolveUnparsed(post({ action: 'resolve', message_id: TXID, kind: 'promo' }), d2)
  assertEquals(res.status, 200)
  assertEquals(d2.calls[0].fn, 'resolve_unparsed_charged')
})
