import { describe, it, expect } from 'vitest'
import type { CreditCard, CreditCardTransaction } from '@/types/creditCard'
import type { SpendTarget } from '@/types/spend-target'
import { mockCreditCards } from '@/test/fixtures/creditCards'
import {
  computeTargetProgress, suggestCashbackReceipt, buildCardChecklist, summarizeChecklist, CASHBACK_SUGGEST_WINDOW_DAYS,
} from './spend-target-progress'
import { targetPeriod, previousTargetPeriod } from './spend-target-period'

// Thẻ sao kê ngày 15: kỳ hiện tại 16/02..15/03/2026 (mốc 2026-02-15T17:00Z .. 2026-03-15T17:00Z)
const card: CreditCard = { ...mockCreditCards[0], id: 'c1', statementDate: 15 }
const NOW = '2026-03-01T03:00:00Z'
const period = targetPeriod(card, NOW)
const prev = previousTargetPeriod(card, NOW)

let seq = 0
function tx(p: Partial<CreditCardTransaction>): CreditCardTransaction {
  return {
    id: `t${++seq}`, cardId: 'c1', amount: -100_000, description: '', merchantName: 'M',
    type: 'purchase', status: 'posted', transactionDate: '2026-02-20T03:00:00.000Z', kind: 'normal', ...p,
  }
}
function target(p: Partial<SpendTarget>): SpendTarget {
  return { id: `g${++seq}`, cardId: 'c1', label: 'Mục tiêu', targetAmount: 300_000, minTxCount: null, mccs: ['5812'], note: null, sort: 0, ...p }
}

describe('computeTargetProgress', () => {
  it('cộng GD chi đúng MCC trong kỳ, còn thiếu = mục tiêu - chi', () => {
    const r = computeTargetProgress(target({}), period, [tx({ mcc: '5812' }), tx({ mcc: '5812', amount: -50_000 })], null)
    expect(r).toMatchObject({ auto: true, spend: 150_000, count: 2, remaining: 150_000, status: 'pending' })
  })

  it('đủ số tiền -> done, remaining không âm', () => {
    const r = computeTargetProgress(target({}), period, [tx({ mcc: '5812', amount: -400_000 })], null)
    expect(r).toMatchObject({ status: 'done', remaining: 0 })
  })

  it('không đếm: MCC khác, chưa có MCC, thu, internal_transfer, cashback, thẻ khác', () => {
    const txs = [
      tx({ mcc: '5411' }), tx({}), tx({ mcc: '5812', amount: 200_000 }),
      tx({ mcc: '5812', kind: 'internal_transfer' }), tx({ mcc: '5812', kind: 'cashback' }), tx({ mcc: '5812', cardId: 'c2' }),
    ]
    expect(computeTargetProgress(target({}), period, txs, null)).toMatchObject({ spend: 0, count: 0 })
  })

  it('GD thiếu kind (dữ liệu cũ) vẫn đếm là chi thường', () => {
    expect(computeTargetProgress(target({}), period, [tx({ mcc: '5812', kind: undefined })], null).count).toBe(1)
  })

  it('biên kỳ: đúng startISO tính, đúng endISO không tính', () => {
    const txs = [tx({ mcc: '5812', transactionDate: period.startISO }), tx({ mcc: '5812', transactionDate: period.endISO })]
    expect(computeTargetProgress(target({}), period, txs, null).count).toBe(1)
  })

  it('chỉ số GD tối thiểu: đủ count là done, remaining null', () => {
    const t = target({ targetAmount: null, minTxCount: 2 })
    expect(computeTargetProgress(t, period, [tx({ mcc: '5812' })], null)).toMatchObject({ status: 'pending', remaining: null })
    expect(computeTargetProgress(t, period, [tx({ mcc: '5812' }), tx({ mcc: '5812' })], null).status).toBe('done')
  })

  it('cả số tiền lẫn số GD: phải đủ cả hai', () => {
    const t = target({ targetAmount: 100_000, minTxCount: 3 })
    expect(computeTargetProgress(t, period, [tx({ mcc: '5812', amount: -500_000 })], null).status).toBe('pending')
  })

  it('nhiều MCC: cộng mọi mã trong danh sách', () => {
    const r = computeTargetProgress(target({ mccs: ['5812', '5814'] }), period, [tx({ mcc: '5812' }), tx({ mcc: '5814' })], null)
    expect(r.count).toBe(2)
  })

  it('mục tiêu tay: luôn pending nếu không có override, không cộng chi', () => {
    const r = computeTargetProgress(target({ mccs: [] }), period, [tx({ mcc: '5812', amount: -999_000 })], null)
    expect(r).toMatchObject({ auto: false, status: 'pending', spend: 0 })
  })

  it('override thắng tính toán (done khi chưa đủ, skipped khi đã đủ)', () => {
    expect(computeTargetProgress(target({}), period, [], 'done').status).toBe('done')
    expect(computeTargetProgress(target({}), period, [tx({ mcc: '5812', amount: -900_000 })], 'skipped').status).toBe('skipped')
    expect(computeTargetProgress(target({ mccs: [] }), period, [], 'done').status).toBe('done')
  })
})

