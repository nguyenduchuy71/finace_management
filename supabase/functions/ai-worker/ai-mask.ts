// Che dữ liệu nhạy cảm TRƯỚC khi tin rời edge function (chạy ở `claim`; runner không thấy raw_text).
// Placeholder là hợp đồng với bộ eval PoC: [SO_DU] số dư/hạn mức · ****1234 số TK/thẻ (giữ 4 ký tự cuối,
// kể cả `x`) · [TEN] tên người · [SDT] số điện thoại · [OTP] mã OTP. GIỮ số tiền, ngày giờ, merchant.
// Input phải là NFC và ≤ 2000 ký tự (request.ts đã chặn). Regex đều neo / giới hạn độ dài.

import { normalizeOwnerNames } from '../parse-transaction/internal-transfer.ts'

// Nhãn số dư / hạn mức. Chỉ khớp khi số đứng ngay sau nhãn trên CÙNG dòng ("biến động số dư\n26/10"
// không bị nuốt ngày; "Số dư tài khoản của bạn vừa tăng 10.000 đ" là SỐ TIỀN — giữ).
const BALANCE_LABEL = [
  'Số dư hiện tại của tài khoản thanh toán là',
  'Số dư(?: khả dụng| cuối| hiện tại)?', 'So du', 'SD KHA DUNG', 'SD',
  'HM (?:con lai|khả dụng|kha dung)(?: tam tinh)?',
  'Hạn mức (?:khả dụng|còn lại)(?: tạm tính)?', 'Han muc (?:kha dung|con lai)',
].join('|')
const BALANCE = new RegExp(
  `(?<!động )(${BALANCE_LABEL})([ \\t]*:?[ \\t]*)(?:VND[ \\t]*)?[+-]?\\d[\\d.,]*(?:[ \\t]*(?:VND|VNĐ|đ))?`,
  'giu',
)

// Số TK/thẻ: ≥ 9 chữ số liền, hoặc chuỗi trộn số với x * • . (800xx0300, 4987**5858, 03xxx265).
// Lượng từ có TRẦN và điểm bắt đầu chỉ ở đầu dãy (lookbehind loại cả `.`) để chuỗi "1.2.3.4…" không gây backtracking bậc hai.
const ACCOUNT =
  /(?<!\d)\d{9,}(?!\d)|(?<![\w*•.])[\dxX*•.]{0,24}[xX*•.][\dxX*•.]{0,24}\d{3,4}(?!\d|[.,]\d)/gu

const OTP = /\b(OTP|mã xác thực|ma xac thuc|code)(\D{0,12})\d{4,8}\b/giu

// SĐT: +84… luôn che; dạng 0… chỉ che khi có nhãn điện thoại (số 10 chữ số bắt đầu 0 cũng có thể là
// số TK — che nhầm thành [SDT] làm mất 4 số cuối cần để khớp tài khoản).
const PHONE_INTL = /(?<!\d)\+84[ .]?\d{9,10}(?!\d)/g
const PHONE_LABELED =
  /((?:\bS?DT|\bSĐT|điện thoại|dien thoai|phone|\btel|liên hệ|lien he)[ \t]*:?[ \t]*)(?:\+84|0)[ .]?\d{9,10}(?!\d)/giu

// Tên người sau nhãn "từ / from / người chuyển|gửi" (≥ 2 từ viết hoa, ≤ 5 từ), và "ND: <tên> chuyển tiền".
const NAME_WORD = '\\p{Lu}[\\p{L}]{0,11}'
const NAME_RUN = `${NAME_WORD}(?:[ \\t]${NAME_WORD}){1,4}`
const NAME_AFTER_LABEL = new RegExp(
  `((?<![\\p{L}])(?:[Tt][uừ]|[Ff]rom|[Nn]g[uư][oờ]i (?:chuy[eể]n|g[uử]i))[ \\t]+)${NAME_RUN}`,
  'gu',
)
const NAME_IN_ND = new RegExp(
  `(\\bND[ \\t]*:?[ \\t]*(?:\\d{1,12}[-_])?)${NAME_RUN}(?=[ \\t]+(?:[Cc]huy[eể]n|CK\\b|[Gg]ui\\b|[Gg]ửi))`,
  'gu',
)

/** Giữ 4 ký tự cuối của token gốc (kể cả `x`), bỏ dấu chấm: 03xxx265 -> ****x265. */
function maskAccount(m: string): string {
  if (!/[xX*•]|\.{2,}/.test(m) && !/^\d{9,}$/.test(m)) return m // "1.500.000" và số thường: giữ
  const tail = m.replace(/[.]/g, '').slice(-4)
  return /\d{3}$/.test(tail) ? `****${tail}` : m
}

/** Chỉ che số dư / hạn mức — dùng riêng cho hàng rào số tiền (ai-guards.ts). */
export function maskBalance(text: string): string {
  return text.replace(BALANCE, '$1$2[SO_DU]')
}

/** Bỏ dấu + hạ chữ NHƯNG giữ độ dài (từng ký tự một) để chỉ số khớp trên bản gấp áp ngược lên bản gốc. */
function fold(s: string): string {
  let out = ''
  for (const ch of s) {
    const base = ch === 'đ' || ch === 'Đ' ? 'd' : ch.normalize('NFD')[0]
    out += base.toLowerCase().padEnd(ch.length, ' ').slice(0, ch.length)
  }
  return out
}

function maskOwnerNames(text: string, ownerNames: readonly string[]): string {
  const names = normalizeOwnerNames(ownerNames).map((n) => fold(n).replace(/[.*+?^${}()|[\]\\]/g, '\\$&').replace(/ /g, '\\s+'))
  if (names.length === 0) return text
  const re = new RegExp(`(?<![a-z0-9])(?:${names.join('|')})(?![a-z0-9])`, 'g')
  const folded = fold(text)
  let out = ''
  let last = 0
  for (const m of folded.matchAll(re)) {
    out += text.slice(last, m.index) + '[TEN]'
    last = m.index + m[0].length
  }
  return out + text.slice(last)
}

export function maskForAi(raw: string, ownerNames: readonly string[] = []): string {
  let out = raw.replace(OTP, '$1$2[OTP]')
  out = out.replace(PHONE_INTL, '[SDT]').replace(PHONE_LABELED, '$1[SDT]')
  out = maskBalance(out)
  out = out.replace(ACCOUNT, maskAccount)
  out = maskOwnerNames(out, ownerNames)
  out = out.replace(NAME_IN_ND, '$1[TEN]').replace(NAME_AFTER_LABEL, '$1[TEN]')
  return out
}
