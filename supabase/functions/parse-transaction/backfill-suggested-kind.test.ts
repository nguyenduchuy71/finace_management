// Luật tính lại suggested_kind khi backfill (backfill-suggested-kind.ts).
// Chạy: docker run --rm -v "$PWD/supabase/functions/parse-transaction:/app" -w /app \
//         denoland/deno:2.1.4 test --allow-all backfill-suggested-kind.test.ts
import { assertEquals } from 'https://deno.land/std@0.203.0/assert/mod.ts'
import { nextSuggestedKind } from './backfill-suggested-kind.ts'

Deno.test('cùng kind -> null (không ghi)', () => {
  assertEquals(nextSuggestedKind({ current: 'promo', aiSuggested: false }, 'promo'), null)
})

Deno.test('regex mới khác -> ghi kind mới (kể cả current null)', () => {
  assertEquals(nextSuggestedKind({ current: 'unknown', aiSuggested: false }, 'promo'), 'promo')
  assertEquals(nextSuggestedKind({ current: null, aiSuggested: false }, 'card_reminder'), 'card_reminder')
})

Deno.test('gợi ý của AI được giữ, chỉ cho nâng lên transaction (recall)', () => {
  assertEquals(nextSuggestedKind({ current: 'promo', aiSuggested: true }, 'unknown'), null)
  assertEquals(nextSuggestedKind({ current: 'card_reminder', aiSuggested: true }, 'promo'), null)
  assertEquals(nextSuggestedKind({ current: 'promo', aiSuggested: true }, 'transaction'), 'transaction')
})
