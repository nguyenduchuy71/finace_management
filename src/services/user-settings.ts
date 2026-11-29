import { supabase } from '@/lib/supabase'
import { toApiError } from './api-errors'
import { toISOOrNull } from './row-values'
import { UserSettingsSchema, type UserSettings } from '@/types/api-key'

interface UserSettingsRow {
  owner_names: string[] | null
  privacy_consent_at: string | null
  privacy_policy_version: string | null
  suspended_at: string | null
  ai_classify_enabled: boolean
  ai_autowrite_enabled: boolean
  ai_consent_at: string | null
}

const SETTINGS_COLUMNS =
  'owner_names, privacy_consent_at, privacy_policy_version, suspended_at, ai_classify_enabled, ai_autowrite_enabled, ai_consent_at'

function mapSettings(row: UserSettingsRow): UserSettings {
  return UserSettingsSchema.parse({
    ownerNames: row.owner_names ?? [],
    privacyConsentAt: toISOOrNull(row.privacy_consent_at),
    privacyPolicyVersion: row.privacy_policy_version,
    suspendedAt: toISOOrNull(row.suspended_at),
    aiClassifyEnabled: row.ai_classify_enabled,
    aiAutowriteEnabled: row.ai_autowrite_enabled,
    aiConsentAt: toISOOrNull(row.ai_consent_at),
  })
}

/**
 * id user của phiên hiện tại (đọc local, không gọi mạng). UPDATE `user_settings` BẮT BUỘC có WHERE: Supabase bật
 * pg-safeupdate cho request PostgREST, update không lọc bị từ chối `21000 UPDATE requires a WHERE clause`
 * (production 2026-11-29). RLS vẫn là lớp chặn ghi dòng của người khác.
 */
async function sessionUserId(): Promise<string> {
  const { data } = await supabase.auth.getSession()
  const id = data.session?.user.id
  if (!id) throw { code: 'unauthorized', message: 'Phiên đăng nhập đã hết, đăng nhập lại.' }
  return id
}

/** Dòng do trigger đăng ký tạo sẵn; RLS chỉ trả dòng của chính user. */
export async function getUserSettings(): Promise<UserSettings> {
  const { data, error } = await supabase
    .from('user_settings')
    .select(SETTINGS_COLUMNS)
    .single()
  if (error) throw toApiError(error)
  return mapSettings(data as UserSettingsRow)
}

/**
 * Tên chủ TK để edge function nhận diện chuyển nội bộ (thay env OWNER_NAMES cũ).
 * Chuẩn hoá: bỏ khoảng trắng thừa, bỏ trùng (không phân biệt hoa thường), bỏ rỗng.
 */
export function normalizeOwnerNames(names: string[]): string[] {
  const seen = new Set<string>()
  const out: string[] = []
  for (const raw of names) {
    const name = raw.trim().replace(/\s+/g, ' ')
    const key = name.toLocaleUpperCase('vi')
    if (name && !seen.has(key)) { seen.add(key); out.push(name) }
  }
  return out
}

export async function updateOwnerNames(names: string[]): Promise<string[]> {
  const ownerNames = normalizeOwnerNames(names)
  const userId = await sessionUserId()
  const { data, error } = await supabase
    .from('user_settings')
    .update({ owner_names: ownerNames })
    .eq('user_id', userId)
    .select('owner_names')
    .single()
  if (error) throw toApiError(error, { '23514': 'Tối đa 10 tên chủ tài khoản.' })
  return (data as { owner_names: string[] }).owner_names
}

/**
 * Bật/tắt AI phân loại hộp tin. Chỉ gửi 2 cờ (DB chỉ grant update 2 cột này; `ai_consent_at` do trigger đặt,
 * tắt cờ cha trigger tự tắt cờ con) rồi trả bản ghi đọc lại để UI thấy đúng trạng thái cuối.
 */
export async function updateAiPreferences(prefs: { classify: boolean; autowrite: boolean }): Promise<UserSettings> {
  const userId = await sessionUserId()
  const { data, error } = await supabase
    .from('user_settings')
    .update({ ai_classify_enabled: prefs.classify, ai_autowrite_enabled: prefs.autowrite })
    .eq('user_id', userId)
    .select(SETTINGS_COLUMNS)
    .single()
  if (error) throw toApiError(error, { '23514': 'Bật AI phân loại trước khi cho phép tự ghi.' })
  return mapSettings(data as UserSettingsRow)
}
