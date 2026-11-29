// Fake supabase-js tối thiểu cho test handler (không chạm DB): bảng trong bộ nhớ + RPC tiêm.

import type { SupabaseClient } from 'https://esm.sh/@supabase/supabase-js@2'
import { loadAiConfig, type AiConfig } from './ai-config.ts'
import type { AiDeps } from './ai-worker-types.ts'

type Row = Record<string, unknown>
type RpcResult = { data: unknown; error: { code: string } | null }
export type RpcHandler = (args: Record<string, unknown>) => RpcResult

export class FakeDb {
  rpcCalls: { name: string; args: Record<string, unknown> }[] = []
  updates: { table: string; values: Row; filters: [string, unknown][] }[] = []
  constructor(public tables: Record<string, Row[]> = {}, public rpcs: Record<string, RpcHandler> = {}) {}

  rpc(name: string, args: Record<string, unknown> = {}) {
    this.rpcCalls.push({ name, args })
    return Promise.resolve(this.rpcs[name]?.(args) ?? { data: null, error: null })
  }

  from(table: string) {
    const filters: [string, unknown][] = []
    let upd: Row | null = null
    const run = () => {
      if (upd) { this.updates.push({ table, values: upd, filters }); return { data: null, error: null } }
      const rows = (this.tables[table] ?? []).filter((r) => filters.every(([k, v]) =>
        Array.isArray(v) ? v.includes(r[k]) : r[k] === v))
      return { data: rows, error: null }
    }
    const b = {
      select: () => b,
      update: (v: Row) => { upd = v; return b },
      eq: (k: string, v: unknown) => { filters.push([k, v]); return b },
      in: (k: string, v: unknown[]) => { filters.push([k, v]); return b },
      maybeSingle: () => Promise.resolve({ data: (run().data as Row[])[0] ?? null, error: null }),
      then: (ok: (v: unknown) => unknown) => Promise.resolve(run()).then(ok),
    }
    return b
  }
}

export const SECRET = 'test-secret'
export const NOW = new Date('2026-11-30T00:30:00+07:00')

export function cfgWith(env: Record<string, string> = {}): AiConfig {
  return loadAiConfig((k) => ({ AI_WORKER_SECRET: SECRET, ...env })[k])!
}

export function depsWith(db: FakeDb, env: Record<string, string> = {}, refs: AiDeps['resolveRefs'] = () => Promise.resolve({ card_id: 'card-1' })): AiDeps {
  return { db: db as unknown as SupabaseClient, cfg: cfgWith(env), now: () => NOW, resolveRefs: refs }
}

export function post(body: unknown, headers: Record<string, string> = { 'x-ai-worker-secret': SECRET }): Request {
  return new Request('http://x/ai-worker', {
    method: 'POST', headers: { 'content-type': 'application/json', ...headers },
    body: typeof body === 'string' ? body : JSON.stringify(body),
  })
}

export const JOB = '11111111-1111-4111-8111-111111111111'
export const M1 = '22222222-2222-4222-8222-222222222221'
export const M2 = '22222222-2222-4222-8222-222222222222'
export const USER = '33333333-3333-4333-8333-333333333333'

export const RAW = 'The ****1111 giao dich 125,500 VND tai CUA HANG Z. So du: 9,999,999 VND. Chu the NGUYEN VAN A'
export const TX_VERDICT = { kind: 'transaction', direction: 'out', amount: 125500, date: null, last4: '1111', merchant: 'CUA HANG Z' }
export const PROMO_VERDICT = { kind: 'promo', direction: null, amount: null, date: null, last4: null, merchant: null }

export function msg(id: string, over: Row = {}): Row {
  return {
    id, user_id: USER, raw_text: RAW, source: 'LPBank', received_at: '2026-11-29T20:00:00+07:00', suggested_kind: 'unknown',
    resolved: false, kind: null, ai_classified_at: null, ...over,
  }
}

export function world(over: { job?: Row; msgs?: Row[]; settings?: Row } = {}, rpcs: Record<string, RpcHandler> = {}): FakeDb {
  return new FakeDb({
    ai_classify_jobs: [{ id: JOB, status: 'in_progress', expires_at: '2026-11-30T01:30:00+07:00', message_ids: [M1, M2], ...over.job }],
    unparsed_messages: over.msgs ?? [msg(M1), msg(M2)],
    user_settings: [{ user_id: USER, ai_classify_enabled: true, ai_autowrite_enabled: true, owner_names: ['NGUYEN VAN A'], suspended_at: null, ...over.settings }],
  }, { ai_apply_result: () => ({ data: true, error: null }), ai_resolve_unparsed: () => ({ data: 'tx', error: null }), ...rpcs })
}
