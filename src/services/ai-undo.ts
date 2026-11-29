import { z } from 'zod'
import { supabase } from '@/lib/supabase'
import { readFunctionErrorCode } from './api-errors'
import type { ApiError } from '@/types/api'

const UNDO_ERRORS: Record<string, string> = {
  not_found: 'Không tìm thấy giao dịch AI để hoàn tác (có thể đã hoàn tác trước đó).',
  undo_expired: 'Đã quá thời hạn hoàn tác giao dịch do AI ghi.',
  suspended: 'Tài khoản đang bị khoá, không hoàn tác được.',
  unauthorized: 'Phiên đăng nhập đã hết hạn. Vui lòng đăng nhập lại.',
}

async function toUndoError(error: unknown): Promise<ApiError> {
  const code = await readFunctionErrorCode(error)
  console.error('[resolve-unparsed undo_ai]', code)
  return { code, message: UNDO_ERRORS[code] ?? 'Đã có lỗi xảy ra. Vui lòng thử lại.' }
}

/**
 * Hoàn tác giao dịch do AI ghi qua edge function `resolve-unparsed` (action `undo_ai`): xoá giao dịch,
 * hoàn 1 credit, tin quay lại hộp (không còn nháp). Quyền + cửa sổ thời gian do server quyết định.
 * Trả `refunded` (false = đã hoàn trước đó, không cộng lần 2).
 */
export async function undoAiTransaction(transactionId: string): Promise<boolean> {
  let res: { data: unknown; error: unknown }
  try {
    res = await supabase.functions.invoke('resolve-unparsed', {
      body: { action: 'undo_ai', transaction_id: transactionId },
    })
  } catch (e) {
    throw await toUndoError(e)
  }
  if (res.error) throw await toUndoError(res.error)
  const parsed = z.object({ refunded: z.boolean() }).safeParse(res.data)
  if (!parsed.success) {
    console.error('[undo_ai] invalid response', parsed.error.issues)
    throw { code: 'invalid_response', message: 'Phản hồi không đúng định dạng. Vui lòng thử lại.' } satisfies ApiError
  }
  return parsed.data.refunded
}

/** Nguồn bị xoá: đúng một trong thẻ / tài khoản. */
export type AiUndoSource = { cardId: string } | { accountId: string }

/**
 * Trước khi xoá thẻ / TK: hoàn tác mọi giao dịch AI ghi còn trong cửa sổ của nguồn đó (hoàn 1 credit mỗi giao dịch,
 * tin quay lại hộp). delete_* của user không ghi được sổ cái nên phải đi qua edge function. Trả số credit đã hoàn.
 */
export async function undoAiForSource(source: AiUndoSource): Promise<number> {
  let res: { data: unknown; error: unknown }
  try {
    res = await supabase.functions.invoke('resolve-unparsed', {
      body: {
        action: 'undo_ai_for_source',
        ...('cardId' in source ? { card_id: source.cardId } : { account_id: source.accountId }),
      },
    })
  } catch (e) {
    throw await toUndoError(e)
  }
  if (res.error) throw await toUndoError(res.error)
  const parsed = z.object({ refunded: z.number().int().min(0) }).safeParse(res.data)
  if (!parsed.success) {
    console.error('[undo_ai_for_source] invalid response', parsed.error.issues)
    throw { code: 'invalid_response', message: 'Phản hồi không đúng định dạng. Vui lòng thử lại.' } satisfies ApiError
  }
  return parsed.data.refunded
}
