import { describe, it, expect, vi, beforeEach } from 'vitest'
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import React from 'react'

// Mount THẬT useTargetChecklist + mọi component con; chỉ giả tầng service.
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

import { toast } from 'sonner'
import { getCreditCards } from '@/services/creditCards'
import { listSpendTargets } from '@/services/spend-targets'
import {
  listTargetChecks, listCashbackReceipts, setCashbackReceipt, clearCashbackReceipt,
} from '@/services/spend-target-period-state'
import { getCardsPeriodActivity } from '@/services/card-period-activity'
import { listCardIdsWithCashbackRules } from '@/services/cashbackRules'
import { mockCreditCards } from '@/test/fixtures/creditCards'
import type { CreditCard, CreditCardTransaction } from '@/types/creditCard'
import type { SpendTarget } from '@/types/spend-target'
import { previousTargetPeriod, targetPeriod } from '@/utils/spend-target-period'
import { TargetChecklist } from './TargetChecklist'

const nowISO = () => new Date().toISOString()
const cardA: CreditCard = { ...mockCreditCards[0], id: 'A', cardName: 'Thẻ A' }
const cardB: CreditCard = { ...mockCreditCards[1], id: 'B', cardName: 'Thẻ B', targetPeriod: 'calendar_month' }
const cardC: CreditCard = { ...mockCreditCards[1], id: 'C', cardName: 'Thẻ C', cardNumber: '****0003' }
const tA: SpendTarget = { id: 'gA', cardId: 'A', label: 'Ăn uống A', targetAmount: 1_000_000, minTxCount: null, mccs: ['5812'], note: null, sort: 0 }
const tB: SpendTarget = { ...tA, id: 'gB', cardId: 'B', label: 'Tay B', mccs: [] }
const cashbackTx: CreditCardTransaction = {
  id: 'cb1', cardId: 'A', amount: 45_000, description: '', merchantName: 'Hoàn tiền', kind: 'cashback',
  type: 'payment', status: 'posted', transactionDate: nowISO(),
}

function renderChecklist() {
  const onManageTargets = vi.fn()
  const client = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } })
  const wrapper = ({ children }: { children: React.ReactNode }) => React.createElement(QueryClientProvider, { client }, children)
  render(<TargetChecklist onManageTargets={onManageTargets} />, { wrapper })
  return { onManageTargets }
}
const group = (name: string) => screen.getByText(name).closest('li') as HTMLElement

beforeEach(() => {
  vi.resetAllMocks()
  vi.mocked(getCreditCards).mockResolvedValue({ data: [cardA, cardB, cardC], nextCursor: null, total: 3 })
  vi.mocked(listSpendTargets).mockResolvedValue([tA, tB])
  vi.mocked(listTargetChecks).mockResolvedValue([])
  vi.mocked(listCashbackReceipts).mockResolvedValue([])
  vi.mocked(getCardsPeriodActivity).mockResolvedValue([cashbackTx])
  vi.mocked(listCardIdsWithCashbackRules).mockResolvedValue(['A', 'B', 'C'])
  vi.mocked(setCashbackReceipt).mockResolvedValue()
  vi.mocked(clearCashbackReceipt).mockResolvedValue()
})

