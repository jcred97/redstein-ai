import { sampleGroups } from './sampleData'

export function GroupSwitcher({ groupId, onChange }: { groupId?: string; onChange: (id: string) => void }) {
  const title = sampleGroups.find(group => group.id === groupId)?.name ?? 'All Expense Groups'
  return (
    <h1 className="group-switcher" aria-label={title}>
      {title}
      <select aria-label="Switch expense group" value={groupId ?? ''}
        onChange={event => onChange(event.currentTarget.value)}>
        <option value="">All Expense Groups</option>
        {sampleGroups.map(group => <option key={group.id} value={group.id}>{group.name}</option>)}
      </select>
    </h1>
  )
}
