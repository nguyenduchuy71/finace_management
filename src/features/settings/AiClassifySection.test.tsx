import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen, waitFor, fireEvent } from '@testing-library/react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { MemoryRouter } from 'react-router-dom'
import type { ReactNode } from 'react'

vi.mock('@/services/user-settings', async (orig) => ({
  ...(await orig<typeof import('@/services/user-settings')>()),
  getUserSettings: vi.fn(),
  updateAiPreferences: vi.fn(),
}))
vi.mock('sonner', () => ({ toast: { success: vi.fn(), error: vi.fn() } }))

import { getUserSettings, updateAiPreferences } from '@/services/user-settings'
import type { UserSettings } from '@/types/api-key'
import { AiClassifySection } from './AiClassifySection'

const settings = (over: Partial<UserSettings> = {}): UserSettings => ({
  ownerNames: [], privacyConsentAt: null, privacyPolicyVersion: '2026-12', suspendedAt: null,
  aiClassifyEnabled: false, aiAutowriteEnabled: false, aiConsentAt: null, ...over,
})

function renderSection() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } })
  const wrapper = ({ children }: { children: ReactNode }) => (
    <MemoryRouter><QueryClientProvider client={client}>{children}</QueryClientProvider></MemoryRouter>
  )
  render(<AiClassifySection />, { wrapper })
}

const parent = () => screen.findByRole('checkbox', { name: 'AI phân loại hộp tin' })
const child = () => screen.getByRole('checkbox', { name: /Cho phép AI tự ghi giao dịch/ })

beforeEach(() => {
  vi.clearAllMocks()
  vi.mocked(getUserSettings).mockResolvedValue(settings())
})

describe('AiClassifySection', () => {
  it('mặc định tắt; ô con bị vô hiệu khi cha tắt; có liên kết /privacy#ai', async () => {
    renderSection()
    expect(await parent()).not.toBeChecked()
    expect(child()).toBeDisabled()
    expect(screen.getByRole('link', { name: /Chi tiết quyền riêng tư/ })).toHaveAttribute('href', '/privacy#ai')
    expect(screen.queryByText(/Đồng ý lúc/)).not.toBeInTheDocument()
  })

  it('bật cha -> gọi service {classify:true, autowrite:false}, đọc lại và mở ô con', async () => {
    const saved = settings({ aiClassifyEnabled: true, aiConsentAt: '2026-11-29T03:00:00.000Z' })
    vi.mocked(updateAiPreferences).mockImplementation(async () => {
      vi.mocked(getUserSettings).mockResolvedValue(saved)
      return saved
    })
    renderSection()
    fireEvent.click(await parent())
    await waitFor(() => expect(updateAiPreferences).toHaveBeenCalledWith({ classify: true, autowrite: false }))
    await waitFor(() => expect(child()).toBeEnabled())
    expect(screen.getByText('Đồng ý lúc 29/11/2026')).toBeInTheDocument()
  })

  it('tắt cha khi con đang bật -> gửi autowrite:false', async () => {
    vi.mocked(getUserSettings).mockResolvedValue(settings({ aiClassifyEnabled: true, aiAutowriteEnabled: true }))
    vi.mocked(updateAiPreferences).mockResolvedValue(settings())
    renderSection()
    fireEvent.click(await parent())
    await waitFor(() => expect(updateAiPreferences).toHaveBeenCalledWith({ classify: false, autowrite: false }))
  })

  it('bật con -> gửi {classify:true, autowrite:true}', async () => {
    vi.mocked(getUserSettings).mockResolvedValue(settings({ aiClassifyEnabled: true }))
    vi.mocked(updateAiPreferences).mockResolvedValue(settings({ aiClassifyEnabled: true, aiAutowriteEnabled: true }))
    renderSection()
    await parent()
    fireEvent.click(child())
    await waitFor(() => expect(updateAiPreferences).toHaveBeenCalledWith({ classify: true, autowrite: true }))
  })

  it('lỗi lưu -> hiện thông điệp, trạng thái không đổi', async () => {
    vi.mocked(updateAiPreferences).mockRejectedValue({ code: '23514', message: 'Bật AI phân loại trước khi cho phép tự ghi.' })
    renderSection()
    fireEvent.click(await parent())
    expect(await screen.findByRole('alert')).toHaveTextContent('Bật AI phân loại trước khi cho phép tự ghi.')
    expect(await parent()).not.toBeChecked()
  })
})
