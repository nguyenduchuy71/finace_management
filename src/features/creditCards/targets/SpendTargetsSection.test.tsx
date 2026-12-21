import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import React from 'react'

// Mount THẬT useTargetChecklist (ghép 5 query + useNow), chỉ giả tầng service.
vi.mock('@/services/creditCards', () => ({ getCreditCards: vi.fn() }))
vi.mock('@/services/spend-targets', () => ({
  listSpendTargets: vi.fn(), saveSpendTarget: vi.fn(), deleteSpendTarget: vi.fn(),
}))
vi.mock('@/services/spend-target-period-state', () => ({
  listTargetChecks: vi.fn(), setTargetCheck: vi.fn(), listCashbackReceipts: vi.fn(),
  setCashbackReceipt: vi.fn(), clearCashbackReceipt: vi.fn(),
}))
vi.mock('@/services/card-period-activity', () => ({ getCardsPeriodActivity: vi.fn() }))
vi.mock('@/services/cashbackRules', () => ({ listCardIdsWithCashbackRules: vi.fn() }))
vi.mock('sonner', () => ({ toast: { success: vi.fn(), error: vi.fn() } }))

import { getCreditCards } from '@/services/creditCards'
import { listSpendTargets } from '@/services/spend-targets'
import { listTargetChecks, setTargetCheck, listCashbackReceipts } from '@/services/spend-target-period-state'
import { getCardsPeriodActivity } from '@/services/card-period-activity'
import { listCardIdsWithCashbackRules } from '@/services/cashbackRules'
import { mockCreditCards } from '@/test/fixtures/creditCards'
import type { CreditCardTransaction } from '@/types/creditCard'
import type { SpendTarget } from '@/types/spend-target'
import { targetPeriod } from '@/utils/spend-target-period'
import { SpendTargetsSection } from './SpendTargetsSection'

const card = mockCreditCards[0]
const target: SpendTarget = {
  id: 'g1', cardId: card.id, label: 'Ăn uống', targetAmount: 1_000_000, minTxCount: null, mccs: ['5812'], note: null, sort: 0,
}
const tx = (p: Partial<CreditCardTransaction>): CreditCardTransaction => ({
  id: 't1', cardId: card.id, amount: -400_000, description: '', merchantName: 'Quán', mcc: '5812', kind: 'normal',
  type: 'purchase', status: 'posted', transactionDate: new Date().toISOString(), ...p,
})

function renderSection() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } })
  const wrapper = ({ children }: { children: React.ReactNode }) => React.createElement(QueryClientProvider, { client }, children)
  render(<SpendTargetsSection card={card} />, { wrapper })
}

beforeEach(() => {
  vi.resetAllMocks()
  vi.mocked(getCreditCards).mockResolvedValue({ data: mockCreditCards, nextCursor: null, total: 2 })
  vi.mocked(listSpendTargets).mockResolvedValue([target])
  vi.mocked(listTargetChecks).mockResolvedValue([])
  vi.mocked(listCashbackReceipts).mockResolvedValue([])
  vi.mocked(getCardsPeriodActivity).mockResolvedValue([tx({}), tx({ id: 't2', mcc: undefined, amount: -50_000 })])
  vi.mocked(listCardIdsWithCashbackRules).mockResolvedValue([])
  vi.mocked(setTargetCheck).mockResolvedValue()
})

describe('SpendTargetsSection (mount thật hook)', () => {
  it('tính tiến độ từ GD kỳ, báo GD chưa gán MCC; query kỳ chỉ cho thẻ có mục tiêu', async () => {
    renderSection()
    expect(await screen.findByText(/Đã chi/)).toHaveTextContent(/400\.000.*1\.000\.000.*còn.*600\.000/)
    expect(screen.getByText(/1 giao dịch kỳ này chưa gán MCC/)).toBeInTheDocument()
    const p = targetPeriod(card, new Date().toISOString())
    expect(getCardsPeriodActivity).toHaveBeenCalledTimes(1)
    expect(getCardsPeriodActivity).toHaveBeenCalledWith(p.startISO, p.endISO)
    expect(listTargetChecks).toHaveBeenCalledWith([p.key])
  })

  it('đánh dấu "Không cà" ghi override cho đúng khoá kỳ', async () => {
    const u = userEvent.setup()
    renderSection()
    await u.click(await screen.findByRole('radio', { name: 'Không cà' }))
    const key = targetPeriod(card, new Date().toISOString()).key
    await waitFor(() => expect(setTargetCheck).toHaveBeenCalledWith('g1', key, 'skipped'))
  })

  it('thẻ chưa có mục tiêu: lời mời, không tải GD kỳ', async () => {
    vi.mocked(listSpendTargets).mockResolvedValue([])
    renderSection()
    expect(await screen.findByText(/Chưa có mục tiêu cho thẻ này/)).toBeInTheDocument()
    expect(getCardsPeriodActivity).not.toHaveBeenCalled()
  })

  it('lỗi tải: báo lỗi + Thử lại, KHÔNG hiện như "chưa có mục tiêu"', async () => {
    vi.mocked(getCardsPeriodActivity).mockRejectedValue(new Error('net'))
    renderSection()
    expect(await screen.findByText('Không tải được mục tiêu.')).toBeInTheDocument()
    expect(screen.queryByText(/Chưa có mục tiêu/)).not.toBeInTheDocument()
    vi.mocked(getCardsPeriodActivity).mockResolvedValue([])
    await userEvent.setup().click(screen.getByRole('button', { name: 'Thử lại' }))
    expect(await screen.findByText(/Đã chi/)).toBeInTheDocument()
  })
})
