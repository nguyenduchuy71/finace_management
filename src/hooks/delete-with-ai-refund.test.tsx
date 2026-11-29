import { describe, it, expect, vi, beforeEach } from 'vitest'
import { renderHook, waitFor, act } from '@testing-library/react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import React from 'react'

vi.mock('sonner', () => ({ toast: { success: vi.fn(), warning: vi.fn(), error: vi.fn() } }))
vi.mock('@/services/credit-card-mutations', () => ({
  createCreditCard: vi.fn(), updateCreditCard: vi.fn(), deleteCreditCard: vi.fn(), countCardTransactions: vi.fn(),
}))
vi.mock('@/services/account-mutations', () => ({
  createAccount: vi.fn(), updateAccount: vi.fn(), deleteAccount: vi.fn(), countAccountTransactions: vi.fn(),
}))
vi.mock('@/services/accounts', () => ({ getUnlinkedCount: vi.fn().mockResolvedValue(0) }))
vi.mock('@/services/ai-undo', () => ({ undoAiForSource: vi.fn(), undoAiTransaction: vi.fn() }))

import { toast } from 'sonner'
import { undoAiForSource } from '@/services/ai-undo'
import { deleteCreditCard } from '@/services/credit-card-mutations'
import { deleteAccount } from '@/services/account-mutations'
import { useDeleteCreditCard } from './useCreditCardMutations'
import { useDeleteAccount } from './useAccountMutations'

function setup<T>(useHook: () => T) {
  const client = new QueryClient({ defaultOptions: { mutations: { retry: false } } })
  const spy = vi.spyOn(client, 'invalidateQueries')
  const wrapper = ({ children }: { children: React.ReactNode }) =>
    React.createElement(QueryClientProvider, { client }, children)
  const hook = renderHook(useHook, { wrapper })
  const keys = () => spy.mock.calls.map(([f]) => (f as { queryKey: unknown[] }).queryKey[0])
  return { hook, keys }
}

beforeEach(() => {
  vi.clearAllMocks()
  vi.mocked(deleteCreditCard).mockResolvedValue(4)
  vi.mocked(deleteAccount).mockResolvedValue(2)
})

describe.each([
  ['thẻ', () => useDeleteCreditCard(), { cardId: 'c1' }, deleteCreditCard, 'Đã xoá thẻ và 4 giao dịch'],
  ['tài khoản', () => useDeleteAccount(), { accountId: 'a1' }, deleteAccount, 'Đã xoá tài khoản và 2 giao dịch'],
] as const)('xoá %s kèm hoàn credit AI', (_n, hookFn, source, del, successMsg) => {
  const run = (h: unknown) => (h as { mutateAsync: (id: string) => Promise<unknown> }).mutateAsync(Object.values(source)[0])

  it('hoàn tác AI TRƯỚC khi xoá; N > 0 -> toast "Đã hoàn N credit" + tải lại credit & hộp tin', async () => {
    const order: string[] = []
    vi.mocked(undoAiForSource).mockImplementation(async () => { order.push('undo'); return 2 })
    vi.mocked(del as (id: string) => Promise<number>).mockImplementation(async () => { order.push('delete'); return 4 })
    const { hook, keys } = setup(hookFn as () => never)
    await act(async () => { await run(hook.result.current) })
    expect(order).toEqual(['undo', 'delete'])
    expect(undoAiForSource).toHaveBeenCalledWith(source)
    await waitFor(() => expect(keys()).toEqual(expect.arrayContaining(['credits', 'unparsedMessages'])))
    expect(vi.mocked(toast.success).mock.calls[0][0]).toContain('Đã hoàn 2 credit')
  })

  it('N = 0 -> không nhắc hoàn credit, không tải lại credit', async () => {
    vi.mocked(undoAiForSource).mockResolvedValue(0)
    const { hook, keys } = setup(hookFn as () => never)
    await act(async () => { await run(hook.result.current) })
    expect(toast.success).toHaveBeenCalledWith(expect.stringMatching(/^Đã xoá/))
    expect(vi.mocked(toast.success).mock.calls[0][0]).not.toContain('hoàn')
    expect(keys()).not.toContain('credits')
    void successMsg
  })

  it('hoàn tác lỗi -> KHÔNG xoá, toast lỗi, mutation reject', async () => {
    vi.mocked(undoAiForSource).mockRejectedValue({ code: 'suspended', message: 'Tài khoản đang bị khoá, không hoàn tác được.' })
    const { hook } = setup(hookFn as () => never)
    await act(async () => { await expect(run(hook.result.current)).rejects.toMatchObject({ code: 'suspended' }) })
    expect(del).not.toHaveBeenCalled()
    expect(toast.error).toHaveBeenCalledWith('Tài khoản đang bị khoá, không hoàn tác được.')
    expect(toast.success).not.toHaveBeenCalled()
  })
})
