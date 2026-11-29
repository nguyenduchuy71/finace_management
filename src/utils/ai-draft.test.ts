import { describe, it, expect } from 'vitest'
import { draftToForm, draftToResolve, isDraftConfirmable } from './ai-draft'
import type { AiDraft } from '@/types/unparsed'

const DRAFT: AiDraft = {
  kind: 'internal_transfer', amount: -79000, transactionDate: '2026-10-20T17:32:00+07:00',
  accountId: 'acc-1', merchantName: 'Circle K', description: 'Circle K', category: 'Ăn uống',
  failedGuards: ['autowrite_disabled', 'refs'],
}

describe('draftToResolve', () => {
  it('chỉ giữ trường của p_tx; kind đi riêng, KHÔNG lọt failedGuards / kind vào tx', () => {
    const { kind, tx } = draftToResolve(DRAFT)
    expect(kind).toBe('internal_transfer')
    expect(tx).toEqual({
      amount: -79000, transactionDate: '2026-10-20T17:32:00+07:00', description: 'Circle K',
      merchantName: 'Circle K', category: 'Ăn uống', accountId: 'acc-1', cardId: undefined,
    })
    expect(Object.keys(tx)).not.toContain('failedGuards')
    expect(Object.keys(tx)).not.toContain('kind')
  })
})

describe('isDraftConfirmable', () => {
  it('đúng một nguồn tiền mới xác nhận 1 chạm', () => {
    expect(isDraftConfirmable(DRAFT)).toBe(true)
    expect(isDraftConfirmable({ ...DRAFT, accountId: undefined })).toBe(false)
    expect(isDraftConfirmable({ ...DRAFT, cardId: 'c1' })).toBe(false)
  })
})

describe('draftToForm', () => {
  it('điền sẵn form theo giờ VN, chiều theo dấu', () => {
    expect(draftToForm(DRAFT)).toEqual({
      kind: 'internal_transfer', source: 'account:acc-1', direction: 'expense', amount: '79000',
      localDateTime: '2026-10-20T17:32', description: 'Circle K',
    })
    expect(draftToForm({ ...DRAFT, accountId: undefined, amount: 5000 })).toMatchObject({ source: '', direction: 'income' })
  })
})
