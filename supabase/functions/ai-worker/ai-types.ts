// Kiểu dùng chung của ai-worker (logic thuần). Field của AiDraft/AiTx là snake_case như `p_tx`
// của resolve_unparsed_charged để phase 6 (web) và phase 3 (edge) dùng lại không đổi tên.

import type { SuggestedKind } from '../parse-transaction/classify-unparsed.ts'

export type { SuggestedKind }

/** Khớp CHECK của ai_classify_jobs.status. */
export enum JobStatus {
  InProgress = 'in_progress',
  Done = 'done',
  Expired = 'expired',
}

export enum AiDirection {
  In = 'in',
  Out = 'out',
}

export enum AiDecisionAction {
  Mark = 'mark', // unknown: chỉ ghi ai_kind
  Suggest = 'suggest', // promo / card_reminder: đổi suggested_kind
  Draft = 'draft', // transaction: nháp 1 chạm
  Autowrite = 'autowrite', // transaction: qua mọi hàng rào
}

export enum AiGuard {
  Amount = 'amount',
  Date = 'date',
  Refs = 'refs',
  Promo = 'promo',
  UserAutowriteOff = 'user_autowrite_off',
  AutowriteDisabled = 'autowrite_disabled',
}

/** Kết quả model, đã validate (ai-verdict.ts). `amount` luôn DƯƠNG, dấu do code ghép. */
export interface AiVerdict {
  kind: SuggestedKind
  direction: AiDirection | null
  amount: number | null
  date: string | null // YYYY-MM-DD
  last4: string | null
  merchant: string | null
}

export type AiTxKind = 'normal' | 'internal_transfer'

/** Phần `p_tx` của resolve_unparsed_charged (trường vắng = bỏ khỏi object). */
export interface AiTx {
  amount: number // có dấu: dương thu, âm chi
  transaction_date: string // ISO có offset
  description?: string
  merchant_name?: string
  account_id?: string
  card_id?: string
}

/** Lưu ở unparsed_messages.ai_draft. Phase 6: bỏ kind/failed_guards/would_autowrite khi dựng p_tx. */
export interface AiDraft extends AiTx {
  kind: AiTxKind
  failed_guards: AiGuard[]
  would_autowrite: boolean // chỉ trượt autowrite_disabled — để đo precision trước khi bật
}

export type Decision =
  | { action: AiDecisionAction.Mark }
  | { action: AiDecisionAction.Suggest; suggestedKind: SuggestedKind; aiSuggested: boolean }
  | { action: AiDecisionAction.Draft; draft: AiDraft }
  | { action: AiDecisionAction.Autowrite; kind: AiTxKind; tx: AiTx }

export type Refs = { account_id?: string; card_id?: string }
