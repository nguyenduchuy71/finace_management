// Kiểu dùng chung của tầng edge (handler / claim / report / apply). Logic thuần nằm ở ai-*.ts khác.

import type { SupabaseClient } from 'https://esm.sh/@supabase/supabase-js@2'
import type { AiConfig } from './ai-config.ts'
import type { AiVerdict, Refs } from './ai-types.ts'

export interface AiDeps {
  db: SupabaseClient
  cfg: AiConfig
  now: () => Date
  /** Tiêm để test không chạm bảng accounts/credit_cards. */
  resolveRefs: (db: SupabaseClient, verdict: AiVerdict, source: string | null, userId: string) => Promise<Refs | null>
}

/** Hàng `unparsed_messages` report cần (không bao giờ ra khỏi edge). */
export interface MessageRow {
  id: string
  user_id: string
  raw_text: string
  source: string | null
  received_at: string
  suggested_kind: string | null
  resolved: boolean
  kind: string | null
  ai_classified_at: string | null
}

export interface SettingsRow {
  user_id: string
  ai_classify_enabled: boolean
  ai_autowrite_enabled: boolean
  owner_names: string[] | null
  suspended_at: string | null
}

export type ApplyOutcome = 'applied' | 'skipped' | 'error'

export const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
