import type { ExpenseFilters } from '../expenses/expenseFilters'

export const tabs = ['Dashboard', 'Expenses', 'Recurring', 'Billing', 'Categories', 'Payment Provider'] as const
export type Tab = typeof tabs[number]
export type GroupView = {
  groupId: string
  tab: Tab
  month: string
  categoryId?: string
  merchant?: string
  filters?: ExpenseFilters
  expenseId?: string
  payLater?: boolean
  scheduleId?: string
  fromReport?: boolean
}
