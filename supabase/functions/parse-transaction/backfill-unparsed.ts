// Chạy lại các tin CHƯA xử lý trong unparsed_messages qua parser + bộ phân loại hiện tại.
// Chạy tay (không deploy), dùng service_role — bỏ qua RLS, nên CHỈ chạy từ máy dev.
//
//   set -a; source .env; set +a      # VITE_SUPABASE_URL + SUPABASE_SERVICE_ROLE_KEY (+ OWNER_NAMES)
//   docker run --rm --network host --entrypoint deno \
//     -e VITE_SUPABASE_URL -e SUPABASE_SERVICE_ROLE_KEY -e OWNER_NAMES \
//     -v "$PWD/supabase/functions/parse-transaction:/app" -w /app denoland/deno:2.1.4 \
//     run --allow-net --allow-env backfill-unparsed.ts            # dry-run: chỉ in thống kê
//     ... backfill-unparsed.ts --apply                            # ghi thật
//
// Với mỗi tin resolved = false:
//   - parse được VÀ resolve được TK/thẻ -> tạo giao dịch (ngày theo received_at nếu tin
//     không ghi ngày), đánh dấu resolved + kind + transaction_id.
//   - parse được nhưng CHƯA có TK/thẻ khớp -> giữ trong hộp, suggested_kind = 'transaction'
//     (ghi giao dịch mồ côi thì dashboard đếm mà danh sách không hiện). Tạo TK rồi chạy lại.
//   - không parse được -> cập nhật suggested_kind khi đổi (giữ gợi ý AI, xem backfill-suggested-kind.ts).
// Bỏ qua tin no_credit. Chạy song song với web an toàn (lostRace -> xoá + hoàn credit qua discard_backfilled_tx).
// Ghi qua RPC ingest_transaction nên TRỪ 1 credit; hết credit thì tin giữ nguyên (stats.noCredit). Chạy lại an toàn:
// tin resolved bị bỏ qua; giao dịch cùng raw_text đã tồn tại thì liên kết thay vì insert lần 2.

import { createClient } from 'npm:@supabase/supabase-js@2.115.0'
import { normalizeInput } from './helpers.ts'
import { parseOwnerNames } from './internal-transfer.ts'
import { classifyUnparsed, type SuggestedKind } from './classify-unparsed.ts'
import { nextSuggestedKind } from './backfill-suggested-kind.ts'
import { PROMO_RETENTION_DAYS } from './unparsed-retention.ts'
import { ingestParsed } from './credit-ingest.ts'
import { parseNotification, resolveRefs } from './ingest.ts'

const url = Deno.env.get('VITE_SUPABASE_URL') ?? Deno.env.get('SUPABASE_URL')
const key = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')
if (!url || !key) {
  console.error('Thiếu VITE_SUPABASE_URL / SUPABASE_SERVICE_ROLE_KEY')
  Deno.exit(1)
}
const apply = Deno.args.includes('--apply')
const owners = parseOwnerNames(Deno.env.get('OWNER_NAMES'))
const db = createClient(url, key, { auth: { persistSession: false } })

type Row = {
  id: string; user_id: string; raw_text: string; received_at: string
  suggested_kind: SuggestedKind | null; ai_suggested: boolean
}

const { data: rows, error } = await db
  .from('unparsed_messages')
  .select('id, user_id, raw_text, received_at, suggested_kind, ai_suggested')
  .eq('resolved', false)
  .or('reason.is.null,reason.neq.no_credit') // tin treo chờ nạp credit: replay lo, không đụng (giữ reason NULL)
  .order('received_at')
if (error) throw error

const stats = {
  total: rows.length, inserted: 0, linkedExisting: 0, lostRace: 0, duplicateKept: 0, waitingAccount: 0, noCredit: 0,
  reclassified: {} as Record<string, number>,
  // "cũ->mới": số tin đổi suggested_kind (nhánh chưa parse); promoPurgeable = tin promo (sau backfill) quá hạn giữ, bị xoá ở lần nhận tin kế tiếp
  transitions: {} as Record<string, number>, keptAiSuggestion: 0, promoPurgeable: 0,
}
const purgeBefore = Date.now() - PROMO_RETENTION_DAYS * 86_400_000
const waiting: string[] = []

