import { supabase } from '@/lib/supabase'
import { SpendTargetSchema, type SpendTarget, type SpendTargetInput } from '@/types/spend-target'
import { toApiError, requireAffected } from './api-errors'
import { toInt } from './row-values'

interface SpendTargetRow {
  id: string
  card_id: string
  label: string
  target_amount: number | string | null
  min_tx_count: number | null
  mccs: string[] | null
  note: string | null
  sort: number
}

const COLUMNS = 'id, card_id, label, target_amount, min_tx_count, mccs, note, sort'

const TARGET_NOT_FOUND = 'Không tìm thấy mục tiêu (đã bị xoá hoặc không thuộc về bạn).'
// 42501 khi ghi: RLS chặn vì thẻ không thuộc user (hoặc tài khoản bị khoá).
const WRITE_ERRORS: Record<string, string> = { '42501': 'Không lưu được mục tiêu cho thẻ này.' }

export function mapSpendTarget(row: SpendTargetRow): SpendTarget {
  return SpendTargetSchema.parse({
    id: row.id,
    cardId: row.card_id,
    label: row.label,
    targetAmount: row.target_amount === null ? null : toInt(row.target_amount),
    minTxCount: row.min_tx_count,
    mccs: row.mccs ?? [],
    note: row.note,
    sort: row.sort,
  })
}

/** Mọi mục tiêu của user (RLS giới hạn), theo thẻ rồi thứ tự. Ít dòng (~vài chục) nên lấy hết một lần. */
export async function listSpendTargets(): Promise<SpendTarget[]> {
  const { data, error } = await supabase
    .from('card_spend_targets')
    .select(COLUMNS)
    .order('sort')
    .order('created_at')
  if (error) throw toApiError(error)
  return ((data ?? []) as SpendTargetRow[]).map(mapSpendTarget)
}

/**
 * Tạo (`id = null`) hoặc sửa mục tiêu của thẻ. Không gửi `user_id`: cột có default auth.uid() và RLS
 * kiểm thẻ thuộc user. Sửa 0 dòng (đã xoá / của người khác / không thuộc thẻ này) -> NOT_FOUND thay vì "lưu thành công".
 */
export async function saveSpendTarget(cardId: string, id: string | null, values: SpendTargetInput): Promise<SpendTarget> {
  const row = {
    label: values.label,
    target_amount: values.targetAmount,
    min_tx_count: values.minTxCount,
    mccs: values.mccs,
    note: values.note,
  }
  const query = id
    ? supabase.from('card_spend_targets').update(row).eq('id', id).eq('card_id', cardId).select(COLUMNS)
    : supabase.from('card_spend_targets').insert({ ...row, card_id: cardId }).select(COLUMNS)
  const { data, error } = await query
  if (error) throw toApiError(error, WRITE_ERRORS)
  requireAffected(data, TARGET_NOT_FOUND)
  return mapSpendTarget((data as SpendTargetRow[])[0])
}

/** Xoá mục tiêu (trạng thái mọi kỳ xoá theo cascade). */
export async function deleteSpendTarget(id: string): Promise<void> {
  const { data, error } = await supabase
    .from('card_spend_targets')
    .delete()
    .eq('id', id)
    .select('id')
  if (error) throw toApiError(error)
  requireAffected(data, TARGET_NOT_FOUND)
}
