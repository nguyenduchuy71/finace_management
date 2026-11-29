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
  const d = run({ verdict: { ...verdict, date: '2026-02-01' } })
  assertEquals(d.action, A.Autowrite)
  assertEquals((d as { tx: { transaction_date: string } }).tx.transaction_date, '2026-02-01T12:00:00+07:00')
})

// Mỗi hàng rào trượt RIÊNG LẺ -> đúng failed_guards, không autowrite
Deno.test('trượt amount', () => assertEquals(draftOf({ raw: RAW.replace('125,500', '999') }).failed_guards, [G.Amount]))
Deno.test('trượt amount do sai dấu', () => assertEquals(draftOf({ verdict: { ...verdict, direction: D.In } }).failed_guards, [G.Amount]))
Deno.test('trượt date', () =>
  assertEquals(draftOf({ verdict: { ...verdict, date: '2026-01-20' } }).failed_guards, [G.Date]))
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
  assertEquals(run({ verdict: pv }), { action: A.Suggest, suggestedKind: 'promo', aiSuggested: true })
  assertEquals(run({ verdict: pv, regexSuggested: 'promo' }), { action: A.Suggest, suggestedKind: 'promo', aiSuggested: false })
  assertEquals(run({ verdict: { ...pv, kind: 'card_reminder' } }), { action: A.Suggest, suggestedKind: 'card_reminder', aiSuggested: true })
})

Deno.test('regex transaction + AI promo -> GIỮ transaction (không hạ xuống promo)', () => {
  const pv = { ...verdict, kind: 'promo' as const, direction: null, amount: null }
  assertEquals(run({ verdict: pv, regexSuggested: 'transaction' }), { action: A.Suggest, suggestedKind: 'transaction', aiSuggested: false })
})
