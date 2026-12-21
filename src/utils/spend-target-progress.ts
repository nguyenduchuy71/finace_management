import type { CreditCard, CreditCardTransaction } from '@/types/creditCard'
import type {
  CashbackReceipt, SpendTarget, TargetCheck, TargetCheckStatus, TargetStatus,
} from '@/types/spend-target'
import { previousTargetPeriod, targetPeriod, type SpendTargetPeriod } from './spend-target-period'

/** Cửa sổ gợi ý hoàn tiền: GD `cashback` về trong N ngày sau khi kỳ đóng. Luật UI, không phải cấu hình môi trường. */
export const CASHBACK_SUGGEST_WINDOW_DAYS = 45

const DAY_MS = 86_400_000

export interface TargetProgress {
  target: SpendTarget
  /** true = có MCC, app tự cộng chi tiêu; false = theo dõi tay. */
  auto: boolean
  override: TargetCheckStatus | null
  status: TargetStatus
  /** Tổng chi (số dương) của GD khớp mục tiêu trong kỳ; 0 với mục tiêu tay. */
  spend: number
  count: number
  /** Số tiền còn thiếu; null khi mục tiêu không yêu cầu số tiền. */
  remaining: number | null
}

export interface CardCashbackState {
  previousPeriod: SpendTargetPeriod
  receipt: CashbackReceipt | null
  /** GD của receipt nếu nằm trong dữ liệu đã tải (để hiện số tiền). */
  receiptTx: CreditCardTransaction | null
  /** GD `cashback` chưa gắn receipt nào, sớm nhất trong cửa sổ — chỉ khi chưa có receipt. */
  suggestion: CreditCardTransaction | null
}

export interface CardChecklist {
  card: CreditCard
  period: SpendTargetPeriod
  rows: TargetProgress[]
  /** GD chi trong kỳ chưa gán MCC (chỉ đếm khi thẻ có mục tiêu MCC) — gợi ý user gán để tính đúng. */
  unassignedMccCount: number
  /** null khi thẻ chưa có rule hoàn tiền nào: không có gì để chờ nhận, không hiện dòng / không đếm. */
  cashback: CardCashbackState | null
  /** Mọi mục tiêu đã xong hoặc "Không cà". */
  settled: boolean
}

function inPeriod(tx: CreditCardTransaction, p: { startISO: string; endISO: string }): boolean {
  const t = Date.parse(tx.transactionDate)
  return t >= Date.parse(p.startISO) && t < Date.parse(p.endISO)
}

/** GD chi thật của thẻ trong kỳ: bỏ thu, chuyển nội bộ (trả nợ thẻ) và hoàn tiền. */
function isPeriodExpense(tx: CreditCardTransaction, cardId: string, period: SpendTargetPeriod): boolean {
  return tx.cardId === cardId && tx.amount < 0 && (tx.kind === undefined || tx.kind === 'normal') && inPeriod(tx, period)
}

/** Tiến độ một mục tiêu trong kỳ. `txs` có thể chứa GD thẻ khác / ngoài kỳ — tự lọc. */
export function computeTargetProgress(
  target: SpendTarget,
  period: SpendTargetPeriod,
  txs: readonly CreditCardTransaction[],
  override: TargetCheckStatus | null,
): TargetProgress {
  const auto = target.mccs.length > 0
  let spend = 0
  let count = 0
  if (auto) {
    for (const tx of txs) {
      if (tx.mcc && target.mccs.includes(tx.mcc) && isPeriodExpense(tx, target.cardId, period)) {
        spend += -tx.amount
        count += 1
      }
    }
  }
  const met = (target.targetAmount === null || spend >= target.targetAmount)
    && (target.minTxCount === null || count >= target.minTxCount)
  const status: TargetStatus = override ?? (auto && met ? 'done' : 'pending')
  return {
    target, auto, override, status, spend, count,
    remaining: target.targetAmount === null ? null : Math.max(0, target.targetAmount - spend),
  }
}

/**
 * Gợi ý GD hoàn tiền cho kỳ trước: `kind = 'cashback'`, tiền vào, cùng thẻ, về trong
 * `[prev.end, prev.end + 45 ngày)`, chưa gắn receipt nào (`usedTxIds`). Lấy GD sớm nhất.
 */
