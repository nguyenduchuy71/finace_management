import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { listSpendTargets, saveSpendTarget, deleteSpendTarget } from './spend-targets'
import {
  listTargetChecks, setTargetCheck, listCashbackReceipts, setCashbackReceipt, clearCashbackReceipt,
} from './spend-target-period-state'

// Builder PostgREST giả (cùng kiểu credits.test.ts): RLS / ràng buộc thật phủ ở supabase/tests/card-spend-targets-rls.sql.
const db = vi.hoisted(() => {
  const state: { data: unknown; error: unknown } = { data: null, error: null }
  const q: Record<string, unknown> = {}
  for (const m of ['select', 'order', 'eq', 'in', 'gte', 'insert', 'update', 'upsert', 'delete']) q[m] = vi.fn(() => q)
  q.then = (resolve: (v: unknown) => unknown, reject?: (e: unknown) => unknown) =>
    Promise.resolve({ data: state.data, error: state.error }).then(resolve, reject)
  return { state, q, from: vi.fn(() => q) }
})
vi.mock('@/lib/supabase', () => ({ supabase: { from: db.from } }))

const ROW = {
  id: 'g1', card_id: 'c1', label: 'Ăn uống', target_amount: '3000000', min_tx_count: null,
  mccs: ['5812', '5814'], note: null, sort: 0,
}
const VALUES = { label: 'Ăn uống', targetAmount: 3_000_000, minTxCount: null, mccs: ['5812'], note: null }

beforeEach(() => {
  vi.clearAllMocks()
  db.state.data = null
  db.state.error = null
  vi.spyOn(console, 'error').mockImplementation(() => {})
})
afterEach(() => vi.restoreAllMocks())

describe('spend-targets', () => {
  it('list: map snake_case -> camelCase, bigint chuỗi -> số', async () => {
    db.state.data = [ROW]
    expect(await listSpendTargets()).toEqual([{
      id: 'g1', cardId: 'c1', label: 'Ăn uống', targetAmount: 3_000_000, minTxCount: null,
      mccs: ['5812', '5814'], note: null, sort: 0,
    }])
    expect(db.from).toHaveBeenCalledWith('card_spend_targets')
  })

  it('list: MCC sai định dạng (dữ liệu hỏng) bị Zod chặn', async () => {
    db.state.data = [{ ...ROW, mccs: ['581'] }]
    await expect(listSpendTargets()).rejects.toBeTruthy()
  })

  it('tạo: insert kèm card_id, KHÔNG gửi user_id', async () => {
    db.state.data = [ROW]
    await saveSpendTarget('c1', null, VALUES)
    expect(db.q.insert).toHaveBeenCalledWith({
      label: 'Ăn uống', target_amount: 3_000_000, min_tx_count: null, mccs: ['5812'], note: null, card_id: 'c1',
    })
    expect(db.q.update).not.toHaveBeenCalled()
  })

  it('sửa: update theo id, không đổi card_id', async () => {
    db.state.data = [ROW]
    await saveSpendTarget('c1', 'g1', VALUES)
    expect(db.q.update).toHaveBeenCalledWith(expect.not.objectContaining({ card_id: expect.anything() }))
    expect(db.q.eq).toHaveBeenCalledWith('id', 'g1')
  })

  it('sửa 0 dòng (RLS lọc) -> NOT_FOUND, không "lưu thành công"', async () => {
    db.state.data = []
    await expect(saveSpendTarget('c1', 'g1', VALUES)).rejects.toMatchObject({ code: 'NOT_FOUND' })
  })

  it('42501 khi ghi -> thông điệp riêng', async () => {
    db.state.error = { code: '42501', message: 'new row violates row-level security policy' }
    await expect(saveSpendTarget('c1', null, VALUES)).rejects.toEqual({ code: '42501', message: 'Không lưu được mục tiêu cho thẻ này.' })
  })

  it('xoá 0 dòng -> NOT_FOUND', async () => {
    db.state.data = []
    await expect(deleteSpendTarget('g1')).rejects.toMatchObject({ code: 'NOT_FOUND' })
  })
})

describe('spend-target-period-state', () => {
  it('listTargetChecks: không khoá kỳ -> [] không gọi mạng', async () => {
    expect(await listTargetChecks([])).toEqual([])
    expect(db.from).not.toHaveBeenCalled()
  })

  it('listTargetChecks: lọc theo khoá kỳ, map đúng', async () => {
    db.state.data = [{ target_id: 'g1', period_start: '2026-02-16', status: 'done' }]
    expect(await listTargetChecks(['2026-02-16'])).toEqual([{ targetId: 'g1', periodStart: '2026-02-16', status: 'done' }])
    expect(db.q.in).toHaveBeenCalledWith('period_start', ['2026-02-16'])
  })

  it('setTargetCheck: status -> upsert onConflict (target_id, period_start)', async () => {
    await setTargetCheck('g1', '2026-02-16', 'skipped')
    expect(db.q.upsert).toHaveBeenCalledWith(
      expect.objectContaining({ target_id: 'g1', period_start: '2026-02-16', status: 'skipped' }),
      { onConflict: 'target_id,period_start' },
    )
  })

  it('setTargetCheck: null -> xoá override', async () => {
    await setTargetCheck('g1', '2026-02-16', null)
    expect(db.q.delete).toHaveBeenCalled()
    expect(db.q.eq).toHaveBeenCalledWith('target_id', 'g1')
    expect(db.q.eq).toHaveBeenCalledWith('period_start', '2026-02-16')
    expect(db.q.upsert).not.toHaveBeenCalled()
  })

  it('listCashbackReceipts: từ kỳ since trở đi', async () => {
    db.state.data = [{ card_id: 'c1', period_start: '2026-01-16', transaction_id: null }]
    expect(await listCashbackReceipts('2025-12-01')).toEqual([{ cardId: 'c1', periodStart: '2026-01-16', transactionId: null }])
    expect(db.q.gte).toHaveBeenCalledWith('period_start', '2025-12-01')
  })

  it('setCashbackReceipt: upsert onConflict (card_id, period_start) kèm GD', async () => {
    await setCashbackReceipt('c1', '2026-01-16', 't9')
    expect(db.q.upsert).toHaveBeenCalledWith(
      expect.objectContaining({ card_id: 'c1', period_start: '2026-01-16', transaction_id: 't9' }),
      { onConflict: 'card_id,period_start' },
    )
  })

  it('setCashbackReceipt: 23505 (GD đã gắn kỳ khác) -> thông điệp tiếng Việt', async () => {
    db.state.error = { code: '23505', message: 'duplicate key value violates unique constraint "card_cashback_receipts_tx_key"' }
    await expect(setCashbackReceipt('c1', '2026-01-16', 't9')).rejects.toEqual({
      code: '23505', message: 'Khoản hoàn tiền này đã được xác nhận cho kỳ khác.',
    })
  })

  it('clearCashbackReceipt: xoá theo thẻ + kỳ', async () => {
    await clearCashbackReceipt('c1', '2026-01-16')
    expect(db.from).toHaveBeenCalledWith('card_cashback_receipts')
    expect(db.q.delete).toHaveBeenCalled()
    expect(db.q.eq).toHaveBeenCalledWith('card_id', 'c1')
  })
})
