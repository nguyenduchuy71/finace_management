// ai-worker (verify_jwt = false, header x-ai-worker-secret). Runner GitHub chỉ có URL + secret này, KHÔNG có service_role.
// 405 non-POST | 503 tắt | 401 sai secret | 413/400 body | 400 action lạ. Handler nhận deps tiêm để Deno test không chạm mạng/DB.

import { jsonResponse, readJsonBody } from '../_shared/http.ts'
import { secretMatches } from '../parse-transaction/shortcut-auth.ts'
import type { AiConfig } from './ai-config.ts'
import { handleClaim } from './ai-claim.ts'
import { handleReport } from './ai-report.ts'
import type { AiDeps } from './ai-worker-types.ts'

export const MAX_BODY_LENGTH = 64_000

export async function handleAiWorker(req: Request, d: Omit<AiDeps, 'cfg'> & { cfg: AiConfig | null }): Promise<Response> {
  if (req.method !== 'POST') return jsonResponse({ error: 'method not allowed' }, 405)
  const { cfg } = d
  if (!cfg) return jsonResponse({ error: 'disabled' }, 503)
  if (!(await secretMatches(req.headers.get('x-ai-worker-secret'), cfg.secret))) return jsonResponse({ error: 'unauthorized' }, 401)

  const body = await readJsonBody(req, MAX_BODY_LENGTH)
  if (!body.ok) return jsonResponse({ error: body.error }, body.status)
  const b = body.value
  if (typeof b !== 'object' || b === null || Array.isArray(b)) return jsonResponse({ error: 'invalid_request' }, 400)
  const deps: AiDeps = { ...d, cfg }
  try {
    switch ((b as Record<string, unknown>).action) {
      case 'claim': return await handleClaim(b as Record<string, unknown>, deps)
      case 'report': return await handleReport(b as Record<string, unknown>, deps)
      default: return jsonResponse({ error: 'invalid_action' }, 400)
    }
  } catch (e) {
    console.error('ai-worker', (e as Error).name) // không log message: có thể chứa nội dung
    return jsonResponse({ error: 'internal_error' }, 500)
  }
}