describe('TargetChecklist (mount thật)', () => {
  it('nhóm theo thẻ có mục tiêu, header đếm, ghi chú thẻ chưa có mục tiêu', async () => {
    renderChecklist()
    expect(await screen.findByText(/mục xong/)).toHaveTextContent('0/2 mục xong')
    expect(screen.getByText(/thẻ chưa nhận hoàn tiền/)).toHaveTextContent('2 thẻ chưa nhận hoàn tiền')
    expect(screen.getByText('Thẻ A')).toBeInTheDocument()
    expect(screen.getByText('Thẻ B')).toBeInTheDocument()
    expect(screen.queryByText('Thẻ C')).not.toBeInTheDocument()
    expect(screen.getByText('1 thẻ chưa có mục tiêu.')).toBeInTheDocument()
    expect(within(group('Thẻ B')).getByText(/Theo tháng/)).toBeInTheDocument()
  })

  it('thẻ chưa có rule hoàn tiền: không hiện dòng hoàn tiền, không đếm vào header', async () => {
    vi.mocked(listCardIdsWithCashbackRules).mockResolvedValue(['A'])
    renderChecklist()
    expect(await screen.findByText(/thẻ chưa nhận hoàn tiền/)).toHaveTextContent('1 thẻ chưa nhận hoàn tiền')
    expect(within(group('Thẻ A')).getByText(/Có khoản hoàn/)).toBeInTheDocument()
    expect(within(group('Thẻ B')).queryByText(/Hoàn tiền kỳ trước/)).not.toBeInTheDocument()
    expect(within(group('Thẻ B')).queryByRole('button', { name: /hoàn tiền/ })).not.toBeInTheDocument()
  })

  it('gợi ý hoàn tiền: Xác nhận gửi đúng GD và khoá kỳ TRƯỚC', async () => {
    const u = userEvent.setup()
    renderChecklist()
    const row = await screen.findByText(/Có khoản hoàn/)
    expect(row).toHaveTextContent('45.000')
    await u.click(screen.getByRole('button', { name: 'Xác nhận đã nhận hoàn tiền kỳ trước — Thẻ A' }))
    await waitFor(() => expect(setCashbackReceipt).toHaveBeenCalledWith('A', previousTargetPeriod(cardA, nowISO()).key, 'cb1'))
  })

  it('không có gợi ý: Đánh dấu đã nhận gửi null (tick tay)', async () => {
    const u = userEvent.setup()
    renderChecklist()
    await u.click(await screen.findByRole('button', { name: 'Đánh dấu đã nhận hoàn tiền kỳ trước — Thẻ B' }))
    await waitFor(() => expect(setCashbackReceipt).toHaveBeenCalledWith('B', previousTargetPeriod(cardB, nowISO()).key, null))
  })

  it('đã nhận: hiện số tiền, Bỏ đánh dấu xoá receipt', async () => {
    const u = userEvent.setup()
    vi.mocked(listCashbackReceipts).mockResolvedValue([
      { cardId: 'A', periodStart: previousTargetPeriod(cardA, nowISO()).key, transactionId: 'cb1' },
    ])
    renderChecklist()
    expect((await screen.findByText('Đã nhận')).parentElement).toHaveTextContent('+đ 45.000')
    await u.click(screen.getByRole('button', { name: 'Bỏ đánh dấu đã nhận hoàn tiền — Thẻ A' }))
    await waitFor(() => expect(clearCashbackReceipt).toHaveBeenCalledWith('A', previousTargetPeriod(cardA, nowISO()).key))
  })

  it('lỗi xác nhận (GD đã gắn kỳ khác) -> toast thông điệp của service', async () => {
    const u = userEvent.setup()
    vi.mocked(setCashbackReceipt).mockRejectedValue({ code: '23505', message: 'Khoản hoàn tiền này đã được xác nhận cho kỳ khác.' })
    renderChecklist()
    await u.click(await screen.findByRole('button', { name: 'Xác nhận đã nhận hoàn tiền kỳ trước — Thẻ A' }))
    await waitFor(() => expect(toast.error).toHaveBeenCalledWith('Khoản hoàn tiền này đã được xác nhận cho kỳ khác.'))
  })

  it('thẻ xong hết (Không cà) thu gọn xuống cuối', async () => {
    vi.mocked(listTargetChecks).mockResolvedValue([{ targetId: 'gA', periodStart: targetPeriod(cardA, nowISO()).key, status: 'skipped' }])
    renderChecklist()
    await screen.findByText('Thẻ A')
    const items = screen.getAllByRole('listitem').filter((li) => li.parentElement?.parentElement?.className.includes('space-y-3'))
    expect(items.map((li) => li.querySelector('p')?.textContent)).toEqual([expect.stringContaining('Thẻ B'), expect.stringContaining('Thẻ A')])
    expect(group('Thẻ A').querySelector('details')).not.toHaveAttribute('open')

    // Hoàn tiền kỳ trước chưa nhận vẫn hiện ngoài phần thu gọn
    expect(within(group('Thẻ A')).getByRole('button', { name: 'Xác nhận đã nhận hoàn tiền kỳ trước — Thẻ A' })).toBeVisible()
  })

  it('chưa có mục tiêu nào: EmptyState + nút về Từng thẻ, không tải GD', async () => {
    const u = userEvent.setup()
    vi.mocked(listSpendTargets).mockResolvedValue([])
    const { onManageTargets } = renderChecklist()
    await u.click(await screen.findByRole('button', { name: 'Đến mục Từng thẻ' }))
    expect(onManageTargets).toHaveBeenCalled()
    expect(getCardsPeriodActivity).not.toHaveBeenCalled()
  })

  it('lỗi tải: khối lỗi + Thử lại, không hiện EmptyState', async () => {
    vi.mocked(listSpendTargets).mockRejectedValue(new Error('net'))
    renderChecklist()
    expect(await screen.findByText('Không tải được mục tiêu')).toBeInTheDocument()
    expect(screen.queryByText('Chưa có mục tiêu cà thẻ nào')).not.toBeInTheDocument()
    expect(screen.queryByRole('searchbox', { name: 'Tìm thẻ' })).not.toBeInTheDocument()
  })
})

