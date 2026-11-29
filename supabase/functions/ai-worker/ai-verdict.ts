// Kiểm kết quả model. Grammar của llama.cpp đảm bảo JSON hợp lệ nhưng KHÔNG đảm bảo đúng nghĩa
// (và edge không tin worker) nên validate tay trước khi dùng.

import { AiDirection, type AiVerdict, type SuggestedKind } from './ai-types.ts'

export type VerdictResult = { ok: true; verdict: AiVerdict } | { ok: false; code: 'invalid_output' }

const KINDS: readonly string[] = ['transaction', 'card_reminder', 'promo', 'unknown']
const KEYS = ['kind', 'direction', 'amount', 'date', 'last4', 'merchant']
const bad: VerdictResult = { ok: false, code: 'invalid_output' }

/** YYYY-MM-DD thật (lịch hợp lệ). Chấp nhận phần giờ theo sau ("2026-02-03 08:15", ISO) và bỏ nó. */
function normalizeDate(s: string): string | null {
  const m = /^(\d{4})-(\d{2})-(\d{2})(?:[T ]\d{2}:\d{2}.*)?$/.exec(s)
  if (!m) return null
  const [y, mo, d] = [Number(m[1]), Number(m[2]), Number(m[3])]
  const dt = new Date(Date.UTC(y, mo - 1, d))
  const valid = dt.getUTCFullYear() === y && dt.getUTCMonth() === mo - 1 && dt.getUTCDate() === d
  return valid && y >= 2000 ? `${m[1]}-${m[2]}-${m[3]}` : null
}

export function parseAiVerdict(v: unknown): VerdictResult {
  if (typeof v !== 'object' || v === null || Array.isArray(v)) return bad
  const o = v as Record<string, unknown>
  const keys = Object.keys(o)
  if (keys.length !== KEYS.length || !KEYS.every((k) => k in o)) return bad

  if (typeof o.kind !== 'string' || !KINDS.includes(o.kind)) return bad

  let direction: AiDirection | null = null
  if (o.direction !== null) {
    if (o.direction !== AiDirection.In && o.direction !== AiDirection.Out) return bad
    direction = o.direction
  }

  let amount: number | null = null
  if (o.amount !== null) {
    if (typeof o.amount !== 'number' || !Number.isSafeInteger(o.amount) || o.amount <= 0) return bad
    amount = o.amount
  }

  let date: string | null = null
  if (o.date !== null) {
    if (typeof o.date !== 'string') return bad
    date = normalizeDate(o.date.trim())
    if (!date) return bad
  }

  let last4: string | null = null
  if (o.last4 !== null) {
    if (typeof o.last4 !== 'string' || !/^[\dxX]{4}$/.test(o.last4)) return bad
    last4 = o.last4
  }

  let merchant: string | null = null
  if (o.merchant !== null) {
    if (typeof o.merchant !== 'string' || o.merchant.length > 80) return bad
    merchant = o.merchant.trim() || null
  }

  return { ok: true, verdict: { kind: o.kind as SuggestedKind, direction, amount, date, last4, merchant } }
}

/** Số tiền có dấu: dương = tiền vào, âm = tiền ra; null nếu thiếu amount/direction. */
export function signedAmount(v: AiVerdict): number | null {
  if (v.amount === null || v.direction === null) return null
  return v.direction === AiDirection.Out ? -v.amount : v.amount
}
