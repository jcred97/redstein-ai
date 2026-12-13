import { amount } from './format'
import { GroupSwitcher } from './GroupSwitcher'
import { getSampleCategories, sampleGroups } from './sampleData'
import { useSampleExpenses } from './sampleExpenses'
import './ExpenseGroups.css'

export function ExpenseGroups({ onOpen }: { onOpen: (id: string) => void }) {
  const { expenses } = useSampleExpenses()

  return (
    <div className="finance-frame">
      <header>
        <GroupSwitcher onChange={onOpen} />
        <span>Sample data</span>
      </header>
      <ul className="finance-group-list">
        {sampleGroups.map(group => {
          const records = expenses.filter(expense => expense.groupId === group.id)
          const total = records.reduce((sum, expense) => sum + expense.amountCentavos, 0)
          const categories = getSampleCategories(group.id).size
          return (
            <li key={group.id}>
              <button type="button" aria-label={group.name} aria-describedby={`group-summary-${group.id}`}
                onClick={() => onOpen(group.id)}>
                <span className="finance-group-name">{group.name}</span>
                <span id={`group-summary-${group.id}`}>
                  <strong>{amount(total)}</strong>
                  <span className="finance-group-counts">
                    {categories} {categories === 1 ? 'category' : 'categories'}
                    <span aria-hidden="true">·</span>
                    {records.length} {records.length === 1 ? 'expense' : 'expenses'}
                  </span>
                </span>
              </button>
            </li>
          )
        })}
      </ul>
    </div>
  )
}
