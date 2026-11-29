import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'

vi.mock('@/lib/supabase', () => ({ supabase: { functions: { invoke: vi.fn() } } }))

import { supabase } from '@/lib/supabase'
import { mapAiDraft, resolveUnparsed } from './unparsed-messages'

const invoke = vi.mocked(supabase.functions.invoke)
type InvokeResult = Awaited<ReturnType<typeof supabase.functions.invoke>>

/** Mô phỏng `functions.invoke` khi function trả HTTP lỗi: FunctionsHttpError mang Response ở `context`. */
function httpError(status: number, body: unknown): InvokeResult {
  const error = Object.assign(new Error('Edge Function returned a non-2xx status code'), {
    name: 'FunctionsHttpError',
    context: new Response(JSON.stringify(body), { status }),
  })
  return { data: null, error } as unknown as InvokeResult
}
const ok = (data: unknown) => ({ data, error: null }) as unknown as InvokeResult

const TX_ID = '11111111-1111-4111-8111-111111111111'
const TX = { amount: -5000, transactionDate: '2026-10-30T10:00:00+07:00', accountId: 'acc-1' }

beforeEach(() => {
  invoke.mockReset()
  vi.spyOn(console, 'error').mockImplementation(() => {})
})
afterEach(() => vi.restoreAllMocks())

describe('resolveUnparsed (qua edge function resolve-unparsed)', () => {
  it('gửi message_id / kind / tx snake_case, trả transaction_id', async () => {
    invoke.mockResolvedValue(ok({ transaction_id: TX_ID }))
    expect(await resolveUnparsed('m1', 'normal', TX)).toBe(TX_ID)
    expect(invoke).toHaveBeenCalledWith('resolve-unparsed', { body: {
      message_id: 'm1', kind: 'normal',
      tx: { amount: -5000, transaction_date: '2026-10-30T10:00:00+07:00', description: null, merchant_name: null, category: null, account_id: 'acc-1', card_id: null },
    } })
  })

  it('gửi category khi có (nháp AI)', async () => {
    invoke.mockResolvedValue(ok({ transaction_id: TX_ID }))
    await resolveUnparsed('m1', 'normal', { ...TX, category: 'Ăn uống' })
    expect(invoke.mock.calls[0][1]).toMatchObject({ body: { tx: { category: 'Ăn uống' } } })
  })

  it('card_reminder / promo: tx null, trả null', async () => {
    invoke.mockResolvedValue(ok({ transaction_id: null }))
    expect(await resolveUnparsed('m2', 'promo')).toBeNull()
    expect(invoke).toHaveBeenCalledWith('resolve-unparsed', { body: { message_id: 'm2', kind: 'promo', tx: null } })
  })

  it('hết credit (402) -> ApiError insufficient_credit với thông điệp nạp thêm', async () => {
    invoke.mockResolvedValue(httpError(402, { error: 'insufficient_credit' }))
    await expect(resolveUnparsed('m1', 'normal', TX)).rejects.toMatchObject({
      code: 'insufficient_credit', message: 'Hết credit — nạp thêm để phân loại.',
    })
  })

  it('khoá / không thấy / đã xử lý / TK bị xoá: mỗi mã có thông điệp riêng', async () => {
    for (const [code, text] of [
      ['suspended', 'khoá'], ['not_found', 'Không tìm thấy'], ['invalid_request', 'đã được xử lý'], ['account_gone', 'vừa bị xoá'],
    ] as const) {
      invoke.mockResolvedValue(httpError(400, { error: code }))
      await expect(resolveUnparsed('m1', 'normal', TX)).rejects.toMatchObject({ code, message: expect.stringContaining(text) })
    }
  })

  it('body lỗi không đọc được / invoke throw (mất mạng) -> internal_error thông điệp chung', async () => {
    invoke.mockResolvedValue({ data: null, error: new Error('x') } as unknown as InvokeResult)
    await expect(resolveUnparsed('m1', 'promo')).rejects.toMatchObject({ code: 'internal_error' })
    invoke.mockRejectedValue(new Error('network'))
    await expect(resolveUnparsed('m1', 'promo')).rejects.toMatchObject({ code: 'internal_error' })
  })

  it('response sai hình dạng -> invalid_response (không hiện ZodError)', async () => {
    invoke.mockResolvedValue(ok({ transaction_id: 'not-a-uuid' }))
    await expect(resolveUnparsed('m1', 'normal', TX)).rejects.toMatchObject({ code: 'invalid_response' })
  })
})

describe('mapAiDraft (ai_draft jsonb -> AiDraft)', () => {
  const RAW = {
    kind: 'normal', amount: -79000, transaction_date: '2026-10-20T17:32:00+07:00',
    account_id: '22222222-2222-4222-8222-222222222222', merchant_name: 'Circle K', category: 'Ăn uống',
    failed_guards: ['autowrite_disabled'], would_autowrite: true,
  }

  it('snake_case -> camelCase, bỏ would_autowrite', () => {
    expect(mapAiDraft(RAW)).toEqual({
      kind: 'normal', amount: -79000, transactionDate: '2026-10-20T17:32:00+07:00',
      accountId: '22222222-2222-4222-8222-222222222222', merchantName: 'Circle K', category: 'Ăn uống',
      failedGuards: ['autowrite_disabled'],
    })
  })

  it('null / thiếu -> null', () => {
    expect(mapAiDraft(null)).toBeNull()
    expect(mapAiDraft(undefined)).toBeNull()
  })

  it('nháp hỏng (amount 0, kind lạ, ngày thiếu offset) -> null, không ném', () => {
    expect(mapAiDraft({ ...RAW, amount: 0 })).toBeNull()
    expect(mapAiDraft({ ...RAW, kind: 'cashback' })).toBeNull()
    expect(mapAiDraft({ ...RAW, transaction_date: '2026-10-20T17:32:00' })).toBeNull()
  })

  it('category lạ chỉ bị bỏ, phần còn lại của nháp vẫn dùng được', () => {
    const d = mapAiDraft({ ...RAW, category: 'Linh tinh' })
    expect(d).toMatchObject({ amount: -79000, accountId: '22222222-2222-4222-8222-222222222222' })
    expect(d?.category).toBeUndefined()
  })
})