describe('suggestCashbackReceipt', () => {
  const cb = (p: Partial<CreditCardTransaction>) => tx({ kind: 'cashback', amount: 50_000, ...p })
  const end = Date.parse(prev.endISO)
  const at = (ms: number) => new Date(ms).toISOString()

  it('chọn GD hoàn tiền sớm nhất trong cửa sổ', () => {
    const a = cb({ transactionDate: at(end + 5 * 86_400_000) })
    const b = cb({ transactionDate: at(end + 2 * 86_400_000) })
    expect(suggestCashbackReceipt('c1', prev, [a, b], new Set())?.id).toBe(b.id)
  })

  it('biên cửa sổ: đúng prev.end tính, đúng +45 ngày không tính, trước prev.end không tính', () => {
    const inStart = cb({ transactionDate: prev.endISO })
    expect(suggestCashbackReceipt('c1', prev, [inStart], new Set())?.id).toBe(inStart.id)
    const atLimit = cb({ transactionDate: at(end + CASHBACK_SUGGEST_WINDOW_DAYS * 86_400_000) })
    const before = cb({ transactionDate: at(end - 1) })
    expect(suggestCashbackReceipt('c1', prev, [atLimit, before], new Set())).toBeNull()
  })

  it('bỏ GD đã gắn receipt, GD thẻ khác, GD không phải cashback, GD âm', () => {
    const used = cb({ transactionDate: prev.endISO })
    const txs = [used, cb({ cardId: 'c2' }), tx({ amount: 50_000, transactionDate: prev.endISO }), cb({ amount: -1 })]
    expect(suggestCashbackReceipt('c1', prev, txs, new Set([used.id]))).toBeNull()
  })
})

const RULES: ReadonlySet<string> = new Set(['c1', 'c2', 'c3'])