for (const r of rows as Row[]) {
  const text = normalizeInput(r.raw_text)
  const outcome = parseNotification(text, owners, Date.parse(r.received_at))

  if (outcome.status !== 'parsed') {
    const kind = classifyUnparsed(text)
    stats.reclassified[kind] = (stats.reclassified[kind] ?? 0) + 1
    const next = nextSuggestedKind({ current: r.suggested_kind, aiSuggested: r.ai_suggested }, kind)
    if ((next ?? r.suggested_kind) === 'promo' && Date.parse(r.received_at) < purgeBefore) stats.promoPurgeable++
    if (next === null) {
      if (r.ai_suggested && kind !== r.suggested_kind) stats.keptAiSuggestion++
      continue
    }
    const key = `${r.suggested_kind ?? 'null'}->${next}`
    stats.transitions[key] = (stats.transitions[key] ?? 0) + 1
    if (apply) await update(r.id, { suggested_kind: next })
    continue
  }

  const tx = outcome.tx
  const refs = await resolveRefs(db, tx, r.user_id)
  if (!refs.account_id && !refs.card_id) {
    stats.waitingAccount++
    waiting.push(`${tx.bank_name} ${tx.source_type} …${tx.account_ref ?? '?'}`)
    if (apply) await update(r.id, { suggested_kind: 'transaction' })
    continue
  }

  const existing = await findExisting(r.user_id, tx.raw_text)
  // Cùng nội dung đã là giao dịch của TIN KHÁC: có thể là thông báo gửi lặp, có thể là 2 giao
  // dịch thật giống hệt (MoMo không có giờ). Không đoán — để user quyết trong hộp tin.
  if (existing === 'linked_elsewhere') {
    stats.duplicateKept++
    if (apply) await update(r.id, { suggested_kind: 'transaction' })
    continue
  }
  if (!apply) {
    if (existing) stats.linkedExisting++
    else stats.inserted++
    continue
  }

  let inserted: string | null = null
  if (!existing) {
    const res = await ingestParsed(db, tx, refs, r.user_id, null)
    if (res.status === 'no_account') {
      // TK/thẻ vừa bị xoá: như nhánh "chưa có TK/thẻ" ở trên.
      stats.waitingAccount++
      continue
    }
    if (res.status !== 'inserted') {
      // Hết credit: ingest_transaction vừa tạo tin treo MỚI cho cùng nội dung — bỏ nó, tin gốc vẫn ở hộp.
      if (res.status === 'held') await removeHeldDuplicate(res.id)
      stats.noCredit++
      continue
    }
    inserted = res.id
  }
  let claimed: boolean
  try {
    claimed = await claimMessage(r.id, {
      resolved: true, kind: tx.kind ?? 'normal', transaction_id: existing ?? inserted, suggested_kind: 'transaction',
    })
  } catch (e) {
    // Update có thể ĐÃ commit dù client nhận lỗi (mạng/timeout) — xoá mù sẽ để lại tin "đã xử lý"
    // mà không còn giao dịch. Chỉ xoá khi tin chắc chắn không trỏ tới giao dịch vừa tạo.
    if (inserted) await removeIfUnlinked(r.id, inserted, r.user_id)
    throw e
  }
  // User xử lý tin này trên web trong lúc script chạy: giao dịch vừa tạo là thừa.
  if (!claimed) {
    if (inserted) await removeTransaction(inserted, r.user_id)
    stats.lostRace++
    continue
  }
  if (existing) stats.linkedExisting++
  else stats.inserted++
}

console.log(apply ? 'ĐÃ GHI' : 'DRY-RUN (thêm --apply để ghi)', JSON.stringify(stats, null, 2))
if (waiting.length) {
  const counts = waiting.reduce<Record<string, number>>((m, w) => ({ ...m, [w]: (m[w] ?? 0) + 1 }), {})
  console.log('Cần tạo TK/thẻ (bank_name khớp, số kết thúc bằng ref) rồi chạy lại:', counts)
}

async function update(id: string, patch: Record<string, unknown>) {
  const { error } = await db.from('unparsed_messages').update(patch).eq('id', id)
  if (error) throw error
}

/**
 * Đánh dấu tin CHỈ KHI còn chưa xử lý. Lọc `resolved = false` thay vì update theo id: tin
 * đã được user xử lý thì 0 dòng (trigger guard_unparsed_update không chạy) -> trả false.
 */
async function claimMessage(id: string, patch: Record<string, unknown>): Promise<boolean> {
  const { data, error } = await db
    .from('unparsed_messages').update(patch).eq('id', id).eq('resolved', false).select('id')
  if (error) throw error
  return data.length > 0
}

/**
 * Xoá giao dịch vừa tạo VÀ hoàn 1 credit nếu nó đã bị trừ — một RPC = một transaction (discard_backfilled_tx).
 * Trước đây xoá rồi mới hoàn ở 2 lệnh: hoàn lỗi thì lần chạy sau thấy giao dịch đã mất, không hoàn nữa (user mất 1 credit).
 * Chạy lại an toàn: hoàn idempotent theo (refund, id giao dịch); user unlimited không có dòng usage -> không hoàn.
 */
async function removeTransaction(id: string, userId: string) {
  const { error } = await db.rpc('discard_backfilled_tx', { p_user: userId, p_tx_id: id })
  if (error) throw error
}

async function removeHeldDuplicate(id: string) {
  const { error } = await db.from('unparsed_messages').delete().eq('id', id)
  if (error) throw error
}

async function removeIfUnlinked(msgId: string, txId: string, userId: string) {
  const { data, error } = await db.from('unparsed_messages').select('transaction_id').eq('id', msgId).single()
  if (error) throw error
  if (data.transaction_id !== txId) await removeTransaction(txId, userId)
}

/**
 * Giao dịch cùng raw_text CHƯA gắn tin nào (lần chạy trước insert xong nhưng crash trước khi
 * đánh dấu tin) -> id để liên kết lại. Mọi giao dịch cùng nội dung đều đã gắn tin khác ->
 * 'linked_elsewhere' (gắn thêm sẽ vi phạm uq_unparsed_transaction). Không có -> null.
 */
async function findExisting(userId: string, rawText: string): Promise<string | 'linked_elsewhere' | null> {
  const { data: txs, error } = await db
    .from('transactions').select('id').eq('user_id', userId).eq('raw_text', rawText).limit(20)
  if (error) throw error
  if (txs.length === 0) return null
  const ids = txs.map((t) => t.id as string)
  const { data: links, error: linkErr } = await db
    .from('unparsed_messages').select('transaction_id').in('transaction_id', ids)
  if (linkErr) throw linkErr
  const linked = new Set(links.map((l) => l.transaction_id as string))
  return ids.find((id) => !linked.has(id)) ?? 'linked_elsewhere'
}
