import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'

vi.mock('@/lib/supabase', () => ({ supabase: { functions: { invoke: vi.fn() } } }))

import { supabase } from '@/lib/supabase'
import { undoAiForSource, undoAiTransaction } from './ai-undo'

const invoke = vi.mocked(supabase.functions.invoke)
type R = Awaited<ReturnType<typeof supabase.functions.invoke>>
const ok = (data: unknown) => ({ data, error: null }) as unknown as R
const httpError = (status: number, body: unknown) => ({
  data: null,
  error: Object.assign(new Error('non-2xx'), { name: 'FunctionsHttpError', context: new Response(JSON.stringify(body), { status }) }),
}) as unknown as R

beforeEach(() => {
  invoke.mockReset()
  vi.spyOn(console, 'error').mockImplementation(() => {})
})
afterEach(() => vi.restoreAllMocks())

describe('undoAiTransaction', () => {
  it('gọi resolve-unparsed với action undo_ai + transaction_id, trả refunded', async () => {
    invoke.mockResolvedValue(ok({ refunded: true }))
    expect(await undoAiTransaction('tx-1')).toBe(true)
    expect(invoke).toHaveBeenCalledWith('resolve-unparsed', { body: { action: 'undo_ai', transaction_id: 'tx-1' } })
    invoke.mockResolvedValue(ok({ refunded: false }))
    expect(await undoAiTransaction('tx-1')).toBe(false)
  })

  it.each([
    [404, 'not_found', /Không tìm thấy giao dịch AI/],
    [410, 'undo_expired', /quá thời hạn/],
    [403, 'suspended', /bị khoá/],
    [401, 'unauthorized', /đăng nhập/],
  ])('HTTP %i -> ApiError %s với thông điệp riêng', async (status, code, msg) => {
    invoke.mockResolvedValue(httpError(status, { error: code }))
    await expect(undoAiTransaction('tx-1')).rejects.toMatchObject({ code, message: expect.stringMatching(msg) })
  })

  it('mã lạ / invoke throw -> internal_error chung; response sai hình dạng -> invalid_response', async () => {
    invoke.mockResolvedValue(httpError(500, { error: 'boom' }))
    await expect(undoAiTransaction('tx-1')).rejects.toMatchObject({ code: 'boom', message: 'Đã có lỗi xảy ra. Vui lòng thử lại.' })
    invoke.mockRejectedValue(new TypeError('network'))
    await expect(undoAiTransaction('tx-1')).rejects.toMatchObject({ code: 'internal_error' })
    invoke.mockResolvedValue(ok({ refunded: 'yes' }))
    await expect(undoAiTransaction('tx-1')).rejects.toMatchObject({ code: 'invalid_response' })
  })
})

describe('undoAiForSource', () => {
  it('thẻ / TK -> body snake_case đúng một khoá, trả số credit hoàn', async () => {
    invoke.mockResolvedValue(ok({ refunded: 3 }))
    expect(await undoAiForSource({ cardId: 'c1' })).toBe(3)
    expect(invoke).toHaveBeenLastCalledWith('resolve-unparsed', { body: { action: 'undo_ai_for_source', card_id: 'c1' } })
    await undoAiForSource({ accountId: 'a1' })
    expect(invoke).toHaveBeenLastCalledWith('resolve-unparsed', { body: { action: 'undo_ai_for_source', account_id: 'a1' } })
  })

  it('lỗi 403 / response sai hình dạng / gateway 401 -> ApiError, không trả số', async () => {
    invoke.mockResolvedValue(httpError(403, { error: 'suspended' }))
    await expect(undoAiForSource({ cardId: 'c1' })).rejects.toMatchObject({ code: 'suspended' })
    invoke.mockResolvedValue(ok({ refunded: true }))
    await expect(undoAiForSource({ cardId: 'c1' })).rejects.toMatchObject({ code: 'invalid_response' })
    invoke.mockResolvedValue(httpError(401, { code: 401, message: 'Invalid JWT' }))
    await expect(undoAiForSource({ cardId: 'c1' })).rejects.toMatchObject({ code: 'unauthorized', message: expect.stringMatching(/đăng nhập/) })
  })
})
