// action `claim`: xin việc (RPC ai_claim_candidates, quota/lease ở DB) rồi CHE phía server.
// Trả về worker CHỈ {id, masked_text}: không user_id, source, owner_names, raw_text.

import { jsonResponse } from '../_shared/http.ts'
import { maskForAi } from './ai-mask.ts'
import { AI_VERDICT_SCHEMA, promptPrefix } from './ai-schema.ts'
import type { AiDeps } from './ai-worker-types.ts'

interface ClaimedRow { id: string; raw_text: string; owner_names: string[] | null }

export async function handleClaim(body: Record<string, unknown>, d: AiDeps): Promise<Response> {
  const model = body.model
  if (model !== undefined && (typeof model !== 'string' || model.length > 100)) {
    return jsonResponse({ error: 'invalid_request' }, 400)
  }
  const { cfg } = d
  const { data, error } = await d.db.rpc('ai_claim_candidates', {
    p_limit: cfg.claimChunk,
    p_max_per_run: cfg.maxPerRun,
    p_max_per_user: cfg.maxPerUser,
    p_window_days: cfg.windowDays,
    p_max_attempts: cfg.maxAttempts,
    p_lease_minutes: cfg.leaseMinutes,
    p_max_claims_per_hour: cfg.maxClaimsPerHour,
    p_model: model ?? null,
    p_count_attempt: !cfg.dryRun, // dry-run chỉ đo: không đốt lượt thử
  })
  if (error) {
    if (error.code === '54000') return jsonResponse({ error: 'rate_limited' }, 429)
    console.error('ai-worker claim', error.code)
    return jsonResponse({ error: 'internal_error' }, 500)
  }
  const res = data as { job_id: string | null; messages: ClaimedRow[] } | null
  if (!res?.job_id) return jsonResponse({ job_id: null, messages: [] }, 200)
  return jsonResponse({
    job_id: res.job_id,
    prompt: { prefix: promptPrefix(), schema: AI_VERDICT_SCHEMA },
    messages: res.messages.map((m) => ({ id: m.id, masked_text: maskForAi(m.raw_text, m.owner_names ?? []) })),
  }, 200)
}
