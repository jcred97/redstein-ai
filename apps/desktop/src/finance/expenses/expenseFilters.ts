export function defaultFilters(month: string) {
  return { month, day: '', through: '', category: '', merchant: '', method: '', provider: '', search: '' }
}

export type ExpenseFilters = ReturnType<typeof defaultFilters>
