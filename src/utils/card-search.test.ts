import { describe, it, expect } from 'vitest'
import { matchesCardQuery, normalizeSearchText } from './card-search'

const card = { cardName: 'Thẻ tín dụng Lady', bankName: 'VPBank', cardNumber: '****1234' }

describe('normalizeSearchText', () => {
  it('bỏ dấu tiếng Việt và về chữ thường', () => {
    expect(normalizeSearchText('Thẻ Tín Dụng')).toBe('the tin dung')
  })

  it('đổi Đ/đ thành d (NFD không tách được)', () => {
    expect(normalizeSearchText('Đông Á đ')).toBe('dong a d')
  })

  it('nhận cả chuỗi NFD (iOS gửi NFD)', () => {
    expect(normalizeSearchText('Thẻ'.normalize('NFD'))).toBe('the')
  })
})

describe('matchesCardQuery', () => {
  it('tên thẻ gõ không dấu vẫn khớp', () => {
    expect(matchesCardQuery(card, 'the tin')).toBe(true)
  })

  it('tên ngân hàng không phân biệt hoa thường', () => {
    expect(matchesCardQuery(card, 'vpb')).toBe(true)
  })

  it('tên có Đ gõ không dấu vẫn khớp', () => {
    expect(matchesCardQuery({ ...card, cardName: 'Thẻ Đông Á' }, 'dong a')).toBe(true)
  })

  it('4 số cuối của số thẻ', () => {
    expect(matchesCardQuery(card, '1234')).toBe(true)
  })

  it('query rỗng hoặc toàn khoảng trắng khớp mọi thẻ', () => {
    expect(matchesCardQuery(card, '')).toBe(true)
    expect(matchesCardQuery(card, '   ')).toBe(true)
  })

  it('bỏ khoảng trắng hai đầu query', () => {
    expect(matchesCardQuery(card, '  lady ')).toBe(true)
  })

  it('không khớp trường nào -> false', () => {
    expect(matchesCardQuery(card, 'sacombank')).toBe(false)
    expect(matchesCardQuery(card, '9999')).toBe(false)
  })
})
