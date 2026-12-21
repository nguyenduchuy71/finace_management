import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen, waitFor, fireEvent, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import React from 'react'

vi.mock('@/services/spend-targets', () => ({
  listSpendTargets: vi.fn(), saveSpendTarget: vi.fn(), deleteSpendTarget: vi.fn(),
}))
vi.mock('sonner', () => ({ toast: { success: vi.fn(), error: vi.fn() } }))

import { listSpendTargets, saveSpendTarget, deleteSpendTarget } from '@/services/spend-targets'
import { mockCreditCards } from '@/test/fixtures/creditCards'
import type { SpendTarget } from '@/types/spend-target'
import { SpendTargetsEditorDialog } from './SpendTargetsEditorDialog'

const card = mockCreditCards[0]
const existing: SpendTarget = {
  id: 'g1', cardId: card.id, label: 'Ăn uống', targetAmount: 3_000_000, minTxCount: null, mccs: ['5812'], note: 'Thứ 6', sort: 0,
}
const other: SpendTarget = { ...existing, id: 'g2', cardId: 'other-card', label: 'Thẻ khác' }

function renderEditor() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } })
  const wrapper = ({ children }: { children: React.ReactNode }) => React.createElement(QueryClientProvider, { client }, children)
  render(<SpendTargetsEditorDialog card={card} open onOpenChange={vi.fn()} />, { wrapper })
}
const setField = (label: string, value: string) => fireEvent.change(screen.getByLabelText(label), { target: { value } })

beforeEach(() => {
  vi.resetAllMocks()
  vi.mocked(listSpendTargets).mockResolvedValue([existing, other])
  vi.mocked(saveSpendTarget).mockResolvedValue(existing)
  vi.mocked(deleteSpendTarget).mockResolvedValue()
})

describe('SpendTargetsEditorDialog', () => {
  it('chỉ liệt kê mục tiêu của thẻ đang mở', async () => {
    renderEditor()
    expect(await screen.findByText('Ăn uống')).toBeInTheDocument()
    expect(screen.queryByText('Thẻ khác')).not.toBeInTheDocument()
    expect(screen.getByText(/chi đ 3\.000\.000\/kỳ · MCC 5812/)).toBeInTheDocument()
  })

  it('thêm: thiếu cả số tiền lẫn số GD -> báo lỗi, không gọi service', async () => {
    const u = userEvent.setup()
    renderEditor()
    await u.click(await screen.findByRole('button', { name: 'Thêm mục tiêu' }))
    setField('Tên mục tiêu', 'Siêu thị')
    await u.click(screen.getByRole('button', { name: 'Thêm mục tiêu' }))
    expect(await screen.findByText('Cần số tiền hoặc số giao dịch tối thiểu')).toBeInTheDocument()
    expect(saveSpendTarget).not.toHaveBeenCalled()
  })

  it('thêm: gửi giá trị chuẩn hoá kèm MCC chọn từ picker (bỏ trùng)', async () => {
    const u = userEvent.setup()
    renderEditor()
    await u.click(await screen.findByRole('button', { name: 'Thêm mục tiêu' }))
    setField('Tên mục tiêu', 'Siêu thị')
    setField('Số tiền cần chi / kỳ (đ)', '2.000.000')
    const searchAndFind = async () => {
      await u.click(screen.getByLabelText('MCC (tuỳ chọn)'))
      fireEvent.change(screen.getByRole('combobox', { name: 'Tìm MCC' }), { target: { value: '5411' } })
      return screen.findByRole('option', { name: /^5411/ })
    }
    await u.click(await searchAndFind())
    expect(within(screen.getByRole('list', { name: 'MCC đã chọn' })).getAllByRole('listitem')).toHaveLength(1)
    // Mở lại: mã đã chọn bị khoá (không thêm trùng)
    expect(await searchAndFind()).toHaveAttribute('aria-disabled', 'true')
    await u.keyboard('{Escape}')
    await u.click(screen.getByRole('button', { name: 'Thêm mục tiêu' }))
    await waitFor(() => expect(saveSpendTarget).toHaveBeenCalledWith(card.id, null, {
      label: 'Siêu thị', targetAmount: 2_000_000, minTxCount: null, mccs: ['5411'], note: null,
    }))
    expect(await screen.findByRole('button', { name: 'Thêm mục tiêu' })).toBeInTheDocument() // về danh sách
  })

  it('sửa: điền sẵn, bỏ chip MCC thành mục tiêu tay, gửi đúng id', async () => {
    const u = userEvent.setup()
    renderEditor()
    await u.click(await screen.findByRole('button', { name: 'Sửa mục tiêu Ăn uống' }))
    expect(screen.getByLabelText('Tên mục tiêu')).toHaveValue('Ăn uống')
    expect(screen.getByLabelText('Ghi chú')).toHaveValue('Thứ 6')
    await u.click(screen.getByRole('button', { name: 'Bỏ MCC 5812' }))
    await u.click(screen.getByRole('button', { name: 'Lưu mục tiêu' }))
    await waitFor(() => expect(saveSpendTarget).toHaveBeenCalledWith(card.id, 'g1', expect.objectContaining({ mccs: [], note: 'Thứ 6' })))
  })

  it('xoá cần bấm xác nhận lần hai', async () => {
    const u = userEvent.setup()
    renderEditor()
    await u.click(await screen.findByRole('button', { name: 'Xoá mục tiêu Ăn uống' }))
    expect(deleteSpendTarget).not.toHaveBeenCalled()
    await u.click(screen.getByRole('button', { name: 'Xác nhận xoá mục tiêu Ăn uống' }))
    await waitFor(() => expect(deleteSpendTarget).toHaveBeenCalledWith('g1'))
  })

  it('lỗi lưu: hiện thông điệp của service, giữ form', async () => {
    const u = userEvent.setup()
    vi.mocked(saveSpendTarget).mockRejectedValue({ code: '42501', message: 'Không lưu được mục tiêu cho thẻ này.' })
    renderEditor()
    await u.click(await screen.findByRole('button', { name: 'Sửa mục tiêu Ăn uống' }))
    await u.click(screen.getByRole('button', { name: 'Lưu mục tiêu' }))
    expect(await screen.findByText('Không lưu được mục tiêu cho thẻ này.')).toBeInTheDocument()
    expect(screen.getByLabelText('Tên mục tiêu')).toBeInTheDocument()
  })
})
