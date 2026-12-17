import { useEffect, useId, useRef, useState } from 'react'
import { amount } from '../format'
import { GroupSwitcher } from './GroupSwitcher'
import { GroupDialog, type GroupAction } from './GroupDialog'
import { useSampleExpenses } from '../sample/sampleExpenses'
import './ExpenseGroups.css'

type SettingsProps = {
  group: { id: string; name: string }
  onDuplicate: (id: string) => void
  onDelete: () => void
  onList?: boolean
}

export function GroupSettings({ group, onDuplicate, onDelete, onList }: SettingsProps) {
  const [open, setOpen] = useState(false)
  const [action, setAction] = useState<GroupAction | null>(null)
  const settings = useRef<HTMLDivElement>(null)
  const trigger = useRef<HTMLButtonElement>(null)
  const id = useId()

  useEffect(() => {
    if (!open) return
    function closeOutside(event: PointerEvent) {
      if (event.target instanceof Node && !settings.current?.contains(event.target)) setOpen(false)
    }
    document.addEventListener('pointerdown', closeOutside)
    return () => document.removeEventListener('pointerdown', closeOutside)
  }, [open])

  function choose(mode: 'rename' | 'duplicate' | 'delete') {
    setOpen(false)
    trigger.current?.focus()
    setAction({ mode, group })
  }

  return (
    <>
      <div className="group-settings" ref={settings}
        onBlur={event => {
          if (event.relatedTarget && !event.currentTarget.contains(event.relatedTarget)) setOpen(false)
        }}
        onKeyDown={event => {
          if (event.key === 'Escape') {
            setOpen(false)
            trigger.current?.focus()
          }
          if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
            event.preventDefault()
            setOpen(true)
            const buttons = [...event.currentTarget.querySelectorAll<HTMLButtonElement>('[aria-haspopup="dialog"]')]
            const index = buttons.findIndex(button => button === event.target)
            const next = event.key === 'ArrowDown' ? index + 1 : (index < 0 ? 0 : index) - 1
            requestAnimationFrame(() => buttons[(next + buttons.length) % buttons.length].focus())
          }
        }}>
        <button type="button" aria-label={onList ? 'Settings for ' + group.name : undefined}
          ref={trigger} aria-expanded={open} aria-controls={id} onClick={() => setOpen(!open)}>
          <svg aria-hidden="true" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinejoin="round">
            <circle cx="12" cy="12" r="3.5" />
            <path d="M10 3h4l.6 2.4 1.8 1 2.2-.7 2 3.5L19 11v2l1.6 1.8-2 3.5-2.2-.7-1.8 1L14 21h-4l-.6-2.4-1.8-1-2.2.7-2-3.5L5 13v-2L3.4 9.2l2-3.5 2.2.7 1.8-1Z" />
          </svg>
          {!onList && 'Settings'}
        </button>
        <div id={id} hidden={!open}>
          <button aria-haspopup="dialog" onClick={() => choose('rename')}>Edit Name</button>
          <button aria-haspopup="dialog" onClick={() => choose('duplicate')}>Duplicate Expense Group</button>
          <button aria-haspopup="dialog" onClick={() => choose('delete')}>Delete Expense Group</button>
        </div>
      </div>
      {action && <GroupDialog action={action} onClose={result => {
        setAction(null)
        if (result?.copyId) onDuplicate(result.copyId)
        else if (result?.deleted) onDelete()
        else trigger.current?.focus()
      }} />}
    </>
  )
}

export function ExpenseGroups({ onOpen }: { onOpen: (id: string) => void }) {
  const { groups, expenses, categoriesFor } = useSampleExpenses()
  const [creating, setCreating] = useState(false)
  const createButton = useRef<HTMLButtonElement>(null)

  return (
    <div className="finance-frame">
      <header>
        <GroupSwitcher onChange={onOpen} />
        <span>Sample data</span>
        <div className="new-expense">
          <button ref={createButton} aria-haspopup="dialog" onClick={() => setCreating(true)}>+ New Expense Group</button>
        </div>
      </header>
      {creating && <GroupDialog action={{ mode: 'create' }} onClose={() => {
        setCreating(false)
        createButton.current?.focus()
      }} />}
      {!groups.length ? (
        <section className="finance-empty">
          <h2>No expense groups yet</h2>
          <p>Create your first expense group to start tracking expenses.</p>
        </section>
      ) : <ul className="finance-group-list">
        {groups.map(group => {
          const records = expenses.filter(expense => expense.groupId === group.id)
          const total = records.reduce((sum, expense) => sum + expense.amountCentavos, 0)
          const categories = categoriesFor(group.id).size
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
              <GroupSettings group={group} onList onDuplicate={onOpen} onDelete={() => createButton.current?.focus()} />
            </li>
          )
        })}
      </ul>}
    </div>
  )
}
