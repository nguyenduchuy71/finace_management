import { describe, it, expect } from 'vitest'
import { targetPeriod, previousTargetPeriod } from './spend-target-period'

const cycle = (statementDate: number) => ({ statementDate, targetPeriod: 'statement_cycle' as const })
const month = { statementDate: 15, targetPeriod: 'calendar_month' as const }

describe('targetPeriod — statement_cycle', () => {
  it('trùng computeCurrentCycle, khoá = ngày VN đầu kỳ', () => {
    // 20/02/2026 10:00 VN, sao kê ngày 15 -> kỳ 16/02..15/03
    const p = targetPeriod(cycle(15), '2026-02-20T03:00:00Z')
    expect(p.startISO).toBe('2026-02-15T17:00:00.000Z')
    expect(p.endISO).toBe('2026-03-15T17:00:00.000Z')
    expect(p.key).toBe('2026-02-16')
  })

  it('đúng ngày sao kê (23:30 VN) vẫn thuộc kỳ đang đóng; 00:00 VN hôm sau sang kỳ mới', () => {
    expect(targetPeriod(cycle(15), '2026-03-15T16:30:00Z').key).toBe('2026-02-16')
    expect(targetPeriod(cycle(15), '2026-03-15T17:00:00Z').key).toBe('2026-03-16')
  })

  it('sao kê ngày 31 bị kẹp ở tháng 2 (28/02)', () => {
    const p = targetPeriod(cycle(31), '2026-02-27T03:00:00Z')
    expect(p.key).toBe('2026-02-01')
    expect(p.endISO).toBe('2026-02-28T17:00:00.000Z') // hết ngày 28/02 VN
  })

  it('daysUntilClose làm tròn lên', () => {
    expect(targetPeriod(cycle(15), '2026-03-14T17:00:00Z').daysUntilClose).toBe(1)
    expect(targetPeriod(cycle(15), '2026-03-14T16:59:00Z').daysUntilClose).toBe(2)
  })
})

describe('targetPeriod — calendar_month', () => {
  it('tháng dương lịch theo giờ VN', () => {
    const p = targetPeriod(month, '2026-04-10T03:00:00Z')
    expect(p.startISO).toBe('2026-03-31T17:00:00.000Z')
    expect(p.endISO).toBe('2026-04-30T17:00:00.000Z')
    expect(p.key).toBe('2026-04-01')
  })

  it('23:30 VN ngày cuối tháng vẫn là tháng đó; 00:00 VN hôm sau sang tháng mới', () => {
    expect(targetPeriod(month, '2026-04-30T16:30:00Z').key).toBe('2026-04-01')
    expect(targetPeriod(month, '2026-04-30T17:00:00Z').key).toBe('2026-05-01')
  })

  it('00:30 VN 1/1 thuộc tháng 1 năm mới dù UTC còn năm cũ', () => {
    const p = targetPeriod(month, '2026-12-31T17:30:00Z')
    expect(p.key).toBe('2027-01-01')
    expect(p.endISO).toBe('2027-01-31T17:00:00.000Z')
  })

  it('31/12 thuộc tháng 12, kết thúc ở 00:00 VN 1/1', () => {
    const p = targetPeriod(month, '2026-12-31T10:00:00Z')
    expect(p.key).toBe('2026-12-01')
    expect(p.endISO).toBe('2026-12-31T17:00:00.000Z')
    expect(p.daysUntilClose).toBe(1)
  })
})

describe('previousTargetPeriod', () => {
  it('kỳ sao kê trước, kết thúc đúng mốc đầu kỳ hiện tại', () => {
    const now = '2026-02-20T03:00:00Z'
    const prev = previousTargetPeriod(cycle(15), now)
    expect(prev.key).toBe('2026-01-16')
    expect(prev.endISO).toBe(targetPeriod(cycle(15), now).startISO)
    expect(prev.daysUntilClose).toBeLessThanOrEqual(0)
  })

  it('tháng trước qua ranh giới năm', () => {
    const prev = previousTargetPeriod(month, '2027-01-05T03:00:00Z')
    expect(prev.key).toBe('2026-12-01')
    expect(prev.endISO).toBe('2026-12-31T17:00:00.000Z')
  })
})
