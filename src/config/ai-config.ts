/**
 * Cửa sổ Hoàn tác giao dịch do AI ghi (ngày) — CHỈ để ẩn/hiện nút. Server (`AI_UNDO_WINDOW_DAYS` của
 * edge function, DB kẹp 1..30) là nguồn sự thật: quá hạn thì trả 410 `undo_expired`.
 */
const DEFAULT_UNDO_WINDOW_DAYS = 7

function parseDays(raw: string | undefined): number {
  const n = Number(raw?.trim())
  return Number.isInteger(n) && n >= 1 && n <= 30 ? n : DEFAULT_UNDO_WINDOW_DAYS
}

export const AI_UNDO_WINDOW_DAYS: number = parseDays(import.meta.env.VITE_AI_UNDO_WINDOW_DAYS)

/** Giao dịch AI ghi lúc `aiResolvedAtISO` còn trong cửa sổ Hoàn tác tại `now`? */
export function isWithinAiUndoWindow(aiResolvedAtISO: string, now: number = Date.now(), days = AI_UNDO_WINDOW_DAYS): boolean {
  return now - new Date(aiResolvedAtISO).getTime() < days * 86_400_000
}