describe('TargetChecklist — tìm thẻ', () => {
  const search = async () => screen.findByRole('searchbox', { name: 'Tìm thẻ' })

  it('gõ tên thẻ không dấu: chỉ còn thẻ khớp, tóm tắt tính theo danh sách đã lọc', async () => {
    renderChecklist()
    fireEvent.change(await search(), { target: { value: 'the a' } })
    expect(screen.getByText('Thẻ A')).toBeInTheDocument()
    expect(screen.queryByText('Thẻ B')).not.toBeInTheDocument()
    expect(screen.getByText(/Đang hiện/)).toHaveTextContent('Đang hiện 1/2 thẻ')
    expect(screen.getByText(/mục xong/)).toHaveTextContent('0/1 mục xong')
    expect(screen.getByText(/thẻ chưa nhận hoàn tiền/)).toHaveTextContent('1 thẻ chưa nhận hoàn tiền')
    // Hint theo tổng, không theo bộ lọc
    expect(screen.getByText('1 thẻ chưa có mục tiêu.')).toBeInTheDocument()
  })

  it('khớp 4 số cuối và tên ngân hàng', async () => {
    renderChecklist()
    fireEvent.change(await search(), { target: { value: '3456' } })
    expect(screen.getByText('Thẻ B')).toBeInTheDocument()
    expect(screen.queryByText('Thẻ A')).not.toBeInTheDocument()

    fireEvent.change(screen.getByRole('searchbox', { name: 'Tìm thẻ' }), { target: { value: 'techcom' } })
    expect(screen.getByText('Thẻ A')).toBeInTheDocument()
    expect(screen.queryByText('Thẻ B')).not.toBeInTheDocument()
  })

  it('không khớp: thông báo riêng (không phải EmptyState chưa có mục tiêu), Xoá tìm kiếm khôi phục', async () => {
    const u = userEvent.setup()
    renderChecklist()
    fireEvent.change(await search(), { target: { value: 'sacombank' } })
    expect(screen.getByText('Không có thẻ khớp “sacombank”')).toBeInTheDocument()
    expect(screen.queryByText('Chưa có mục tiêu cà thẻ nào')).not.toBeInTheDocument()
    expect(screen.queryByText(/mục xong/)).not.toBeInTheDocument()

    await u.click(screen.getByRole('button', { name: 'Xoá tìm kiếm' }))
    expect(screen.getByText('Thẻ A')).toBeInTheDocument()
    expect(screen.getByText('Thẻ B')).toBeInTheDocument()
    expect(screen.queryByText(/Đang hiện/)).not.toBeInTheDocument()
    expect(screen.getByRole('searchbox', { name: 'Tìm thẻ' })).toHaveValue('')
  })

  it('nút xoá trong ô tìm: xoá query và giữ focus ở ô tìm', async () => {
    const u = userEvent.setup()
    renderChecklist()
    const box = await search()
    fireEvent.change(box, { target: { value: 'the a' } })
    await u.click(screen.getByRole('button', { name: 'Xoá nội dung ô tìm' }))
    expect(box).toHaveValue('')
    expect(box).toHaveFocus()
    expect(screen.getByText('Thẻ B')).toBeInTheDocument()
  })

  it('chưa có mục tiêu nào: không hiện ô tìm', async () => {
    vi.mocked(listSpendTargets).mockResolvedValue([])
    renderChecklist()
    await screen.findByText('Chưa có mục tiêu cà thẻ nào')
    expect(screen.queryByRole('searchbox', { name: 'Tìm thẻ' })).not.toBeInTheDocument()
  })
})
