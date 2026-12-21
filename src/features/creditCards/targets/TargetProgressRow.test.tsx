import { describe, it, expect, vi } from 'vitest'
import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import type { SpendTarget } from '@/types/spend-target'
import type { TargetProgress } from '@/utils/spend-target-progress'
import { TargetProgressRow } from './TargetProgressRow'

const target = (p: Partial<SpendTarget> = {}): SpendTarget => ({
  id: 'g1', cardId: 'c1', label: 'Ăn uống', targetAmount: 3_000_000, minTxCount: null, mccs: ['5812'], note: null, sort: 0, ...p,
})
const progress = (p: Partial<TargetProgress> = {}): TargetProgress => ({
  target: target(), auto: true, override: null, status: 'pending', spend: 1_000_000, count: 2, remaining: 2_000_000, ...p,
})

function renderRow(p: Partial<TargetProgress> = {}) {
  const onChangeStatus = vi.fn()
  render(<ul><TargetProgressRow progress={progress(p)} onChangeStatus={onChangeStatus} /></ul>)
  return { onChangeStatus }
}

describe('TargetProgressRow', () => {
  it('mục tiêu MCC chưa xong: thanh tiến độ, đã chi / mục tiêu, còn lại, chip MCC', () => {
    renderRow()
    expect(screen.getByText('Chưa xong')).toBeInTheDocument()
    expect(screen.getByRole('progressbar', { name: 'Tiến độ chi tiêu — Ăn uống' })).toHaveAttribute('aria-valuenow', '33')
    expect(screen.getByText(/Đã chi/).textContent).toMatch(/1\.000\.000.*3\.000\.000.*còn.*2\.000\.000/)
    expect(within(screen.getByRole('list', { name: 'MCC áp dụng' })).getByText(/5812/)).toBeInTheDocument()
  })

  it('đã đủ: chip Đã xong, không hiện "còn"', () => {
    renderRow({ status: 'done', spend: 3_500_000, remaining: 0 })
    expect(screen.getAllByText('Đã xong')).toHaveLength(2) // chip + nút trạng thái
    expect(screen.queryByText(/còn/)).not.toBeInTheDocument()
  })

  it('chỉ số giao dịch: hiện n/min, không có thanh tiến độ', () => {
    renderRow({ target: target({ targetAmount: null, minTxCount: 5 }), remaining: null, count: 2 })
    expect(screen.getByText('2/5')).toBeInTheDocument()
    expect(screen.queryByRole('progressbar')).not.toBeInTheDocument()
  })

  it('mục tiêu tay: "Theo dõi tay", lựa chọn đầu là "Chưa xong"', () => {
    renderRow({ target: target({ mccs: [], minTxCount: 3 }), auto: false, spend: 0, count: 0 })
    expect(screen.getByText(/Theo dõi tay/)).toBeInTheDocument()
    expect(screen.getByText(/tối thiểu 3 giao dịch/)).toBeInTheDocument()
    const group = screen.getByRole('radiogroup', { name: 'Trạng thái kỳ này — Ăn uống' })
    expect(within(group).getAllByRole('radio').map((r) => r.textContent)).toEqual(['Chưa xong', 'Đã xong', 'Không cà'])
  })

  it('override skipped: nút "Không cà" đang chọn; chọn "Tự động" gửi null', async () => {
    const u = userEvent.setup()
    const { onChangeStatus } = renderRow({ override: 'skipped', status: 'skipped' })
    expect(screen.getByRole('radio', { name: 'Không cà' })).toHaveAttribute('aria-checked', 'true')
    await u.click(screen.getByRole('radio', { name: 'Tự động' }))
    expect(onChangeStatus).toHaveBeenCalledWith(null)
  })

  it('bấm lựa chọn đang bật không gửi gì; bấm "Đã xong" gửi done', async () => {
    const u = userEvent.setup()
    const { onChangeStatus } = renderRow()
    await u.click(screen.getByRole('radio', { name: 'Tự động' }))
    expect(onChangeStatus).not.toHaveBeenCalled()
    await u.click(screen.getByRole('radio', { name: 'Đã xong' }))
    expect(onChangeStatus).toHaveBeenCalledWith('done')
  })

  it('bàn phím: chỉ lựa chọn đang bật trong thứ tự Tab; mũi tên phải chọn lựa chọn kế', async () => {
    const u = userEvent.setup()
    const { onChangeStatus } = renderRow()
    expect(screen.getAllByRole('radio').map((r) => r.tabIndex)).toEqual([0, -1, -1])
    await u.tab()
    expect(screen.getByRole('radio', { name: 'Tự động' })).toHaveFocus()
    await u.keyboard('{ArrowRight}')
    expect(onChangeStatus).toHaveBeenCalledWith('done')
    expect(screen.getByRole('radio', { name: 'Đã xong' })).toHaveFocus()
    await u.keyboard('{ArrowLeft}{ArrowLeft}')
    expect(onChangeStatus).toHaveBeenLastCalledWith('skipped') // vòng về cuối
  })
})
