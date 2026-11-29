// Che dữ liệu nhạy cảm TRƯỚC khi tin rời edge function (chạy ở `claim`; runner không thấy raw_text).
// Placeholder là hợp đồng với bộ eval PoC: [SO_DU] số dư/hạn mức · ****1234 số TK/thẻ (giữ 4 ký tự cuối,
// kể cả `x`) · [TEN] tên người · [SDT] số điện thoại · [OTP] mã OTP. GIỮ số tiền, ngày giờ, merchant.
// Input phải là NFC và ≤ 2000 ký tự (request.ts đã chặn). Regex đều neo / giới hạn độ dài.

import { normalizeOwnerNames } from '../parse-transaction/internal-transfer.ts'

// Nhãn số dư / hạn mức, cho phép tối đa 45 ký tự một dòng, không chứa số, giữa nhãn và số
// ("So du cuoi: 1.000", "Số dư khả dụng là 7.654.321", "Số dư hiện tại của tài khoản thanh toán là ...").
// KHÔNG nuốt câu "Số dư … vừa tăng/giảm 10.000 đ" (đó là SỐ TIỀN giao dịch) và "biến động số dư\n26/10"
// (không xuyên dòng; lookbehind `động `). Khoảng giữa không chứa `[ ] . ; | * :` nên không trượt qua
// placeholder đã che hay sang câu khác ("SD:[SO_DU] ND: … 082026", "[SO_DU]. LH 19006083").
const BALANCE_LABEL = 'Số dư|So du|Dư khả dụng|Du kha dung|Balance|Hạn mức|Han muc|HM|SD'
const BALANCE = new RegExp(
  `((?<![\\p{L}])(?<!động )(?:${BALANCE_LABEL})(?![\\p{L}])(?:(?!tăng|giảm|tang|giam|vừa|vua)[^\\n\\d\\[\\].;|*:]){0,45}?[ \\t]*:?[ \\t]*)` +
    '[+-]?\\d[\\d.,]*(?:[ \\t]*(?:VND|VNĐ|đ))?',
  'giu',
)

// Số TK/thẻ: ≥ 9 chữ số liền (số 8 chữ số = ngày ddmmyyyy / số tiền không dấu — giữ), nhóm 4 chữ số
// tách bằng ` .-` (0123 4567 8901; KHÔNG khớp 1.500.000), hoặc chuỗi trộn số với x * • . (800xx0300, 03xxx265).
// Lượng từ có TRẦN và điểm bắt đầu chỉ ở đầu dãy (lookbehind loại cả `.`) để "1.2.3.4…" không backtrack bậc hai.
const ACCOUNT =
  /(?<![\d.])\d{4}(?:[ .-]\d{4}){2,3}(?![\d.,])|(?<!\d)\d{9,}(?!\d)|(?<![\w*•.])[\dxX*•.]{0,24}[xX*•.][\dxX*•.]{0,24}\d{3,4}(?!\d|[.,]\d)/gu

const OTP = /\b(OTP|mã xác thực|ma xac thuc|mã xác nhận|ma xac nhan|code)(\D{0,12})\d{4,8}\b/giu

// SĐT: +84… và dạng 0… CÓ khoảng/chấm ngăn nhóm luôn che. 0… liền 10 chữ số chỉ che khi có nhãn điện thoại;
// không nhãn thì rơi vào ACCOUNT (→ ****5678, giữ 4 số cuối để khớp tài khoản).
const PHONE_INTL = /(?<!\d)\+84[ .]?\d{3}[ .]?\d{3}[ .]?\d{3,4}(?!\d)/g
const PHONE_SPACED = /(?<![\d.])0\d{2,3}[ .]\d{3}[ .]\d{3,4}(?![\d.,])/g
const PHONE_LABELED =
  /((?:\bS?DT|\bSĐT|điện thoại|dien thoai|phone|\btel|liên hệ|lien he)[ \t]*:?[ \t]*)(?:\+84|0)[ .]?\d{9,10}(?!\d)/giu

// Tên người. Nhãn không phân biệt hoa/thường (TU / From / DEN…); tên sau nhãn phải viết hoa chữ đầu
// (2–6 từ) để không nuốt merchant. Tên viết thường chỉ che khi đứng ở "ND: <tên> chuyển/CK/gửi";
// ngoài ra dựa vào owner_names (user_settings) — đó là đường đáng tin cho tên của chính user.
const ci = (s: string) => s.replace(/[\p{L}]/gu, (c) => `[${c.toLowerCase()}${c.toUpperCase()}]`).replace(/ /g, '[ \\t]+')
const NAME_LABELS = [
  'tu', 'từ', 'from', 'nguoi chuyen', 'người chuyển', 'nguoi gui', 'người gửi', 'nguoi nhan', 'người nhận',
  'chuyen tien den', 'chuyen tien toi', 'chuyển tiền đến', 'chuyển tiền tới', 'chuyen khoan den', 'chuyen khoan toi',
  'chuyen den', 'chuyen toi', 'ck den', 'ck toi', 'ck đến', 'ck tới',
].map(ci).join('|')
const NAME_WORD = '\\p{Lu}[\\p{L}]{0,11}'
const NAME_RUN = `${NAME_WORD}(?:[ \\t]${NAME_WORD}){1,5}`
const NAME_AFTER_LABEL = new RegExp(`((?<![\\p{L}])(?:${NAME_LABELS})[ \\t]+)${NAME_RUN}`, 'gu')
const NAME_IN_ND = new RegExp(
  `(\\bND[ \\t]*:?[ \\t]*(?:\\d{1,12}[-_])?)[\\p{L}]{1,12}(?:[ \\t][\\p{L}]{1,12}){1,5}` +
    `(?=[ \\t]+(?:${ci('chuyen')}|${ci('chuyển')}|CK\\b|${ci('gui')}\\b|${ci('gửi')}))`,
  'giu',
)

/** Giữ 4 ký tự cuối của token gốc (kể cả `x`): 03xxx265 -> ****x265, 0123 4567 8901 -> ****8901. */
function maskAccount(m: string): string {
  const parts = m.split(/[ .-]/)
  const mixed = /[xX*•]/.test(m) || /\.{2,}/.test(m)
  const longDigits = /^\d{9,}$/.test(m)
  const groups4 = parts.length >= 3 && parts.every((p) => /^\d{4}$/.test(p))
  if (!mixed && !longDigits && !groups4) return m // "1.500.000" và số thường: giữ
  const tail = m.replace(/[^\dxX*•]/g, '').slice(-4)
  return /\d{3}$/.test(tail) ? `****${tail}` : m
}

/** Chỉ che số dư / hạn mức — dùng riêng cho hàng rào số tiền (ai-guards.ts). */
export function maskBalance(text: string): string {
  return text.replace(BALANCE, '$1[SO_DU]')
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
  out = out.replace(PHONE_INTL, '[SDT]').replace(PHONE_SPACED, '[SDT]').replace(PHONE_LABELED, '$1[SDT]')
  out = maskBalance(out)
  out = out.replace(ACCOUNT, maskAccount)
  out = maskOwnerNames(out, ownerNames)
  out = out.replace(NAME_IN_ND, '$1[TEN]').replace(NAME_AFTER_LABEL, '$1[TEN]')
  return out
}
