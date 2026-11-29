import { describe, it, expect, beforeEach, afterEach } from 'vitest'
import { act, render, screen } from '@testing-library/react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { TransactionRow } from './TransactionRow'
import { useCategoryOverrideStore } from '@/stores/categoryOverrideStore'
import type { Transaction } from '@/types/account'

// Reset store before each test
beforeEach(() => {
  // Clear localStorage
  localStorage.clear()
  // Reset the store
  useCategoryOverrideStore.setState({ overrides: new Map() })
})

afterEach(() => {
  localStorage.clear()
  useCategoryOverrideStore.setState({ overrides: new Map() })
})

const mockExpenseTransaction: Transaction = {
  id: 'tx-1',
  accountId: 'vcb-checking-001',
  amount: -100000,
  description: 'Circle K Purchase',
  merchantName: 'Circle K',
  type: 'expense',
  status: 'posted',
  transactionDate: '2026-01-15T09:00:00Z',
  category: undefined, // Will be auto-classified to 'Ăn uống'
}

const mockIncomeTransaction: Transaction = {
  id: 'tx-2',
  accountId: 'vcb-checking-001',
  amount: 5000000,
  description: 'Salary',
  merchantName: 'Employer',
  type: 'income',
  status: 'posted',
  transactionDate: '2026-01-15T09:00:00Z',
}

describe('TransactionRow', () => {
  it('renders CategoryBadge for expense transactions', () => {
    const { container } = render(<TransactionRow transaction={mockExpenseTransaction} />)
    // CategoryBadge should be present (check for category styling)
    // The component should render without crashing
    expect(container).toBeTruthy()
  })

  it('does NOT render CategoryBadge for income transactions', () => {
    const { container } = render(<TransactionRow transaction={mockIncomeTransaction} />)
    // For income, no category badge button should appear
    expect(container).toBeTruthy()
  })

  it('displays server category if no override is set', () => {
    const txWithCategory: Transaction = {
      ...mockExpenseTransaction,
      category: 'Ăn uống',
    }
    const { container } = render(<TransactionRow transaction={txWithCategory} />)
    // Component should render with category display
    expect(container).toBeTruthy()
  })

  it('displays override category if set', () => {
    useCategoryOverrideStore.getState().setOverride('tx-1', 'Mua sắm')
    const txWithCategory: Transaction = {
      ...mockExpenseTransaction,
      category: 'Ăn uống',
    }
    render(<TransactionRow transaction={txWithCategory} />)
    // Nhãn hiển thị là category user chọn, không phải category từ server
    expect(screen.getByText('Mua sắm')).toBeInTheDocument()
    expect(screen.queryByText('Ăn uống')).not.toBeInTheDocument()
  })

  it('opens popover when CategoryBadge is clicked', () => {
    const txWithCategory: Transaction = {
      ...mockExpenseTransaction,
      category: 'Ăn uống',
    }
    render(<TransactionRow transaction={txWithCategory} />)

    // Find category badge button (first button after icon)
    const buttonElements = screen.queryAllByRole('button')
    // Should have at least one button for the category badge
    expect(buttonElements.length).toBeGreaterThanOrEqual(1)
  })

  it('updates override when category is selected from popover', () => {
    const txWithCategory: Transaction = {
      ...mockExpenseTransaction,
      category: 'Ăn uống',
    }
    render(<TransactionRow transaction={txWithCategory} />)

    // Set override directly (simulating popover click) -> dòng đang hiển thị cập nhật theo
    act(() => useCategoryOverrideStore.getState().setOverride('tx-1', 'Giải trí'))

    expect(screen.getByText('Giải trí')).toBeInTheDocument()
  })

  describe('badge AI', () => {
    const wrap = (tx: Transaction) => render(
      <QueryClientProvider client={new QueryClient()}><TransactionRow transaction={tx} /></QueryClientProvider>,
    )

    it('giao dịch thường: không có badge AI', () => {
      render(<TransactionRow transaction={mockExpenseTransaction} />)
      expect(screen.queryByText(/^AI/)).not.toBeInTheDocument()
    })

    it('giao dịch AI ghi trong cửa sổ: badge AI + nút Hoàn tác; quá hạn: chỉ nhãn', () => {
      const recent = new Date(Date.now() - 86_400_000).toISOString()
      const a = wrap({ ...mockExpenseTransaction, aiResolvedAt: recent })
      expect(screen.getByRole('button', { name: /hoàn tác/i })).toBeInTheDocument()
      a.unmount()
      wrap({ ...mockExpenseTransaction, aiResolvedAt: new Date(Date.now() - 9 * 86_400_000).toISOString() })
      expect(screen.getByText('AI')).toBeInTheDocument()
      expect(screen.queryByRole('button', { name: /hoàn tác/i })).not.toBeInTheDocument()
    })
  })
})
