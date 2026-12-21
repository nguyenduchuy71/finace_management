import { assertEquals, assert, assertFalse } from 'https://deno.land/std@0.203.0/assert/mod.ts'
import { decide, type DecideInput } from './ai-decision.ts'
import { AiDecisionAction as A, AiDirection as D, AiGuard as G, type AiVerdict } from './ai-types.ts'

const RAW = 'TK ****1111 -125,500 VND tai CUA HANG Z luc 08:15 03/02/2026 SD: 9,999,999 VND'
const RECEIVED = '2026-02-03T01:20:00Z' // 08:20 VN
const verdict: AiVerdict = { kind: 'transaction', direction: D.Out, amount: 125500, date: '2026-02-03', last4: '1111', merchant: 'CUA HANG Z' }
const base: DecideInput = {
  verdict, raw: RAW, receivedAt: RECEIVED, regexSuggested: 'unknown', refs: { account_id: 'a1' },
  ownerNames: [], userAutowrite: true, cfg: { dateWindowDays: 3, autowriteEnabled: true },
}
const run = (o: Partial<DecideInput>) => decide({ ...base, ...o })
const draftOf = (o: Partial<DecideInput>) => {
  const d = run(o)
  assertEquals(d.action, A.Draft)
  return (d as Extract<typeof d, { action: A.Draft }>).draft
}

Deno.test('tất cả hàng rào qua + cờ bật -> autowrite, tx có dấu, ngày = giờ nhận tin', () => {
  assertEquals(run({}), {
    action: A.Autowrite, kind: 'normal',
    tx: { amount: -125500, transaction_date: RECEIVED, merchant_name: 'CUA HANG Z', description: 'CUA HANG Z', account_id: 'a1' },
  })
})

Deno.test('ngày khác ngày nhận tin (trong cửa sổ) -> 12:00 +07:00', () => {
  const d = run({ raw: RAW + ' (GD ngay 01/02/2026)', verdict: { ...verdict, date: '2026-02-01' } })
  assertEquals(d.action, A.Autowrite)
  assertEquals((d as { tx: { transaction_date: string } }).tx.transaction_date, '2026-02-01T12:00:00+07:00')
})

// Mỗi hàng rào trượt RIÊNG LẺ -> đúng failed_guards, không autowrite
Deno.test('trượt amount', () => assertEquals(draftOf({ raw: RAW.replace('125,500', '999') }).failed_guards, [G.Amount]))
Deno.test('trượt amount do sai dấu', () => assertEquals(draftOf({ verdict: { ...verdict, direction: D.In } }).failed_guards, [G.Amount]))
Deno.test('trượt date', () =>
  assertEquals(draftOf({ raw: RAW + ' GD ngay 20/01/2026', verdict: { ...verdict, date: '2026-01-20' } }).failed_guards, [G.Date]))
Deno.test('trượt refs', () => assertEquals(draftOf({ refs: null }).failed_guards, [G.Refs]))
Deno.test('trượt promo', () =>
  assertEquals(draftOf({ raw: 'The ****1111 thanh toán 125,500 VND tại CUA HANG Z 03/02/2026. Nhận ngay voucher 🎉 ưu đãi, xem ngay!' }).failed_guards, [G.Promo]))
Deno.test('trượt user_autowrite_off', () => assertEquals(draftOf({ userAutowrite: false }).failed_guards, [G.UserAutowriteOff]))

Deno.test('cờ server tắt -> draft would_autowrite:true', () => {
  const d = draftOf({ cfg: { dateWindowDays: 3, autowriteEnabled: false } })
  assertEquals(d.failed_guards, [G.AutowriteDisabled])
  assertEquals(d.would_autowrite, true)
})

Deno.test('cờ server tắt + guard khác trượt -> would_autowrite:false', () => {
  const d = draftOf({ refs: null, cfg: { dateWindowDays: 3, autowriteEnabled: false } })
  assertEquals(d.failed_guards, [G.Refs, G.AutowriteDisabled])
  assertEquals(d.would_autowrite, false)
})

Deno.test('draft giữ field p_tx + kind, không rò raw', () => {
  const d = draftOf({ userAutowrite: false })
  assertEquals(d.amount, -125500)
  assertEquals(d.account_id, 'a1')
  assertEquals(d.kind, 'normal')
  assertFalse(JSON.stringify(d).includes('9,999,999'))
})

Deno.test('owner name -> internal_transfer', () => {
  const raw = 'TK ****1111 -2,000,000 VND ND: 123456-NGUYEN DUC HUY luc 08:15 03/02/2026'
  const d = run({ raw, ownerNames: ['Nguyễn Đức Huy'], verdict: { ...verdict, amount: 2000000, merchant: null } })
  assertEquals(d.action, A.Autowrite)
  assertEquals((d as { kind: string }).kind, 'internal_transfer')
})

Deno.test('unknown -> mark', () => assertEquals(run({ verdict: { ...verdict, kind: 'unknown' } }), { action: A.Mark }))

Deno.test('thiếu amount/direction -> chỉ gợi ý transaction', () => {
  assertEquals(run({ verdict: { ...verdict, amount: null } }), { action: A.Suggest, suggestedKind: 'transaction', aiSuggested: true })
})

Deno.test('promo / card_reminder -> suggest, aiSuggested khi khác regex', () => {
  const pv = { ...verdict, kind: 'promo' as const, direction: null, amount: null }
  const raw = 'Tạo quỹ nhóm ngay trên ứng dụng, quản lý thu chi tiện lợi' // không có số tiền
  assertEquals(run({ verdict: pv, raw }), { action: A.Suggest, suggestedKind: 'promo', aiSuggested: true })
  assertEquals(run({ verdict: pv, raw, regexSuggested: 'promo' }), { action: A.Suggest, suggestedKind: 'promo', aiSuggested: false })
  assertEquals(run({ verdict: { ...pv, kind: 'card_reminder' } }), { action: A.Suggest, suggestedKind: 'card_reminder', aiSuggested: true })
})

