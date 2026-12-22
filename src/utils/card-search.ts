import type { CreditCard } from '@/types/creditCard'

/**
 * Bỏ dấu tiếng Việt + chữ thường: gõ "the tin dung" vẫn khớp "Thẻ tín dụng".
 * Đ/đ là chữ riêng (NFD không tách dấu) nên phải đổi tay sang d: "dong a" khớp "Đông Á".
 */
export function normalizeSearchText(s: string): string {
  return s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[đĐ]/g, 'd').toLowerCase()
}

type SearchableCard = Pick<CreditCard, 'cardName' | 'bankName' | 'cardNumber'>

/**
 * Luật tìm thẻ dùng chung (ô chọn thẻ, tab "Mục tiêu"): khớp tên thẻ, tên ngân hàng (không dấu,
 * không phân biệt hoa thường) hoặc số thẻ đã che (4 số cuối). Query rỗng (sau trim) khớp mọi thẻ.
 */
export function matchesCardQuery(card: SearchableCard, query: string): boolean {
  const q = normalizeSearchText(query.trim())
  if (!q) return true
  return (
    normalizeSearchText(card.cardName).includes(q) ||
    normalizeSearchText(card.bankName).includes(q) ||
    card.cardNumber.includes(q)
  )
}
