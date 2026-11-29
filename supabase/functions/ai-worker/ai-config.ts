// Cấu hình ai-worker từ env (không hardcode). Thiếu AI_WORKER_SECRET = tính năng tắt (null).

/** Trần verdict mỗi lần report; claimChunk bị kẹp theo đây để một lô claim luôn báo được trong một request. */
export const MAX_REPORT_ITEMS = 20

export interface AiConfig {
  secret: string
  autowriteEnabled: boolean // cờ server — TẮT cho tới khi qua gate precision
  dryRun: boolean // true: phase 3 không ghi gì ngoài ai_kind/log (đo trước khi bật)
  maxPerRun: number // trần cứng/đêm, TỔNG mọi user (env không nâng quá 200)
  maxPerUser: number
  claimChunk: number
  maxClaimsPerHour: number
  leaseMinutes: number
  windowDays: number
  dateWindowDays: number
  maxAttempts: number
  undoWindowDays: number
}

type GetEnv = (key: string) => string | undefined

function int(get: GetEnv, key: string, def: number, min: number, max: number): number {
  const raw = get(key)?.trim()
  const n = raw && /^-?\d+$/.test(raw) ? Number(raw) : def
  return Math.min(Math.max(n, min), max)
}

// Chỉ đúng chuỗi 'true' mới bật: lỗi gõ ('1', 'yes', 'True ') rơi về an toàn.
const flag = (get: GetEnv, key: string) => get(key)?.trim() === 'true'

export function loadAiConfig(get: GetEnv): AiConfig | null {
  const secret = get('AI_WORKER_SECRET')?.trim()
  if (!secret) return null
  return {
    secret,
    autowriteEnabled: flag(get, 'AI_AUTOWRITE_ENABLED'),
    dryRun: flag(get, 'AI_DRY_RUN'),
    maxPerRun: int(get, 'AI_CLASSIFY_MAX_PER_RUN', 200, 1, 200),
    maxPerUser: int(get, 'AI_CLASSIFY_MAX_PER_USER', 50, 1, 200),
    claimChunk: int(get, 'AI_CLAIM_CHUNK', 20, 1, MAX_REPORT_ITEMS),
    maxClaimsPerHour: int(get, 'AI_CLAIM_MAX_PER_HOUR', 60, 1, 600),
    leaseMinutes: int(get, 'AI_CLAIM_LEASE_MINUTES', 90, 5, 240),
    windowDays: int(get, 'AI_CLASSIFY_WINDOW_DAYS', 7, 1, 30),
    dateWindowDays: int(get, 'AI_CLASSIFY_DATE_WINDOW_DAYS', 3, 1, 30),
    maxAttempts: int(get, 'AI_CLASSIFY_MAX_ATTEMPTS', 3, 1, 10),
    undoWindowDays: int(get, 'AI_UNDO_WINDOW_DAYS', 7, 1, 30),
  }
}