Deno.test('regex promo + AI card_reminder -> GIỮ promo (hoá đơn/thông báo không phải nhắc thẻ, 2026-12-21)', () => {
  const pv = { ...verdict, kind: 'card_reminder' as const, direction: null, amount: null }
  assertEquals(run({ verdict: pv, regexSuggested: 'promo' }), { action: A.Suggest, suggestedKind: 'promo', aiSuggested: false })
  assertEquals(run({ verdict: pv, regexSuggested: 'unknown' }), { action: A.Suggest, suggestedKind: 'card_reminder', aiSuggested: true })
})

Deno.test('AI promo trên tin CÓ số tiền mà regex không nói promo -> unknown (không ẩn + purge giao dịch thật)', () => {
  const pv = { ...verdict, kind: 'promo' as const, direction: null, amount: null }
  const raw = 'Xác thực thành công giao dịch 500.000 VND tại CUA HANG X'
  assertEquals(run({ verdict: pv, raw, regexSuggested: 'unknown' }), { action: A.Suggest, suggestedKind: 'unknown', aiSuggested: false })
  assertEquals(run({ verdict: pv, raw, regexSuggested: null }), { action: A.Suggest, suggestedKind: 'unknown', aiSuggested: true })
  // regex đã nói promo: giữ promo; không có số tiền: AI promo được nhận
  assertEquals(run({ verdict: pv, raw, regexSuggested: 'promo' }), { action: A.Suggest, suggestedKind: 'promo', aiSuggested: false })
  assertEquals(run({ verdict: pv, raw: 'Bảo trì hệ thống từ 23:00 đến 02:00', regexSuggested: 'unknown' }),
    { action: A.Suggest, suggestedKind: 'promo', aiSuggested: true })
})

Deno.test('regex transaction + AI promo -> GIỮ transaction (không hạ xuống promo)', () => {
  const pv = { ...verdict, kind: 'promo' as const, direction: null, amount: null }
  assertEquals(run({ verdict: pv, regexSuggested: 'transaction' }), { action: A.Suggest, suggestedKind: 'transaction', aiSuggested: false })
})

Deno.test('C1 end-to-end: số dư bị model đọc thành số tiền -> không autowrite', () => {
  const raw = 'TK ****1234 -50,000 VND luc 10:00. So du cuoi: 7,654,321 VND'
  const d = draftOf({ raw, verdict: { ...verdict, amount: 7654321, date: null, merchant: null } })
  assert(d.failed_guards.includes(G.Amount))
})

Deno.test('C2 end-to-end: năm làm số tiền -> không autowrite', () => {
  const raw = 'TK ****1111 -125,500 VND luc 08:15 03/02/2026'
  assert(draftOf({ raw, verdict: { ...verdict, amount: 2026 } }).failed_guards.includes(G.Amount))
})

Deno.test('M4: merchant không có trong tin / là placeholder -> bỏ merchant, KHÔNG trượt guard', () => {
  for (const merchant of ['Highlands Coffee', '[TEN] chuyen khoan', '****1111']) {
    const d = run({ verdict: { ...verdict, merchant } })
    assertEquals(d.action, A.Autowrite)
    const tx = (d as unknown as { tx: Record<string, unknown> }).tx
    assertFalse('merchant_name' in tx || 'description' in tx, merchant)
  }
})

Deno.test('M4: merchant có trong tin (khác dấu/hoa thường) -> giữ', () => {
  const d = run({ verdict: { ...verdict, merchant: 'Cua Hàng Z' } })
  assertEquals((d as { tx: { merchant_name: string } }).tx.merchant_name, 'Cua Hàng Z')
})

Deno.test('M5: ngày model đưa không có trong tin -> dùng receivedAt', () => {
  const raw = 'TK ****1111 -125,500 VND tai CUA HANG Z'
  const d = run({ raw, verdict: { ...verdict, date: '2026-02-01' } })
  assertEquals(d.action, A.Autowrite)
  assertEquals((d as { tx: { transaction_date: string } }).tx.transaction_date, RECEIVED)
})

Deno.test('M5: ngày có trong tin dạng dd/mm, ddmmyyyy -> dùng ngày đó', () => {
  for (const frag of ['ngay 01/02', 'ngay 1-2-2026', '01022026 19:35']) {
    const d = run({ raw: `TK ****1111 -125,500 VND ${frag}`, verdict: { ...verdict, date: '2026-02-01' } })
    assertEquals((d as { tx: { transaction_date: string } }).tx.transaction_date, '2026-02-01T12:00:00+07:00', frag)
  }
})

Deno.test('m1: receivedAt không hợp lệ -> không throw, trượt guard date', () => {
  assert(draftOf({ receivedAt: 'rác' }).failed_guards.includes(G.Date))
})

Deno.test('m3: regex transaction thì AI không hạ xuống BẤT KỲ loại nào khác', () => {
  for (const kind of ['promo', 'card_reminder'] as const) {
    const pv = { ...verdict, kind, direction: null, amount: null }
    assertEquals(run({ verdict: pv, regexSuggested: 'transaction' }), { action: A.Suggest, suggestedKind: 'transaction', aiSuggested: false })
  }
})

Deno.test('last4 của model không có trong tin -> trượt refs (không autowrite sang TK/thẻ khác)', () => {
  assertEquals(draftOf({ verdict: { ...verdict, last4: '4242' } }).failed_guards, [G.Refs])
  assertEquals(run({ verdict: { ...verdict, last4: null } }).action, A.Autowrite) // MoMo: không có số TK -> không kiểm
})
