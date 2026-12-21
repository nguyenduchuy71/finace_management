import { describe, it, expect } from 'vitest'
import {
  validateSpendTargetForm, targetToFormInput, EMPTY_SPEND_TARGET_FORM, AMOUNT_OR_COUNT_REQUIRED,
} from './spend-target-form'

const form = (p: Partial<typeof EMPTY_SPEND_TARGET_FORM>) => ({ ...EMPTY_SPEND_TARGET_FORM, label: 'Ăn uống', ...p })

describe('validateSpendTargetForm', () => {
  it('chuẩn hoá: số tiền nhóm nghìn, ô trống -> null, nhãn trim', () => {
    expect(validateSpendTargetForm(form({ label: '  Ăn uống ', targetAmount: '3.000.000', mccs: ['5812'] }))).toEqual({
      ok: true, values: { label: 'Ăn uống', targetAmount: 3_000_000, minTxCount: null, mccs: ['5812'], note: null },
    })
  })

  it('chỉ số GD tối thiểu là hợp lệ', () => {
    expect(validateSpendTargetForm(form({ minTxCount: '5' }))).toMatchObject({ ok: true, values: { targetAmount: null, minTxCount: 5 } })
  })

  it('thiếu cả số tiền lẫn số GD -> lỗi ở ô số tiền', () => {
    expect(validateSpendTargetForm(form({}))).toEqual({ ok: false, errors: { targetAmount: AMOUNT_OR_COUNT_REQUIRED } })
  })

  it.each([
    [{ label: '   ', minTxCount: '1' }, 'label'],
    [{ targetAmount: '0' }, 'targetAmount'],
    [{ targetAmount: '1.5' }, 'targetAmount'],
    [{ minTxCount: '0' }, 'minTxCount'],
    [{ minTxCount: '101' }, 'minTxCount'],
    [{ minTxCount: '2,5' }, 'minTxCount'],
    [{ minTxCount: '1', mccs: Array.from({ length: 11 }, (_, i) => String(1000 + i)) }, 'mccs'],
    [{ minTxCount: '1', note: 'x'.repeat(501) }, 'note'],
  ])('%o -> lỗi ở %s', (patch, field) => {
    const r = validateSpendTargetForm(form(patch))
    expect(r.ok).toBe(false)
    expect(!r.ok && r.errors[field as keyof typeof r.errors]).toBeTruthy()
  })

  it('targetToFormInput khứ hồi', () => {
    const t = { id: 'g', cardId: 'c', label: 'A', targetAmount: null, minTxCount: 3, mccs: ['5411'], note: 'n', sort: 0 }
    expect(validateSpendTargetForm(targetToFormInput(t))).toEqual({
      ok: true, values: { label: 'A', targetAmount: null, minTxCount: 3, mccs: ['5411'], note: 'n' },
    })
  })
})
