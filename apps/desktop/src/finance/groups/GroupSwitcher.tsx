import { useSampleExpenses } from '../sample/sampleExpenses'
import './GroupSwitcher.css'

export function GroupSwitcher({ groupId, onChange }: { groupId?: string; onChange: (id: string) => void }) {
  const { groups } = useSampleExpenses()
  const title = groups.find(group => group.id === groupId)?.name ?? 'All Expense Groups'
  return (
    <h1 className="group-switcher" aria-label={title}>
      {title}
      <select aria-label="Switch expense group" value={groupId ?? ''}
        onChange={event => onChange(event.currentTarget.value)}>
        <option value="">All Expense Groups</option>
        {groups.map(group => <option key={group.id} value={group.id}>{group.name}</option>)}
      </select>
    </h1>
  )
}