export function suggestCashbackReceipt(
  cardId: string,
  previousPeriod: SpendTargetPeriod,
  txs: readonly CreditCardTransaction[],
  usedTxIds: ReadonlySet<string>,
): CreditCardTransaction | null {
  const from = Date.parse(previousPeriod.endISO)
  const to = from + CASHBACK_SUGGEST_WINDOW_DAYS * DAY_MS
  let best: CreditCardTransaction | null = null
  for (const tx of txs) {
    if (tx.cardId !== cardId || tx.kind !== 'cashback' || tx.amount <= 0 || usedTxIds.has(tx.id)) continue
    const t = Date.parse(tx.transactionDate)
    if (t < from || t >= to) continue
    if (!best || t < Date.parse(best.transactionDate)) best = tx
  }
  return best
}

function cashbackState(
  card: CreditCard, receipts: readonly CashbackReceipt[], txs: readonly CreditCardTransaction[],
  usedTxIds: ReadonlySet<string>, nowISO: string,
): CardCashbackState {
  const previousPeriod = previousTargetPeriod(card, nowISO)
  const receipt = receipts.find((r) => r.cardId === card.id && r.periodStart === previousPeriod.key) ?? null
  const receiptTx = receipt?.transactionId ? txs.find((tx) => tx.id === receipt.transactionId) ?? null : null
  const suggestion = receipt ? null : suggestCashbackReceipt(card.id, previousPeriod, txs, usedTxIds)
  return { previousPeriod, receipt, receiptTx, suggestion }
}

export interface ChecklistInput {
  cards: readonly CreditCard[]
  targets: readonly SpendTarget[]
  checks: readonly TargetCheck[]
  receipts: readonly CashbackReceipt[]
  txs: readonly CreditCardTransaction[]
  /** Thẻ có ít nhất một rule hoàn tiền. */
  cardIdsWithRules: ReadonlySet<string>
  nowISO: string
}

/**
 * Checklist mọi thẻ CÓ mục tiêu: thẻ còn mục chưa xong trước, hạn gần trước; thẻ đã xong hết xuống cuối.
 * Dòng trong thẻ giữ thứ tự của mục tiêu (`sort`, rồi nhãn) để tick không làm nhảy dòng.
 */
export function buildCardChecklist({ cards, targets, checks, receipts, txs, cardIdsWithRules, nowISO }: ChecklistInput): CardChecklist[] {
  const overrides = new Map(checks.map((c) => [`${c.targetId}|${c.periodStart}`, c.status]))
  const usedTxIds = new Set(receipts.flatMap((r) => (r.transactionId ? [r.transactionId] : [])))
  const result: CardChecklist[] = []

  for (const card of cards) {
    const own = targets.filter((t) => t.cardId === card.id)
    if (own.length === 0) continue
    own.sort((a, b) => a.sort - b.sort || a.label.localeCompare(b.label, 'vi'))

    const period = targetPeriod(card, nowISO)
    const rows = own.map((t) => computeTargetProgress(t, period, txs, overrides.get(`${t.id}|${period.key}`) ?? null))
    const hasAuto = rows.some((r) => r.auto)
    const unassignedMccCount = hasAuto ? txs.filter((tx) => !tx.mcc && isPeriodExpense(tx, card.id, period)).length : 0

    result.push({
      card, period, rows, unassignedMccCount,
      cashback: cardIdsWithRules.has(card.id) ? cashbackState(card, receipts, txs, usedTxIds, nowISO) : null,
      settled: rows.every((r) => r.status !== 'pending'),
    })
  }

  return result.sort((a, b) =>
    Number(a.settled) - Number(b.settled) || a.period.daysUntilClose - b.period.daysUntilClose)
}

/** Ngưỡng "sắp hết hạn" của header — trùng mức `urgent` của cycleUrgency. */
export const DUE_SOON_DAYS = 3

/** Đếm cho header tab "Mục tiêu". "Không cà" không tính vào tổng phải làm. */
export function summarizeChecklist(list: readonly CardChecklist[]) {
  const rows = list.flatMap((c) => c.rows)
  const active = rows.filter((r) => r.status !== 'skipped')
  return {
    done: active.filter((r) => r.status === 'done').length,
    total: active.length,
    dueSoon: list
      .filter((c) => c.period.daysUntilClose <= DUE_SOON_DAYS)
      .reduce((n, c) => n + c.rows.filter((r) => r.status === 'pending').length, 0),
    cashbackPending: list.filter((c) => c.cashback !== null && c.cashback.receipt === null).length,
  }
}
