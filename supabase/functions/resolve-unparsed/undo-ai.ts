// action 'undo_ai': hoàn tác giao dịch do AI ghi (RPC undo_ai_resolution, chỉ service_role).
// RPC tự tìm tin qua ai_tx_id nên vẫn chạy khi user đã xoá giao dịch (xoá giao dịch AI = Undo, hoàn credit 1 lần).
// User đã được handler lấy từ JWT; ở đây KHÔNG đọc user id từ body.

import { CORS_HEADERS as CORS, jsonResponse } from '../_shared/http.ts'
import type { RpcResult } from './handler.ts'

export const DEFAULT_UNDO_WINDOW_DAYS = 7
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

/** Bảng riêng (không dùng RPC_ERRORS của resolve vì 55000 / P0002 khác nghĩa). Không trả message gốc. */
export const UNDO_ERRORS: Record<string, [number, string]> = {
  P0002: [404, 'not_found'],       // không có / không phải giao dịch AI / của user khác / đã hoàn tác
  '55000': [410, 'undo_expired'],
  '42501': [403, 'suspended'],
  '22023': [400, 'invalid_request'],
}

export interface UndoDeps {
  rpc: (fn: string, params: Record<string, unknown>) => PromiseLike<RpcResult>
  /** Cửa sổ hoàn tác (ngày); DB kẹp 1..30 và là nguồn sự thật. */
  undoWindowDays?: number
}

export async function handleUndoAi(user: string, b: Record<string, unknown>, d: UndoDeps): Promise<Response> {
  const json = (body: unknown, status: number) => jsonResponse(body, status, CORS)
  if (typeof b.transaction_id !== 'string' || !UUID_RE.test(b.transaction_id)) {
    return json({ error: 'invalid_request' }, 400)
  }
  const { data, error } = await d.rpc('undo_ai_resolution', {
    p_user: user, p_tx_id: b.transaction_id, p_window_days: d.undoWindowDays ?? DEFAULT_UNDO_WINDOW_DAYS,
  })
  if (error) {
    const [status, code] = UNDO_ERRORS[error.code ?? ''] ?? [500, 'internal_error']
    if (status === 500) console.error('undo_ai_resolution', error.code, error.message)
    return json({ error: code }, status)
  }
  return json({ refunded: data === true }, 200)
}

/**
 * action 'undo_ai_for_source': xoá thẻ/TK sắp xảy ra -> hoàn tác mọi giao dịch AI ghi còn trong cửa sổ của nguồn đó
 * (RPC undo_ai_for_source; delete_* của user không ghi được sổ cái). Body {card_id} HOẶC {account_id}. Trả {refunded: số credit}.
 */
export async function handleUndoAiForSource(user: string, b: Record<string, unknown>, d: UndoDeps): Promise<Response> {
  const json = (body: unknown, status: number) => jsonResponse(body, status, CORS)
  const ok = (v: unknown) => typeof v === 'string' && UUID_RE.test(v)
  const hasCard = b.card_id !== undefined && b.card_id !== null
  const hasAcct = b.account_id !== undefined && b.account_id !== null
  if (hasCard === hasAcct || (hasCard && !ok(b.card_id)) || (hasAcct && !ok(b.account_id))) {
    return json({ error: 'invalid_request' }, 400)
  }
  const { data, error } = await d.rpc('undo_ai_for_source', {
    p_user: user,
    p_card_id: hasCard ? b.card_id : null,
    p_account_id: hasAcct ? b.account_id : null,
    p_window_days: d.undoWindowDays ?? DEFAULT_UNDO_WINDOW_DAYS,
  })
  if (error) {
    const [status, code] = UNDO_ERRORS[error.code ?? ''] ?? [500, 'internal_error']
    if (status === 500) console.error('undo_ai_for_source', error.code, error.message)
    return json({ error: code }, status)
  }
  return json({ refunded: typeof data === 'number' ? data : 0 }, 200)
}
