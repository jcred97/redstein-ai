import { useId, useLayoutEffect, useRef, useState, type FormEvent } from 'react'
import { useSampleExpenses, type CategoryRow } from '../sample/sampleExpenses'
import '../ui/FinanceDialog.css'
import './GroupCategories.css'
import '../ui/FinanceList.css'

type CategoryAction = { mode: 'create' } | { mode: 'rename' | 'delete'; category: CategoryRow }

type DialogProps = {
  groupId: string
  action: CategoryAction
  onClose: (deleted?: boolean) => void
}

function CategoryDialog({ groupId, action, onClose }: DialogProps) {
  const { saveCategory, deleteCategory } = useSampleExpenses()
  const id = useId()
  const dialog = useRef<HTMLDialogElement>(null)
  const [error, setError] = useState('')
  const deleting = action.mode === 'delete'
  const creating = action.mode === 'create'
  const title = creating ? 'New Category' : deleting ? 'Delete category?' : 'Rename category'
  const description = creating ? 'Categories organize the expenses in this group.'
    : deleting ? 'This permanently removes the empty category.' : 'Enter a new name for this category.'

  useLayoutEffect(() => {
    const modal = dialog.current!
    modal.showModal()
    modal.querySelector<HTMLElement>(deleting ? 'button' : 'input')?.focus()
    return () => modal.close()
  }, [deleting])

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    try {
      if (deleting) {
        deleteCategory(groupId, action.category.id)
      } else {
        const name = String(new FormData(event.currentTarget).get('name') ?? '')
        saveCategory(groupId, name, creating ? undefined : action.category.id)
      }
    } catch (reason) {
      setError(reason instanceof TypeError ? reason.message : 'Unable to update categories. Please try again.')
      return
    }
    dialog.current?.close()
    onClose(deleting)
  }

  return (
    <dialog ref={dialog} className="expense-editor category-dialog" aria-labelledby={id}
      aria-describedby={id + '-description'} onCancel={() => onClose()}
      onClick={event => { if (event.target === event.currentTarget) onClose() }}>
      <form onSubmit={submit}>
        <h2 id={id}>{title}</h2>
        <p id={id + '-description'}>{description}</p>
        {deleting ? <strong>{action.category.name}</strong> : (
          <div className="expense-fields">
            <label>Name
              <input name="name" required maxLength={100} defaultValue={creating ? '' : action.category.name}
                placeholder={creating ? 'e.g. Food or Transport' : undefined} onChange={() => setError('')} />
            </label>
          </div>
        )}
        {error && <p role="alert">{error}</p>}
        <footer>
          <button type="button" onClick={() => onClose()}>Cancel</button>
          <button type="submit">{creating ? 'Create' : deleting ? 'Delete category' : 'Save name'}</button>
        </footer>
      </form>
    </dialog>
  )
}

export function NewCategoryButton({ groupId }: { groupId: string }) {
  const [open, setOpen] = useState(false)
  return (
    <>
      <div className="new-expense">
        <button aria-haspopup="dialog" onClick={() => setOpen(true)}>+ New Category</button>
      </div>
      {open && <CategoryDialog action={{ mode: 'create' }} groupId={groupId} onClose={() => setOpen(false)} />}
    </>
  )
}

export function GroupCategories({ groupId }: { groupId: string }) {
  const { categoryRows } = useSampleExpenses()
  const categories = categoryRows(groupId)
  const [action, setAction] = useState<CategoryAction | null>(null)
  const heading = useRef<HTMLHeadingElement>(null)
  const id = useId()

  return (
    <section className="group-categories" aria-labelledby={id}>
      <h2 id={id} ref={heading} tabIndex={-1}>Categories</h2>
      {categories.length ? (
        <ul>
          {categories.map(category => (
            <li key={category.id}>
              <h3>{category.name}</h3>
              <p>{category.expenseCount} {category.expenseCount === 1 ? 'expense' : 'expenses'}</p>
              <div className="category-actions">
                <button aria-label={`Rename category: ${category.name}`} aria-haspopup="dialog"
                  onClick={() => setAction({ mode: 'rename', category })}>Rename</button>
                {!category.expenseCount && !category.recurringExpenseCount ? (
                  <button className="category-delete" aria-label={`Delete category: ${category.name}`}
                    aria-haspopup="dialog" onClick={() => setAction({ mode: 'delete', category })}>Delete</button>
                ) : (
                  <small>{category.recurringExpenseCount
                    ? 'Move or delete its recurring expenses first to delete this category.'
                    : 'Move or delete its expenses first to delete this category.'}</small>
                )}
              </div>
            </li>
          ))}
        </ul>
      ) : (
        <div className="categories-empty">
          <div aria-hidden="true">🏷️</div>
          <strong>No categories yet</strong>
          <p>Select <strong>+ New Category</strong> to add a category such as Food or Transport.</p>
        </div>
      )}
      {action && <CategoryDialog action={action} groupId={groupId} onClose={deleted => {
        setAction(null)
        if (deleted) heading.current?.focus()
      }} />}
    </section>
  )
}
