import { assertEquals, assert, assertFalse } from 'https://deno.land/std@0.203.0/assert/mod.ts'
import { loadAiConfig } from './ai-config.ts'

const env = (o: Record<string, string>) => (k: string) => o[k]

Deno.test('thiếu / rỗng secret -> null (tính năng tắt)', () => {
  assertEquals(loadAiConfig(env({})), null)
  assertEquals(loadAiConfig(env({ AI_WORKER_SECRET: '  ' })), null)
})

Deno.test('mặc định đã chốt: autowrite TẮT, 200/đêm, 50/user', () => {
  assertEquals(loadAiConfig(env({ AI_WORKER_SECRET: 's' })), {
    secret: 's', autowriteEnabled: false, dryRun: false, maxPerRun: 200, maxPerUser: 50, claimChunk: 20,
    maxClaimsPerHour: 60, leaseMinutes: 90, windowDays: 7, dateWindowDays: 3, maxAttempts: 3, undoWindowDays: 7,
  })
})

Deno.test('autowrite/dryRun chỉ bật bằng đúng chuỗi "true"', () => {
  for (const v of ['1', 'yes', 'True', 'TRUE', 'on', '']) {
    const c = loadAiConfig(env({ AI_WORKER_SECRET: 's', AI_AUTOWRITE_ENABLED: v, AI_DRY_RUN: v }))!
    assertEquals([c.autowriteEnabled, c.dryRun], [false, false])
  }
  const c = loadAiConfig(env({ AI_WORKER_SECRET: 's', AI_AUTOWRITE_ENABLED: 'true', AI_DRY_RUN: 'true' }))!
  assertEquals([c.autowriteEnabled, c.dryRun], [true, true])
})

Deno.test('kẹp khoảng + giá trị rác về mặc định', () => {
  const c = loadAiConfig(env({
    AI_WORKER_SECRET: 's', AI_CLASSIFY_MAX_PER_RUN: '99999', AI_CLAIM_CHUNK: '500', AI_CLASSIFY_MAX_PER_USER: '0',
    AI_CLAIM_LEASE_MINUTES: 'abc', AI_UNDO_WINDOW_DAYS: '-5', AI_CLASSIFY_MAX_ATTEMPTS: '2.5',
  }))!
  assertEquals([c.maxPerRun, c.claimChunk, c.maxPerUser, c.leaseMinutes, c.undoWindowDays, c.maxAttempts], [200, 20, 1, 90, 1, 3])
})

Deno.test('claimChunk bị kẹp theo MAX_REPORT_ITEMS (một lô claim luôn báo được trong một report)', async () => {
  const { loadAiConfig, MAX_REPORT_ITEMS } = await import('./ai-config.ts')
  const get = (v: string) => (k: string) => ({ AI_WORKER_SECRET: 's', AI_CLAIM_CHUNK: v })[k]
  assertEquals(loadAiConfig(get('50'))!.claimChunk, MAX_REPORT_ITEMS)
  assertEquals(loadAiConfig(get('7'))!.claimChunk, 7)
})
