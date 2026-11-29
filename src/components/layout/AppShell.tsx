import { Outlet } from 'react-router-dom'
import { AppHeader } from './AppHeader'
import { MobileTabBar } from './MobileTabBar'
import { SuspendedBanner } from '@/features/settings/SuspendedBanner'

// Trợ lý chat AI (features/chatbot) đã TẮT 2026-11-29: không mount ChatButton/ChatPanel.
// Phân loại bằng AI chuyển sang chạy phía server (plans/261129-0845-ai-nightly-unparsed-classifier).
export function AppShell() {
  return (
    <div className="min-h-screen bg-background text-foreground">
      <AppHeader />
      {/* pb dưới cùng: chừa chỗ cho MobileTabBar (h-16) + safe-area để nội dung cuối trang không nằm dưới thanh tab. */}
      <main className="max-w-5xl mx-auto section-padding-x pt-6 pb-[calc(5.5rem+env(safe-area-inset-bottom))] md:pb-8 section-spacing">
        <SuspendedBanner />
        <Outlet />
      </main>
      <MobileTabBar />
    </div>
  )
}
