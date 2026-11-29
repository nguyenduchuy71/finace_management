import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen, waitFor, within, fireEvent } from '@testing-library/react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'

vi.mock('@/services/ai-undo', () => ({ undoAiTransaction: vi.fn() }))
vi.mock('sonner', () => ({ toast: { success: vi.fn(), error: vi.fn() } }))

import { undoAiTransaction } from '@/services/ai-undo'
import { toast } from 'sonner'
import { AiResolvedBadge } from './AiResolvedBadge'

const daysAgo = (d: number) => new Date(Date.now() - d * 86_400_000).toISOString()

// Mount thật: hook + AlertDialog + QueryClient thật (chỉ service bị mock).
function mount(aiResolvedAt?: string | null) {
  const client = new QueryClient({ defaultOptions: { mutations: { retry: false } } })
  const spy = vi.spyOn(client, 'invalidateQueries')
  const view = render(
    <QueryClientProvider client={client}><AiResolvedBadge transactionId="tx-1" aiResolvedAt={aiResolvedAt} /></QueryClientProvider>,
  )
  return { ...view, spy }
}

beforeEach(() => vi.clearAllMocks())

describe('AiResolvedBadge', () => {
  it('giao dịch thường (null / thiếu) -> không hiện gì', () => {
    const a = mount(null)
    expect(a.container).toBeEmptyDOMElement()
    a.unmount()
    expect(mount(undefined).container).toBeEmptyDOMElement()
  })

  it('quá cửa sổ 7 ngày -> chỉ nhãn "AI", không có nút Hoàn tác', () => {
    mount(daysAgo(8))
    expect(screen.getByText('AI')).toBeInTheDocument()
    expect(screen.queryByRole('button')).toBeNull()
  })

  it('trong cửa sổ: xác nhận -> gọi undo, tải lại giao dịch/credit/hộp tin, toast thành công', async () => {
    vi.mocked(undoAiTransaction).mockResolvedValue(true)
    const { spy } = mount(daysAgo(1))
    fireEvent.click(screen.getByRole('button', { name: /hoàn tác/i }))
    const dialog = await screen.findByRole('alertdialog')
    expect(within(dialog).getByText(/hoàn lại 1 credit/)).toBeInTheDocument()
    fireEvent.click(within(dialog).getByRole('button', { name: /Hoàn tác \(hoàn 1 credit\)/ }))
    await waitFor(() => expect(undoAiTransaction).toHaveBeenCalledWith('tx-1'))
    await waitFor(() => expect(toast.success).toHaveBeenCalled())
    const keys = spy.mock.calls.map((c) => (c[0] as { queryKey: string[] }).queryKey[0])
    expect(keys).toEqual(expect.arrayContaining(['transactions', 'creditCardTransactions', 'unparsedMessages', 'credits']))
  })

  it('Giữ lại -> không gọi undo', async () => {
    mount(daysAgo(1))
    fireEvent.click(screen.getByRole('button', { name: /hoàn tác/i }))
    fireEvent.click(within(await screen.findByRole('alertdialog')).getByRole('button', { name: 'Giữ lại' }))
    await waitFor(() => expect(screen.queryByRole('alertdialog')).toBeNull())
    expect(undoAiTransaction).not.toHaveBeenCalled()
  })

  it('server báo 410 undo_expired -> toast lỗi với thông điệp riêng', async () => {
    vi.mocked(undoAiTransaction).mockRejectedValue({ code: 'undo_expired', message: 'Đã quá thời hạn hoàn tác giao dịch do AI ghi.' })
    mount(daysAgo(1))
    fireEvent.click(screen.getByRole('button', { name: /hoàn tác/i }))
    fireEvent.click(within(await screen.findByRole('alertdialog')).getByRole('button', { name: /Hoàn tác \(hoàn 1 credit\)/ }))
    await waitFor(() => expect(toast.error).toHaveBeenCalledWith('Đã quá thời hạn hoàn tác giao dịch do AI ghi.'))
  })

  it('refunded=false -> toast không nhắc hoàn credit', async () => {
    vi.mocked(undoAiTransaction).mockResolvedValue(false)
    mount(daysAgo(1))
    fireEvent.click(screen.getByRole('button', { name: /hoàn tác/i }))
    fireEvent.click(within(await screen.findByRole('alertdialog')).getByRole('button', { name: /Hoàn tác \(hoàn 1 credit\)/ }))
    await waitFor(() => expect(toast.success).toHaveBeenCalledWith('Đã hoàn tác. Tin đã quay lại hộp.'))
  })

  it('đang hoàn tác: nhãn bị khoá, bấm lần 2 không gọi undo thêm (không có lỗi 404 sau thành công)', async () => {
    let finish: (v: boolean) => void = () => {}
    vi.mocked(undoAiTransaction).mockReturnValue(new Promise<boolean>((r) => { finish = r }))
    mount(daysAgo(1))
    const badge = screen.getByRole('button', { name: /hoàn tác/i })
    fireEvent.click(badge)
    fireEvent.click(within(await screen.findByRole('alertdialog')).getByRole('button', { name: /Hoàn tác \(hoàn 1 credit\)/ }))
    await waitFor(() => expect(badge).toBeDisabled())
    fireEvent.click(badge)
    expect(screen.queryByRole('alertdialog')).toBeNull()
    expect(undoAiTransaction).toHaveBeenCalledTimes(1)
    finish(true)
    await waitFor(() => expect(toast.success).toHaveBeenCalled())
    expect(toast.error).not.toHaveBeenCalled()
  })
})
