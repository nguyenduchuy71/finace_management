import { useSetTargetCheck } from '@/hooks/useTargetPeriodState'
import type { CardChecklist } from '@/utils/spend-target-progress'
import { TargetProgressRow } from './TargetProgressRow'

/** Danh sách mục tiêu của một thẻ trong kỳ; đổi trạng thái ghi override cho đúng khoá kỳ. */
export function TargetRows({ entry }: { entry: CardChecklist }) {
  const setCheck = useSetTargetCheck()
  return (
    <ul className="space-y-2">
      {entry.rows.map((row) => (
        <TargetProgressRow
          key={row.target.id} progress={row}
          disabled={setCheck.isPending && setCheck.variables?.targetId === row.target.id}
          onChangeStatus={(status) => setCheck.mutate({ targetId: row.target.id, periodStart: entry.period.key, status })}
        />
      ))}
    </ul>
  )
}
