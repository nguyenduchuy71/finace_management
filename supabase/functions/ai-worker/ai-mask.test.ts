import { assertEquals, assert, assertFalse } from 'https://deno.land/std@0.203.0/assert/mod.ts'
import { maskBalance, maskForAi } from './ai-mask.ts'

const m = (s: string, names: string[] = []) => maskForAi(s.normalize('NFC'), names)

// [raw, phải chứa, không được chứa]
const CASES: Array<[string, string[], string[]]> = [
  ['TK 0123456789 +2,000,000 VND\nSD: 15,300,000 VND\nND: lunch', ['****6789', '+2,000,000 VND', '[SO_DU]', 'lunch'], ['15,300,000', '0123456789']],
  ['TK ****x265 -430VND 01092026 19:35 SD:12.345.678 ND: Thu phi QLTK thang 082026', ['****x265', '-430VND', '01092026 19:35', 'Thu phi QLTK'], ['12.345.678']],
  ['The 5858 thuc hien GD: 10,005,000 VND tai MEGAPAY*ABC ngay 22/08/2026 10:49:27. HM con lai 4,000,000', ['10,005,000 VND', 'MEGAPAY*ABC', '22/08/2026 10:49:27', '[SO_DU]'], ['4,000,000']],
  ['The VPBank ****9808 vua chi tieu -5,061,000VND ND:MEGAPAY*XYZ vao luc 13:17 24/08.', ['****9808', '-5,061,000VND', 'MEGAPAY*XYZ'], []],
  ['Thông báo biến động số dư\n26/10 11:29\nTK 9876543210 +10.000 đ Số dư: 1.000.000 đ', ['26/10 11:29', '+10.000 đ', '[SO_DU]'], ['1.000.000', '9876543210']],
  ['Số dư tài khoản của bạn vừa tăng 10.000 đ', ['tăng 10.000 đ'], ['[SO_DU]']],
  ['TK 03xxx265 -48.750 đ tai KAI COFFEE', ['****x265', '-48.750 đ', 'KAI COFFEE'], []],
  ['BIDV: TK 1234567890 -250,000VND luc 10:00. Han muc kha dung 20.000.000VND', ['-250,000VND', '[SO_DU]'], ['20.000.000', '1234567890']],
  ['MoMo: Ban da thanh toan 39.000d cho KAI COFFEE. Ma OTP 123456 tuyet doi bi mat', ['39.000d', 'KAI COFFEE', '[OTP]'], ['123456']],
  ['Ma xac thuc: 884422. Khong chia se', ['[OTP]'], ['884422']],
  ['LPB: +500,000 VND TK 800xx0300 ND: NGUYEN VAN A chuyen tien', ['+500,000 VND', '****0300', '[TEN] chuyen tien'], ['NGUYEN VAN A']],
  ['Nhan tu Tran Thi Bich 1,200,000 VND vao TK 111222333', ['1,200,000 VND', '[TEN]'], ['Tran Thi Bich', '111222333']],
  ['Lien he DT: 0912345678 hoac +84 987654321 de duoc ho tro', ['[SDT]'], ['0912345678', '987654321']],
  ['Uu dai 30%! Tich +5,000 diem cho don tu 200.000d. Xem ngay', ['30%', '+5,000 diem', '200.000d'], ['[']],
  ['The ****4444: sao ke ky 15/01. Tong du no 3,200,000 VND, thanh toan toi thieu 160,000 VND truoc 30/01/26.', ['3,200,000 VND', '160,000 VND', '30/01/26'], []],
  ['Chuyen khoan den 0123456789 so tien 1500000 VND', ['1500000 VND', '****6789'], ['0123456789']],
]
CASES.forEach(([raw, has, hasNot], i) =>
  Deno.test(`mask fixture #${i}`, () => {
    const out = m(raw)
    for (const s of has) assert(out.includes(s), `thiếu "${s}" trong: ${out}`)
    for (const s of hasNot) assertFalse(out.includes(s), `còn "${s}" trong: ${out}`)
  }))


