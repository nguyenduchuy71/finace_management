// Áp dụng một Decision lên tin. Mọi ghi đi qua RPC có lease fencing (ai_apply_result / ai_resolve_unparsed):
// worker cũ / tin đã xử lý -> false/55000, không đổi gì. Không log nội dung.

import type { SupabaseClient } from 'https://esm.sh/@supabase/supabase-js@2'
import type { AiConfig } from './ai-config.ts'
import { AiDecisionAction, type AiDraft, type AiTx, type AiVerdict, type Decision, type SuggestedKind } from './ai-types.ts'
import type { ApplyOutcome, MessageRow } from './ai-worker-types.ts'

async function apply(db: SupabaseClient, jobId: string, msgId: string, patch: Record<string, unknown>, mode: string): Promise<ApplyOutcome> {
  const { data, error } = await db.rpc('ai_apply_result', { p_job_id: jobId, p_msg_id: msgId, p_patch: patch, p_mode: mode })
  if (error) { console.error('ai-worker apply', error.code); return 'error' }
  return data === true ? 'applied' : 'skipped'
}

/** 7 trường như resolve-unparsed (AiTx không có category). */
function txPayload(tx: { tx: AiTx }): Record<string, unknown> {
  const { amount, transaction_date, description, merchant_name, account_id, card_id } = tx.tx
  return Object.fromEntries(Object.entries({ amount, transaction_date, description, merchant_name, account_id, card_id })
    .filter(([, v]) => v !== undefined))
}

function draftOf(d: Extract<Decision, { action: AiDecisionAction.Draft }>['draft'], regexSuggested: string | null) {
  return {
    ai_kind: 'transaction',
    suggested_kind: 'transaction' as SuggestedKind,
    ai_suggested: regexSuggested !== 'transaction',
    ai_draft: d,
  }
}

export interface ApplyCtx { db: SupabaseClient; cfg: AiConfig; jobId: string; msg: MessageRow; verdict: AiVerdict }

export async function applyDecision(c: ApplyCtx, decision: Decision): Promise<ApplyOutcome> {
  const { db, jobId, msg, verdict } = c
  switch (decision.action) {
    case AiDecisionAction.Mark:
      return apply(db, jobId, msg.id, { ai_kind: 'unknown' }, 'final')
    case AiDecisionAction.Suggest:
      return apply(db, jobId, msg.id, {
        ai_kind: verdict.kind, suggested_kind: decision.suggestedKind, ai_suggested: decision.aiSuggested,
      }, 'final')
    case AiDecisionAction.Draft:
      return apply(db, jobId, msg.id, draftOf(decision.draft, msg.suggested_kind), 'final')
    case AiDecisionAction.Autowrite:
      return autowrite(c, decision)
  }
}

async function autowrite(c: ApplyCtx, d: Extract<Decision, { action: AiDecisionAction.Autowrite }>): Promise<ApplyOutcome> {
  const { db, cfg, jobId, msg } = c
  const draft: AiDraft = { ...d.tx, kind: d.kind, failed_guards: [], would_autowrite: true }
  // Cờ server là hàng rào cuối: tắt thì không bao giờ gọi RPC ghi, chỉ lưu nháp.
  if (!cfg.autowriteEnabled) {
    return apply(db, jobId, msg.id, draftOf({ ...draft, would_autowrite: true }, msg.suggested_kind), 'final')
  }
  // Lưu nháp trước (ai_resolve_unparsed đòi tin đã phân loại 'transaction'); lỗi ghi -> còn nháp để user bấm tay.
  const saved = await apply(db, jobId, msg.id, draftOf(draft, msg.suggested_kind), 'final')
  if (saved !== 'applied') return saved
  const { error } = await db.rpc('ai_resolve_unparsed', {
    p_user: msg.user_id, p_msg_id: msg.id, p_kind: d.kind, p_tx: txPayload(d), p_job_id: jobId,
  })
  if (!error) return 'applied'
  const code = error.code === '22003' ? 'insufficient_credit' : `rpc_${error.code ?? 'unknown'}`
  console.error('ai-worker autowrite', error.code)
  // Lùi về nháp, ghi lý do vào failed_guards (mã, không nội dung).
  const amended = await apply(db, jobId, msg.id, { ai_draft: { ...draft, failed_guards: [code], would_autowrite: false } }, 'amend')
  return amended === 'applied' ? 'applied' : 'error' // amend bị từ chối: nháp còn would_autowrite=true, không báo là đã xử lý
}
