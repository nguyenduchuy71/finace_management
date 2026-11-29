// action `report`: nhận verdict từ worker (KHÔNG tin), kiểm lease, parse -> hàng rào -> quyết định -> áp dụng.
// Mỗi item độc lập; gửi lại cùng lô không đổi gì (ghi có điều kiện ở DB). Không log nội dung.

import { jsonResponse } from '../_shared/http.ts'
import { MAX_REPORT_ITEMS } from './ai-config.ts'
import { applyDecision } from './ai-apply.ts'
import { decide } from './ai-decision.ts'
import { parseAiVerdict } from './ai-verdict.ts'
import { AiDecisionAction, JobStatus, type AiVerdict } from './ai-types.ts'
import { UUID_RE, type AiDeps, type MessageRow, type SettingsRow } from './ai-worker-types.ts'

const ACTION_KEYS = ['mark', 'suggest', 'draft', 'autowrite', 'dry_run', 'skipped', 'rejected', 'invalid', 'error']

interface JobRow { id: string; status: string; expires_at: string; message_ids: string[] }
type Item = { id: string; verdict: unknown }

function parseItems(v: unknown): Item[] | null {
  if (!Array.isArray(v) || v.length > MAX_REPORT_ITEMS) return null
  const out: Item[] = []
  const seen = new Set<string>()
  for (const it of v) {
    if (typeof it !== 'object' || it === null || typeof (it as Item).id !== 'string' || !UUID_RE.test((it as Item).id)) return null
    const id = (it as Item).id.toLowerCase() // UUID_RE không phân biệt hoa thường; DB lưu chữ thường
    if (seen.has(id)) return null // trùng id trong một report = lỗi worker
    seen.add(id)
    out.push({ id, verdict: (it as Item).verdict ?? null })
  }
  return out
}

function num(v: unknown): number | null {
  return typeof v === 'number' && Number.isFinite(v) && v >= 0 && v < 1e7 ? v : null
}

/** Chỉ số do worker báo -> chỉ giữ số trong whitelist khoá (không chuỗi tự do vào DB). */
function cleanStats(final: unknown): Record<string, unknown> {
  const f = (typeof final === 'object' && final !== null ? final : {}) as Record<string, unknown>
  const actions = (typeof f.actions === 'object' && f.actions !== null ? f.actions : {}) as Record<string, unknown>
  const counts: Record<string, number> = {}
  for (const k of ACTION_KEYS) { const n = num(actions[k]); if (n !== null) counts[k] = n }
  const elapsed = num(f.elapsed_s)
  const processed = num(f.processed)
  return {
    actions: counts, elapsed_s: elapsed, processed,
    s_per_msg: elapsed !== null && processed ? Math.round((elapsed / processed) * 10) / 10 : null,
  }
}

export async function handleReport(body: Record<string, unknown>, d: AiDeps): Promise<Response> {
  const jobId = body.job_id
  const items = parseItems(body.items)
  if (typeof jobId !== 'string' || !UUID_RE.test(jobId) || !items) return jsonResponse({ error: 'invalid_request' }, 400)

  const { db } = d
  const job = (await db.from('ai_classify_jobs').select('id,status,expires_at,message_ids').eq('id', jobId).maybeSingle()).data as JobRow | null
  const live = !!job && job.status === JobStatus.InProgress && Date.parse(job.expires_at) > d.now().getTime()
  const counts: Record<string, number> = {}
  const bump = (k: string) => { counts[k] = (counts[k] ?? 0) + 1 }

  const owned = live ? items.filter((i) => job!.message_ids.includes(i.id)) : []
  for (let n = items.length - owned.length; n > 0; n--) bump('rejected')

  if (owned.length > 0) {
    const ids = owned.map((i) => i.id)
    const msgs = ((await db.from('unparsed_messages')
      .select('id,user_id,raw_text,source,received_at,suggested_kind,resolved,kind,ai_classified_at').in('id', ids)).data ?? []) as MessageRow[]
    const userIds = [...new Set(msgs.map((m) => m.user_id))]
    const settings = ((await db.from('user_settings')
      .select('user_id,ai_classify_enabled,ai_autowrite_enabled,owner_names,suspended_at').in('user_id', userIds)).data ?? []) as SettingsRow[]
    for (const it of owned) {
      const msg = msgs.find((m) => m.id === it.id)
      const st = msg && settings.find((s) => s.user_id === msg.user_id)
      bump(await processItem(d, jobId, it, msg, st))
    }
  }

  if (body.final !== undefined && live) {
    // Điều kiện status giữ cho idempotent: job đã done/expired thì không ghi đè.
    await db.from('ai_classify_jobs')
      .update({ status: JobStatus.Done, ended_at: d.now().toISOString(), stats: cleanStats(body.final) })
      .eq('id', jobId).eq('status', JobStatus.InProgress)
  }
  return jsonResponse({
    applied: sum(counts, ['mark', 'suggest', 'draft', 'autowrite']), skipped: counts.skipped ?? 0,
    rejected: counts.rejected ?? 0, invalid: counts.invalid ?? 0, errors: counts.error ?? 0, dry_run: counts.dry_run ?? 0,
    actions: counts,
  }, 200)
}

const sum = (c: Record<string, number>, keys: string[]) => keys.reduce((a, k) => a + (c[k] ?? 0), 0)

async function processItem(
  d: AiDeps, jobId: string, it: Item, msg: MessageRow | undefined, st: SettingsRow | undefined,
): Promise<string> {
  if (it.verdict === null) return 'invalid'
  const parsed = parseAiVerdict(it.verdict)
  if (!parsed.ok) return 'invalid' // không đặt ai_classified_at => thử lại đêm sau (tới MAX_ATTEMPTS)
  if (!msg || msg.resolved || msg.kind !== null || msg.ai_classified_at !== null) return 'skipped'
  if (!st || !st.ai_classify_enabled || st.suspended_at) return 'skipped'

  const verdict: AiVerdict = parsed.verdict
  const refs = verdict.kind === 'transaction' ? await d.resolveRefs(d.db, verdict, msg.source, msg.user_id) : null
  const decision = decide({
    verdict, raw: msg.raw_text, receivedAt: msg.received_at,
    regexSuggested: msg.suggested_kind as never, refs, ownerNames: st.owner_names ?? [],
    userAutowrite: st.ai_autowrite_enabled,
    cfg: { dateWindowDays: d.cfg.dateWindowDays, autowriteEnabled: d.cfg.autowriteEnabled },
  })

  if (d.cfg.dryRun) {
    // Đo thuần: chỉ ai_kind (tin vẫn trong hàng đợi), không nháp / gợi ý / ghi.
    const { error } = await d.db.rpc('ai_apply_result', { p_job_id: jobId, p_msg_id: msg.id, p_patch: { ai_kind: verdict.kind }, p_mode: 'probe' })
    if (error) console.error('ai-worker probe', error.code)
    return error ? 'error' : 'dry_run'
  }
  const out = await applyDecision({ db: d.db, cfg: d.cfg, jobId, msg, verdict }, decision)
  if (out === 'applied') return decision.action === AiDecisionAction.Autowrite ? 'autowrite' : decision.action
  return out === 'skipped' ? 'skipped' : 'error'
}