// Review C1/M1/M2/M3/m5 — [raw, phải chứa, không được chứa]
const REVIEW: Array<[string, string[], string[]]> = [
  ['TK 1 -50,000 VND. So du cuoi: 12,345,678 VND', ['-50,000 VND', '[SO_DU]'], ['12,345,678']],
  ['So du TK: 7,654,321 VND', ['[SO_DU]'], ['7,654,321']],
  ['Số dư khả dụng là 7.654.321 VND', ['[SO_DU]'], ['7.654.321']],
  ['Số dư tài khoản: 9.999.999 VND', ['[SO_DU]'], ['9.999.999']],
  ['Balance: 8,000,000 VND', ['[SO_DU]'], ['8,000,000']],
  ['Du kha dung 3.210.000d', ['[SO_DU]'], ['3.210.000']],
  ['Thông báo biến động số dư\n26/10 11:29 TK 1 +1,000 VND', ['26/10 11:29', '+1,000 VND'], []],
  ['Số dư tài khoản vừa tăng 10.000 đ', ['tăng 10.000 đ'], ['[SO_DU]']],
  ['TK 0123.4567.8901 -10,000 VND', ['****8901', '-10,000 VND'], ['0123.4567', '4567.8901']],
  ['TK 0123 4567 8901 -10,000 VND', ['****8901'], ['0123 4567']],
  ['GD 1.500.000 VND / 12.345.678 VND / 1,500,000 VND / 01092026 / 150000VND', ['1.500.000 VND', '12.345.678 VND', '1,500,000 VND', '01092026', '150000VND'], ['[']],
  ['Lien he 0912 345 678 hoac +84 912 345 678 hoac +84912345678', ['[SDT]'], ['0912 345', '912 345', '912345678']],
  ['TK 0912345678 +1,000 VND', ['****5678'], ['0912345678']],
  ['TU NGUYEN VAN AN 500,000 VND', ['[TEN]', '500,000 VND'], ['NGUYEN VAN AN']],
  ['FROM TRAN THI BICH 500,000 VND', ['[TEN]'], ['TRAN THI BICH']],
  ['CK toi NGUYEN VAN AN 500,000 VND', ['[TEN]'], ['NGUYEN VAN AN']],
  ['chuyen tien den NGUYEN VAN AN', ['[TEN]'], ['NGUYEN VAN AN']],
  ['ND: nguyen van an chuyen tien', ['[TEN] chuyen tien'], ['nguyen van an']],
  ['ND: TRAN NGUYEN MINH THU HUONG chuyen khoan', ['[TEN] chuyen khoan'], ['TRAN', 'HUONG']],
  ['ND: CUA HANG Z -50,000 VND tai HIGHLANDS COFFEE', ['CUA HANG Z', 'HIGHLANDS COFFEE'], ['[TEN]']],
  ['Thanh toan toi CUA HANG Z 50,000 VND', ['CUA HANG Z'], ['[TEN]']],
  ['TK ****x265 -430VND 01092026 SD:[SO_DU] ND: Thu phi thang 082026. LH 19006083', ['082026', '19006083', '01092026'], []],
  ['MB JCB: SD THE [****3568] -1,000 VND', ['****3568'], ['[SO_DU]']],
  ['Ma xac nhan: 554433. Khong chia se', ['[OTP]'], ['554433']],
]
REVIEW.forEach(([raw, has, hasNot], i) =>
  Deno.test(`mask review #${i}: ${raw.slice(0, 30).replace(/\n/g, ' ')}`, () => {
    const out = m(raw)
    for (const x of has) assert(out.includes(x), `thiếu "${x}" trong: ${out}`)
    for (const x of hasNot) assertFalse(out.includes(x), `còn "${x}" trong: ${out}`)
  }))

Deno.test('owner_names: so không dấu / khác hoa thường, nhiều khoảng trắng', () => {
  const out = m('ND: 249375-Nguyễn  Đức Huy Chuyen tien. Tu NGUYEN DUC HUY', ['NGUYEN DUC HUY'])
  assertFalse(/nguyen|duc|đức|nguyễn/i.test(out), out)
  assertEquals((out.match(/\[TEN\]/g) ?? []).length, 2)
})

Deno.test('owner_names rỗng / quá ngắn bị bỏ (không che mọi thứ)', () => {
  assertEquals(m('TK ****1111 -1,000 VND ab', ['', 'ab']), 'TK ****1111 -1,000 VND ab')
})

Deno.test('maskBalance chỉ che số dư', () => {
  assertEquals(maskBalance('TK ****1111 -1,000 VND SD: 5,000 VND'), 'TK ****1111 -1,000 VND SD: [SO_DU]')
})

Deno.test('2000 ký tự (tin nhiều dòng + chuỗi dài bệnh lý) < 50ms', () => {
  for (const unit of ['TK 0123456789 SD: 1.000.000 đ ND: Nguyen Van A chuyen tien\n', '1.2.3.4.5.6.7.8.9.', 'x*x*x*x*', 'Nguyen Van '.repeat(1)]) {
    const raw = unit.repeat(Math.ceil(2000 / unit.length)).slice(0, 2000)
    const t = performance.now()
    maskForAi(raw, ['NGUYEN VAN A'])
    assert(performance.now() - t < 50, `${unit} chậm`)
  }
})
