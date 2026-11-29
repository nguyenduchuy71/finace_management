import { assertEquals, assert, assertFalse } from 'https://deno.land/std@0.203.0/assert/mod.ts'
import { amountInText, dateWithin, notPromo } from './ai-guards.ts'
import { AiDirection as D } from './ai-types.ts'

Deno.test('amount: nhóm nghìn . , và khoảng trắng', () => {
  for (const t of ['GD 1.500.000 VND', 'GD 1,500,000 VND', 'GD 1 500 000 VND', 'GD 1500000d']) {
    assert(amountInText(t, 1500000, D.Out), t)
  }
})

Deno.test('amount: 1.5 không đọc thành 15; 1.500 không đọc thành 1500000', () => {
  assertFalse(amountInText('Lai suat 1.5%', 15, D.Out))
  assertFalse(amountInText('GD 1.500 VND', 1500000, D.Out))
  assert(amountInText('GD 1.500 VND', 1500, D.Out))
})

Deno.test('amount: chỉ có ở vị trí số dư -> trượt', () => {
  assertFalse(amountInText('TK 1111 -500,000 VND SD: 1,500,000 VND', 1500000, D.Out))
  assertFalse(amountInText('The 1111 GD 10,000 VND. HM con lai 2.000.000', 2000000, D.Out))
  assert(amountInText('TK 1111 -500,000 VND SD: 1,500,000 VND', 500000, D.Out))
})

Deno.test('amount: dấu +/- phải cùng chiều direction', () => {
  assertFalse(amountInText('TK 1 +500,000 VND', 500000, D.Out))
  assertFalse(amountInText('TK 1 -500,000 VND', 500000, D.In))
  assert(amountInText('TK 1 + 500,000 VND', 500000, D.In))
  assert(amountInText('TK 1 giao dich 500,000 VND', 500000, D.In)) // không dấu: không kiểm
})

Deno.test('amount: dấu gạch trong ngày không bị coi là dấu trừ', () => {
  assert(amountInText('Ngay 2026-11-29 GD 11 VND', 11, D.In))
})

Deno.test('date: trong / ngoài cửa sổ', () => {
  const r = '2026-11-20T03:00:00Z'
  assert(dateWithin('2026-11-18', r, 3))
  assert(dateWithin('2026-11-20T09:00:00+07:00', r, 3))
  assertFalse(dateWithin('2026-11-15', r, 3)) // lệch > 4 ngày
  assertFalse(dateWithin('2026-11-25', r, 3))
  assertFalse(dateWithin('không phải ngày', r, 3))
})

Deno.test('notPromo: tin quảng cáo / nhắc sao kê trượt, giao dịch thật qua', () => {
  assertFalse(notPromo('Nhận ngay voucher 30% 🎉 ưu đãi, xem ngay!'))
  assertFalse(notPromo('Sao kê kỳ 15/01. Tong du no 3,200,000 VND'))
  assert(notPromo('TK ****1111 -125,500 VND luc 08:15 03/02/2026 SD: 1,000 VND'))
})

Deno.test('C2: bản không dấu cùng số thứ hai không cứu được chiều sai', () => {
  assertFalse(amountInText('TK ****1234 +500,000 VND. Uu dai 500,000d', 500000, D.Out))
  assert(amountInText('TK ****1234 +500,000 VND. Uu dai 500,000d', 500000, D.In))
})

Deno.test('C2: năm / ngày / giờ không phải số tiền', () => {
  assertFalse(amountInText('TK 1 -5,000 VND ngay 26/11/2026', 2026, D.Out))
  assertFalse(amountInText('TK 1 -5,000 VND luc 10:45', 45, D.Out))
  assertFalse(amountInText('TK 1 -5,000 VND luc 10:45', 10, D.Out))
})

Deno.test('C2: 4 số cuối TK / thẻ không phải số tiền', () => {
  assertFalse(amountInText('TK 03xxx265 -5,000 VND', 265, D.Out))
  assertFalse(amountInText('The ****1234 -5,000 VND', 1234, D.Out))
})

Deno.test('C1 (qua guard): số dư nhãn lạ không đọc thành số tiền', () => {
  assertFalse(amountInText('TK ****1234 -50,000 VND luc 10:00. So du cuoi: 7,654,321 VND', 7654321, D.Out))
  assertFalse(amountInText('Số dư khả dụng là 7.654.321 VND', 7654321, D.Out))
})

Deno.test('last4InText: số không dính chữ số khác, dạng xNNN không phân biệt hoa thường, null = bỏ qua', async () => {
  const { last4InText } = await import('./ai-guards.ts')
  assertEquals(last4InText('The ****1111 giao dich', '1111'), true)
  assertEquals(last4InText('The ****2222 giao dich', '1111'), false)
  assertEquals(last4InText('so 91111 xx', '1111'), false)
  assertEquals(last4InText('TK ****X265 -430VND', 'x265'), true)
  assertEquals(last4InText('TK ****0265', 'x265'), false)
  assertEquals(last4InText('MoMo ban nhan 50,000', null), true)
})
