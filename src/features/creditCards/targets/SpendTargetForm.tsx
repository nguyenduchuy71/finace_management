import { X } from 'lucide-react'
import { FormField } from '@/components/form/FormField'
import { describedBy } from '@/components/form/form-aria'
import { useFormBinding } from '@/components/form/useFormBinding'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Textarea } from '@/components/ui/textarea'
import { useSaveSpendTarget } from '@/hooks/useSpendTargets'
import { getErrorMessage } from '@/services/api-errors'
import { MAX_TARGET_MCCS, type SpendTarget } from '@/types/spend-target'
import {
  EMPTY_SPEND_TARGET_FORM, targetToFormInput, validateSpendTargetForm,
  type SpendTargetFormErrors, type SpendTargetFormInput,
} from '@/types/spend-target-form'
import { formatMcc } from '@/utils/mcc'
import { MccPicker } from '../MccPicker'

const FIELD_ID = {
  label: 'target-label', targetAmount: 'target-amount', minTxCount: 'target-count', mccs: 'target-mcc', note: 'target-note',
} as const satisfies Record<keyof SpendTargetFormInput, string>

interface SpendTargetFormProps {
  cardId: string
  /** Có mục tiêu = sửa, không có = thêm mới. */
  target: SpendTarget | null
  onDone: () => void
  setBusy: (busy: boolean) => void
}

export function SpendTargetForm({ cardId, target, onDone, setBusy }: SpendTargetFormProps) {
  const { form, errors, setErrors, submitError, setSubmitError, set, field } =
    useFormBinding<SpendTargetFormInput, SpendTargetFormErrors>(target ? targetToFormInput(target) : EMPTY_SPEND_TARGET_FORM)
  const save = useSaveSpendTarget(cardId)
  const mccFull = form.mccs.length >= MAX_TARGET_MCCS

  function addMcc(code: string) {
    if (!code || form.mccs.includes(code) || mccFull) return
    set('mccs', [...form.mccs, code])
  }

  async function onSubmit(e: React.FormEvent) {
    e.preventDefault()
    if (save.isPending) return
    setSubmitError(null)
    const result = validateSpendTargetForm(form)
    if (!result.ok) return setErrors(result.errors)
    setErrors({})
    setBusy(true)
    try {
      await save.mutateAsync({ id: target?.id ?? null, values: result.values })
      onDone()
    } catch (err) {
      setSubmitError(getErrorMessage(err, 'Không lưu được mục tiêu. Vui lòng thử lại.'))
    } finally {
      setBusy(false)
    }
  }

  return (
    <form onSubmit={onSubmit} noValidate className="space-y-4">
      <FormField id={FIELD_ID.label} label="Tên mục tiêu" error={errors.label}>
        <Input {...field('label', FIELD_ID.label)} placeholder="Ăn uống 3 triệu" maxLength={120} />
      </FormField>
      <div className="grid gap-4 sm:grid-cols-2">
        <FormField
          id={FIELD_ID.targetAmount} label="Số tiền cần chi / kỳ (đ)" error={errors.targetAmount}
          hint="Để trống nếu chỉ cần số giao dịch"
        >
          <Input {...field('targetAmount', FIELD_ID.targetAmount)} inputMode="numeric" placeholder="3.000.000" />
        </FormField>
        <FormField
          id={FIELD_ID.minTxCount} label="Số giao dịch tối thiểu" error={errors.minTxCount}
          hint="Để trống nếu không yêu cầu"
        >
          <Input {...field('minTxCount', FIELD_ID.minTxCount)} inputMode="numeric" placeholder="5" />
        </FormField>
      </div>

      <FormField
        id={FIELD_ID.mccs} label="MCC (tuỳ chọn)" error={errors.mccs}
        hint={`Có MCC: app tự cộng chi tiêu theo MCC đã gán. Không có: bạn tự đánh dấu. Tối đa ${MAX_TARGET_MCCS} mã.`}
      >
        <MccPicker
          id={FIELD_ID.mccs} value="" noneLabel={mccFull ? `Đã đủ ${MAX_TARGET_MCCS} MCC` : 'Thêm MCC…'}
          disabledCodes={new Set(['', ...form.mccs])}
          aria-invalid={errors.mccs ? true : undefined}
          aria-describedby={describedBy(FIELD_ID.mccs, Boolean(errors.mccs))}
          onChange={addMcc} className="h-9 w-full text-sm"
        />
      </FormField>
      {form.mccs.length > 0 && (
        <ul aria-label="MCC đã chọn" className="flex flex-wrap gap-1.5">
          {form.mccs.map((m) => (
            <li key={m} className="inline-flex items-center gap-1 rounded-full bg-muted py-0.5 pl-2.5 pr-0.5 text-xs">
              {formatMcc(m)}
              <Button
                type="button" size="icon" variant="ghost" className="h-7 w-7 rounded-full"
                aria-label={`Bỏ MCC ${m}`} onClick={() => set('mccs', form.mccs.filter((x) => x !== m))}
              ><X className="h-3.5 w-3.5" /></Button>
            </li>
          ))}
        </ul>
      )}

      <FormField id={FIELD_ID.note} label="Ghi chú" error={errors.note}>
        <Textarea
          {...field('note', FIELD_ID.note)} onChange={(e) => set('note', e.target.value)} rows={2} maxLength={500}
          placeholder="Điều kiện kèm theo, ví dụ: cà ngày thứ 6"
        />
      </FormField>

      {submitError && <p role="alert" className="text-sm text-destructive">{submitError}</p>}

      <div className="flex justify-end gap-2">
        <Button type="button" variant="outline" onClick={onDone} disabled={save.isPending}>Huỷ</Button>
        <Button type="submit" disabled={save.isPending}>
          {save.isPending ? 'Đang lưu…' : target ? 'Lưu mục tiêu' : 'Thêm mục tiêu'}
        </Button>
      </div>
    </form>
  )
}
