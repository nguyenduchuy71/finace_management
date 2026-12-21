import { z } from 'zod'
import { MccSchema } from './creditCard'
import { moneyAmountField } from './form-fields'
import { MAX_TARGET_MCCS, type SpendTarget, type SpendTargetInput } from './spend-target'

/** Ô nhập của form mục tiêu (chuỗi đúng như ô nhập; `mccs` là danh sách chip). */
export interface SpendTargetFormInput {
  label: string
  targetAmount: string
  minTxCount: string
  mccs: string[]
  note: string
}

export const EMPTY_SPEND_TARGET_FORM: SpendTargetFormInput = {
  label: '', targetAmount: '', minTxCount: '', mccs: [], note: '',
}

export const AMOUNT_OR_COUNT_REQUIRED = 'Cần số tiền hoặc số giao dịch tối thiểu'

/** Để trống = không yêu cầu (null). "0" là lỗi: DB cấm 0, dễ hiểu nhầm thành "không cần chi". */
const optionalAmountField = z.string().trim().transform((s, ctx) => {
  if (s === '') return null
  const parsed = moneyAmountField('Số tiền').safeParse(s)
  if (!parsed.success) {
    ctx.addIssue({ code: 'custom', message: parsed.error.issues[0].message })
    return z.NEVER
  }
  if (parsed.data <= 0) {
    ctx.addIssue({ code: 'custom', message: 'Số tiền phải lớn hơn 0 (để trống nếu không yêu cầu)' })
    return z.NEVER
  }
  return parsed.data
})

const optionalCountField = z.string().trim()
  .refine((s) => s === '' || /^\d{1,3}$/.test(s), 'Số giao dịch phải là số nguyên')
  .transform((s) => (s === '' ? null : Number(s)))
  .refine((n) => n === null || (n >= 1 && n <= 100), 'Số giao dịch từ 1 đến 100')

export const SpendTargetFormSchema = z.object({
  label: z.string().trim().min(1, 'Nhập tên mục tiêu').max(120, 'Tối đa 120 ký tự'),
  targetAmount: optionalAmountField,
  minTxCount: optionalCountField,
  mccs: z.array(MccSchema).max(MAX_TARGET_MCCS, `Tối đa ${MAX_TARGET_MCCS} MCC`),
  note: z.string().trim().max(500, 'Ghi chú tối đa 500 ký tự').transform((s) => s || null),
}).superRefine((v, ctx) => {
  if (v.targetAmount === null && v.minTxCount === null) {
    ctx.addIssue({ code: 'custom', path: ['targetAmount'], message: AMOUNT_OR_COUNT_REQUIRED })
  }
})

export type SpendTargetFormErrors = Partial<Record<keyof SpendTargetFormInput, string>>

export function targetToFormInput(t: SpendTarget): SpendTargetFormInput {
  return {
    label: t.label,
    targetAmount: t.targetAmount !== null ? String(t.targetAmount) : '',
    minTxCount: t.minTxCount !== null ? String(t.minTxCount) : '',
    mccs: [...t.mccs],
    note: t.note ?? '',
  }
}

/** Kiểm form: trả giá trị đã chuẩn hoá hoặc lỗi theo từng ô (lỗi đầu tiên của mỗi ô). */
export function validateSpendTargetForm(
  input: SpendTargetFormInput,
): { ok: true; values: SpendTargetInput } | { ok: false; errors: SpendTargetFormErrors } {
  const parsed = SpendTargetFormSchema.safeParse(input)
  if (parsed.success) return { ok: true, values: parsed.data }
  const errors: SpendTargetFormErrors = {}
  for (const issue of parsed.error.issues) {
    const key = issue.path[0] as keyof SpendTargetFormInput
    errors[key] ??= issue.message
  }
  return { ok: false, errors }
}