describe('buildCardChecklist', () => {
  const card2: CreditCard = { ...card, id: 'c2', statementDate: 3 } // kỳ đóng 03/03 -> hạn gần hơn
  const card3: CreditCard = { ...card, id: 'c3' }                    // không có mục tiêu

  it('bỏ thẻ không có mục tiêu; thẻ chưa xong trước, hạn gần trước; thẻ xong hết xuống cuối', () => {
    const t1 = target({ cardId: 'c1' })
    const t2 = target({ cardId: 'c2', mccs: [] })
    const t3done = target({ cardId: 'c1', mccs: [] })
    const list = buildCardChecklist({
      cardIdsWithRules: RULES,
      cards: [card, card2, card3], targets: [t1, t2, t3done], txs: [], receipts: [], nowISO: NOW,
      checks: [{ targetId: t3done.id, periodStart: period.key, status: 'done' }],
    })
    expect(list.map((c) => c.card.id)).toEqual(['c2', 'c1'])

    const settled = buildCardChecklist({
      cardIdsWithRules: RULES,
      cards: [card, card2], targets: [t1, t2], txs: [], receipts: [], nowISO: NOW,
      checks: [{ targetId: t2.id, periodStart: targetPeriod(card2, NOW).key, status: 'skipped' }],
    })
    expect(settled.map((c) => [c.card.id, c.settled])).toEqual([['c1', false], ['c2', true]])
  })

  it('override chỉ áp cho đúng khoá kỳ hiện tại', () => {
    const t = target({ mccs: [] })
    const list = buildCardChecklist({
      cardIdsWithRules: RULES,
      cards: [card], targets: [t], txs: [], receipts: [], nowISO: NOW,
      checks: [{ targetId: t.id, periodStart: prev.key, status: 'done' }],
    })
    expect(list[0].rows[0].status).toBe('pending')
  })

  it('dòng giữ thứ tự sort rồi nhãn', () => {
    const list = buildCardChecklist({
      cardIdsWithRules: RULES,
      cards: [card], txs: [], receipts: [], checks: [], nowISO: NOW,
      targets: [target({ label: 'B', sort: 1 }), target({ label: 'Z', sort: 0 }), target({ label: 'A', sort: 1 })],
    })
    expect(list[0].rows.map((r) => r.target.label)).toEqual(['Z', 'A', 'B'])
  })

  it('unassignedMccCount chỉ khi thẻ có mục tiêu MCC, chỉ GD chi thường trong kỳ', () => {
    const txs = [tx({}), tx({ mcc: '5812' }), tx({ kind: 'internal_transfer' }), tx({ transactionDate: prev.startISO })]
    const auto = buildCardChecklist({ cardIdsWithRules: RULES, cards: [card], targets: [target({})], txs, receipts: [], checks: [], nowISO: NOW })
    expect(auto[0].unassignedMccCount).toBe(1)
    const manual = buildCardChecklist({ cardIdsWithRules: RULES, cards: [card], targets: [target({ mccs: [] })], txs, receipts: [], checks: [], nowISO: NOW })
    expect(manual[0].unassignedMccCount).toBe(0)
  })

  it('hoàn tiền: có receipt -> không gợi ý, kèm GD của receipt; không receipt -> gợi ý', () => {
    const cbTx = tx({ kind: 'cashback', amount: 40_000, transactionDate: period.startISO })
    const withReceipt = buildCardChecklist({
      cardIdsWithRules: RULES,
      cards: [card], targets: [target({})], txs: [cbTx], checks: [], nowISO: NOW,
      receipts: [{ cardId: 'c1', periodStart: prev.key, transactionId: cbTx.id }],
    })
    expect(withReceipt[0].cashback).toMatchObject({ suggestion: null, receiptTx: { id: cbTx.id } })
    const none = buildCardChecklist({ cardIdsWithRules: RULES, cards: [card], targets: [target({})], txs: [cbTx], checks: [], receipts: [], nowISO: NOW })
    expect(none[0].cashback).toMatchObject({ receipt: null, suggestion: { id: cbTx.id } })
  })

  it('GD đã gắn receipt kỳ khác (kỳ trước nữa) không được gợi ý lại', () => {
    const cbTx = tx({ kind: 'cashback', amount: 40_000, transactionDate: period.startISO })
    const list = buildCardChecklist({
      cardIdsWithRules: RULES,
      cards: [card], targets: [target({})], txs: [cbTx], checks: [], nowISO: NOW,
      receipts: [{ cardId: 'c1', periodStart: '2025-12-16', transactionId: cbTx.id }],
    })
    expect(list[0].cashback?.suggestion).toBeNull()
  })

  it('thẻ chưa có rule hoàn tiền -> cashback null (không có gì để chờ nhận)', () => {
    const cbTx = tx({ kind: 'cashback', amount: 40_000, transactionDate: period.startISO })
    const list = buildCardChecklist({
      cardIdsWithRules: new Set(['c2']), cards: [card], targets: [target({})], txs: [cbTx], checks: [], receipts: [], nowISO: NOW,
    })
    expect(list[0].cashback).toBeNull()
  })
})

describe('summarizeChecklist', () => {
  it('Không cà không tính vào tổng; mục còn ≤ 3 ngày chỉ đếm mục chưa xong; thẻ chưa nhận hoàn tiền', () => {
    const near: CreditCard = { ...card, id: 'c2', statementDate: 3 } // còn ~3 ngày
    const t1 = target({ cardId: 'c1', mccs: [] })
    const t2 = target({ cardId: 'c1', mccs: [] })
    const t3 = target({ cardId: 'c2', mccs: [] })
    const t4 = target({ cardId: 'c2', mccs: [] })
    const list = buildCardChecklist({
      cardIdsWithRules: RULES,
      cards: [card, near], targets: [t1, t2, t3, t4], txs: [], nowISO: NOW,
      checks: [
        { targetId: t1.id, periodStart: period.key, status: 'done' },
        { targetId: t2.id, periodStart: period.key, status: 'skipped' },
      ],
      receipts: [{ cardId: 'c1', periodStart: prev.key, transactionId: null }],
    })
    expect(summarizeChecklist(list)).toEqual({ done: 1, total: 3, dueSoon: 2, cashbackPending: 1 })
    const noRules = buildCardChecklist({
      cardIdsWithRules: new Set(), cards: [card, near], targets: [t1, t3], txs: [], checks: [], receipts: [], nowISO: NOW,
    })
    expect(summarizeChecklist(noRules).cashbackPending).toBe(0)
  })
})
