import { describe, it, expect } from 'vitest'
import { mapCreditCardTransaction, mapTransaction, type TransactionRow } from './mappers'

describe('mapCreditCardTransaction — mcc', () => {
  const row: TransactionRow = {
    id: 't1', bank_name: 'SHB', amount: -50000, currency: 'VND',
    transaction_date: '2026-08-05T03:00:00+00:00', description: 'GRAB', raw_text: null,
    created_at: '2026-08-05T03:00:00+00:00', user_id: 'u1', source_type: 'credit_card',
    account_ref: null, account_id: null, card_id: 'c1', merchant_name: 'GRAB',
    category: null, status: 'posted',
  }

  it('map mcc từ DB sang camelCase', () => {
    expect(mapCreditCardTransaction({ ...row, mcc: '4121' }).mcc).toBe('4121')
  })

  it('chưa phân loại (null hoặc thiếu cột) -> undefined, không phải chuỗi rỗng', () => {
    expect(mapCreditCardTransaction({ ...row, mcc: null }).mcc).toBeUndefined()
    expect(mapCreditCardTransaction(row).mcc).toBeUndefined()
  })

  it('MCC sai định dạng từ DB bị Zod chặn ở service boundary', () => {
    expect(() => mapCreditCardTransaction({ ...row, mcc: 'abc' })).toThrow()
  })
})

describe('category đọc từ DB', () => {
  const row: TransactionRow = {
    id: 't1', bank_name: 'SHB', amount: -50000, currency: 'VND',
    transaction_date: '2026-08-05T03:00:00+00:00', description: 'GRAB', raw_text: null,
    created_at: '2026-08-05T03:00:00+00:00', user_id: 'u1', source_type: 'credit_card',
    account_ref: null, account_id: 'a1', card_id: 'c1', merchant_name: 'GRAB',
    category: null, status: 'posted',
  }

  it('giá trị hợp lệ giữ nguyên', () => {
    expect(mapTransaction({ ...row, category: 'Ăn uống' }).category).toBe('Ăn uống')
    expect(mapCreditCardTransaction({ ...row, category: 'Hóa đơn' }).category).toBe('Hóa đơn')
  })

  it('chuỗi ngoài danh sách giữ nguyên (không ép về Khác), null -> undefined', () => {
    expect(mapTransaction({ ...row, category: 'food' }).category).toBe('food')
    expect(mapCreditCardTransaction({ ...row, category: '' }).category).toBe('')
    expect(mapTransaction(row).category).toBeUndefined()
  })
})

describe('aiResolvedAt — embed ai:unparsed_messages!transaction_id', () => {
  const row: TransactionRow = {
    id: 't1', bank_name: 'SHB', amount: -50000, currency: 'VND',
    transaction_date: '2026-08-05T03:00:00+00:00', description: 'GRAB', raw_text: null,
    created_at: '2026-08-05T03:00:00+00:00', user_id: 'u1', source_type: 'bank',
    account_ref: null, account_id: 'a1', card_id: 'c1', merchant_name: 'GRAB',
    category: null, status: 'posted',
  }
  const AT = '2026-11-29T01:00:00+00:00'

  it('mảng (hình dạng thật của PostgREST) -> ISO Z', () => {
    expect(mapTransaction({ ...row, ai: [{ ai_resolved_at: AT }] }).aiResolvedAt).toBe('2026-11-29T01:00:00.000Z')
    expect(mapCreditCardTransaction({ ...row, ai: [{ ai_resolved_at: AT }] }).aiResolvedAt).toBe('2026-11-29T01:00:00.000Z')
  })

  it('đối tượng đơn cũng được chấp nhận', () => {
    expect(mapTransaction({ ...row, ai: { ai_resolved_at: AT } }).aiResolvedAt).toBe('2026-11-29T01:00:00.000Z')
  })

  it('giao dịch thường: mảng rỗng / null / thiếu / tin phân loại tay (ai_resolved_at null) -> null', () => {
    expect(mapTransaction({ ...row, ai: [] }).aiResolvedAt).toBeNull()
    expect(mapTransaction({ ...row, ai: null }).aiResolvedAt).toBeNull()
    expect(mapTransaction(row).aiResolvedAt).toBeNull()
    expect(mapTransaction({ ...row, ai: [{ ai_resolved_at: null }] }).aiResolvedAt).toBeNull()
  })
})
