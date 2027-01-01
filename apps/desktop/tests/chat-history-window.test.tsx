import { act, fireEvent, render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { expect, test, vi } from 'vitest'
import type { ChatSummary } from '../src/bridge/chat'
import { ChatHistory, type HistoryLayout } from '../src/chat/history/ChatHistory'

const chats = Array.from({ length: 1000 }, (_, index) => ({
  id: String(index + 1), title: `Chat ${index + 1}`,
  updatedAt: new Date(Date.UTC(2026, 0, 1) - index * 1000).toISOString(),
}))

function renderHistory(items = chats) {
  let height = 406
  let measure: () => void
  vi.stubGlobal('ResizeObserver', class {
    constructor(private callback: (entries: { target: Element; contentRect: DOMRect }[]) => void) {}
    observe(target: Element) {
      Object.defineProperty(target, 'clientHeight', { configurable: true, get: () => height })
      measure = () => this.callback([{ target, contentRect: new DOMRect(0, 0, 220, height - 6) }])
      measure()
    }
    disconnect() {}
  })
  const props = {
    selectedId: null, busyIds: new Set<string>(), protectedIds: new Set<string>(), disabled: false,
    onNew: vi.fn(), onOpen: vi.fn(), onDelete: vi.fn(), onUpdate: vi.fn(),
    onRename: vi.fn(), onMoveToCoding: vi.fn(), onExport: vi.fn(),
  }
  const { rerender } = render(<ChatHistory {...props} chats={items} layout="sidebar" />)
  return {
    onOpen: props.onOpen,
    resize(next: number) {
      height = next
      act(() => measure())
    },
    show(layout: HistoryLayout, next: ChatSummary[] = items, busy: string[] = [], selectedId: string | null = null) {
      rerender(<ChatHistory {...props} chats={next} layout={layout} busyIds={new Set(busy)} selectedId={selectedId} />)
    },
  }
}

function scrollToRow(position: number) {
  fireEvent.scroll(screen.getByRole('list'), { target: { scrollTop: (position - 1) * 40 } })
}

function expectRow(position: number, total = chats.length) {
  const row = screen.getByRole('button', { name: `Chat ${position}` }).closest('li')
  expect(row).toHaveAttribute('aria-posinset', String(position))
  expect(row).toHaveAttribute('aria-setsize', String(total))
}

test('working chats stay above dated history and only a new send resets scrolling', () => {
  const { show } = renderHistory()
  scrollToRow(501)
  const pending = [{ id: 'new', title: 'New question' }, ...chats]
  show('sidebar', pending, ['new', '501'], 'new')
  expect(screen.getByRole('list').scrollTop).toBe(0)
  const spinner = (title: string) => screen.getByRole('status', { name: 'Reply in progress for ' + title })
  expect(spinner('New question').closest('li')).toHaveAttribute('aria-posinset', '1')
  expect(spinner('Chat 501').closest('li')).toHaveAttribute('aria-posinset', '2')
  show('sidebar', pending, ['new', '501'], '501')
  expect(spinner('New question')).toBeVisible()
  scrollToRow(501)
  show('sidebar', pending, ['501'], '501')
  expect(screen.getByRole('list').scrollTop).toBe(20000)
  show('sidebar', chats)
  expectRow(501)
  expect(screen.queryByRole('status')).toBeNull()
})

test('the sidebar keeps a bounded window with positions from the full filtered list', async () => {
  const { show } = renderHistory()
  expectRow(1)
  expectRow(10)
  expect(screen.getAllByRole('listitem').length).toBeLessThanOrEqual(20)
  expect(screen.queryByRole('combobox', { name: 'Recent chats' })).toBeNull()

  scrollToRow(501)
  await waitFor(() => expectRow(501))
  expectRow(510)
  expectRow(496)
  expectRow(515)
  expect(screen.queryByText('Chat 1')).toBeNull()
  expect(screen.getAllByRole('listitem').length).toBeLessThanOrEqual(20)

  scrollToRow(991)
  await waitFor(() => expectRow(1000))
  expect(screen.getAllByRole('listitem').length).toBeLessThanOrEqual(20)
  show('sidebar', chats.slice(0, 35))
  await waitFor(() => expectRow(35, 35))
  expect(screen.queryByText('Chat 1000')).toBeNull()
})

test('resizing fills the new viewport and hiding the sidebar preserves its place', async () => {
  const { resize, show } = renderHistory()
  scrollToRow(501)
  await waitFor(() => expectRow(501))
  expect(screen.queryByText('Chat 520')).toBeNull()
  resize(806)
  await waitFor(() => expectRow(520))
  expect(screen.getAllByRole('listitem').length).toBeLessThanOrEqual(30)
  show('hidden')
  expect(screen.queryByRole('list')).toBeNull()
  show('sidebar')
  await waitFor(() => expectRow(501))
  expect(screen.getByRole('list').scrollTop).toBe(20000)
})

test('a zero-height resize on the way to compact mode does not lose the sidebar position', () => {
  const { resize, show } = renderHistory()
  scrollToRow(501)
  const list = screen.getByRole('list')
  list.scrollTop = 0
  resize(0)
  show('compact')
  expect(screen.queryByRole('list')).toBeNull()
  const picker = screen.getByRole<HTMLSelectElement>('combobox', { name: 'Recent chats' })
  expect(picker.options.item(1000)).toHaveTextContent('Chat 1000')
  show('sidebar')
  resize(406)
  expect(screen.getByRole('list').scrollTop).toBe(20000)
  expectRow(501)
})

test('a long scroll keeps the focused control without mounting all intervening chats', async () => {
  const user = userEvent.setup()
  renderHistory()
  const more = screen.getByRole('button', { name: 'More options for Chat 5' })
  act(() => more.focus())
  scrollToRow(901)
  await waitFor(() => expectRow(901))
  expect(more).toHaveFocus()
  expect(screen.getAllByRole('listitem').length).toBeLessThanOrEqual(23)
  await user.tab()
  expect(screen.getByRole('button', { name: 'Chat 6' })).toHaveFocus()
  await user.tab({ shift: true })
  expect(more).toHaveFocus()
  await user.tab({ shift: true })
  await user.tab({ shift: true })
  expect(screen.getByRole('button', { name: 'More options for Chat 4' })).toHaveFocus()
})

test('keyboard users can open an archived search match outside the initial rows', async () => {
  const user = userEvent.setup()
  const { onOpen } = renderHistory(chats.map((chat, i) => ({ ...chat, archived: i % 2 === 1 })))
  await user.selectOptions(screen.getByRole('combobox', { name: 'Filter chats' }), 'archived')
  expect(screen.queryByText('Chat 1000')).toBeNull()
  await user.click(screen.getByRole('button', { name: 'Search chats' }))
  await user.type(screen.getByRole('searchbox'), '1000')
  await user.tab()
  await user.tab()
  const match = screen.getByRole('button', { name: 'Chat 1000' })
  expect(match).toHaveFocus()
  expect(match.closest('li')).toHaveAttribute('aria-setsize', '1')
  await user.keyboard('{Enter}')
  expect(onOpen).toHaveBeenCalledExactlyOnceWith('1000')
})
