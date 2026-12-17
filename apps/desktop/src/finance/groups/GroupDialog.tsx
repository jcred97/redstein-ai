import { useId, useLayoutEffect, useRef, useState, type FormEvent } from 'react'
import { useSampleExpenses } from '../sample/sampleExpenses'
import '../ui/FinanceDialog.css'

export type GroupAction =
  | { mode: 'create' }
  | { mode: 'rename' | 'duplicate' | 'delete'; group: { id: string; name: string } }

type Props = {
  action: GroupAction
  onClose: (result?: { copyId?: string; deleted?: boolean }) => void
}

const prompts = {
  create: ['New Expense Group', 'An expense group is a workspace for your categories and expenses.', 'Create'],
  rename: ['Edit expense group name', 'Enter a new name for this expense group.', 'Save name'],
  duplicate: ['Duplicate expense group?', 'Copy categories, expenses, budgets, provider settings and bills. Recurring schedules stay in the original group.', 'Duplicate group'],
  delete: ['Delete expense group?', 'This permanently removes the group and its payment provider settings. Remove any categories and budgets first.', 'Delete group'],
}

export function GroupDialog({ action, onClose }: Props) {
  const { createGroup, renameGroup, duplicateGroup, deleteGroup } = useSampleExpenses()
  const id = useId()
  const dialog = useRef<HTMLDialogElement>(null)
  const [error, setError] = useState('')
  const [title, description, submitLabel] = prompts[action.mode]
  const naming = action.mode === 'create' || action.mode === 'rename'

  useLayoutEffect(() => {
    const modal = dialog.current!
    modal.showModal()
    modal.querySelector<HTMLElement>(naming ? 'input' : 'button')?.focus()
    return () => modal.close()
  }, [naming])

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    let copyId: string | undefined
    try {
      if (action.mode === 'delete') deleteGroup(action.group.id)
      else if (action.mode === 'duplicate') copyId = duplicateGroup(action.group.id)
      else {
        const name = String(new FormData(event.currentTarget).get('name') ?? '')
        if (action.mode === 'create') createGroup(name)
        else renameGroup(action.group.id, name)
      }
    } catch (reason) {
      setError(reason instanceof TypeError ? reason.message : 'Unable to update expense groups. Please try again.')
      return
    }
    dialog.current?.close()
    onClose({ copyId, deleted: action.mode === 'delete' })
  }

  return (
    <dialog ref={dialog} className="expense-editor group-dialog" aria-labelledby={id}
      aria-describedby={id + '-description'} onCancel={() => onClose()}
      onClick={event => { if (event.target === event.currentTarget) onClose() }}>
      <form onSubmit={submit}>
        <h2 id={id}>{title}</h2>
        <p id={id + '-description'}>{description}</p>
        {naming ? (
          <div className="expense-fields">
            <label>Name
              <input name="name" required maxLength={100} onChange={() => setError('')}
                placeholder="e.g. Family" defaultValue={action.mode === 'rename' ? action.group.name : ''} />
            </label>
          </div>
        ) : <strong>{action.group.name}</strong>}
        {error && <p role="alert">{error}</p>}
        <footer>
          <button type="button" onClick={() => onClose()}>Cancel</button>
          <button type="submit">{submitLabel}</button>
        </footer>
      </form>
    </dialog>
  )
}
