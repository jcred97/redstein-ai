import { fireEvent, render, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { expect, test, vi } from 'vitest'
import { ChatHistory } from '../src/chat/history/ChatHistory'

test('a history of 1,000 chats mounts actions only for the open menu', async () => {
  const user = userEvent.setup()
  const chats = Array.from({ length: 1000 }, (_, i) => ({
    id: String(i), title: `Chat ${i}`, pinned: i === 1,
  }))
  const onUpdate = vi.fn().mockResolvedValue(true)
  let setVisible: (visible: boolean) => void
  const observe = vi.fn()
  const disconnect = vi.fn()
  vi.stubGlobal('IntersectionObserver', class {
    constructor(callback: (entries: { isIntersecting: boolean }[]) => void) {
      setVisible = visible => callback([{ isIntersecting: visible }])
    }
    observe = observe
    disconnect = disconnect
  })
  const { container } = render(
    <ChatHistory layout="sidebar" chats={chats} selectedId={null} busyIds={new Set()} protectedIds={new Set()} disabled={false}
      onNew={vi.fn()} onOpen={vi.fn()} onDelete={vi.fn()} onUpdate={onUpdate}
      onRename={vi.fn()} onMoveToCoding={vi.fn()} onExport={vi.fn()} />
  )

  function expectClosed() {
    expect(container.querySelector('.chat-actions')).toBeNull()
    expect(container.querySelector('[popover] button')).toBeNull()
  }

  function currentMenu() {
    const menus = container.querySelectorAll<HTMLElement>('.chat-actions')
    expect(menus.length).toBe(1)
    return menus[0]
  }

  function dispatchClose(menu: HTMLElement) {
    expect(menu).not.toBeVisible()
    fireEvent(menu, Object.assign(new Event('toggle'), { oldState: 'open', newState: 'closed' }))
  }

  expectClosed()
  expect(observe).not.toHaveBeenCalled()
  const [first, second] = container.querySelectorAll<HTMLButtonElement>('.chat-more')
  first.focus()
  await user.keyboard('{Enter}')
  const menu = currentMenu()
  expect(first).toHaveAttribute('aria-expanded', 'true')
  expect(within(menu).getByRole('button', { name: 'Pin chat' })).toBeVisible()
  expect(observe).toHaveBeenCalledExactlyOnceWith(first)
  setVisible!(false)
  dispatchClose(menu)
  expect(disconnect).toHaveBeenCalledOnce()
  expect(first).toHaveAttribute('aria-expanded', 'false')
  expectClosed()
  expect(onUpdate).not.toHaveBeenCalled()

  await user.click(second)
  const next = currentMenu()
  await user.click(within(next).getByRole('button', { name: 'Unpin chat' }))
  expect(onUpdate).toHaveBeenCalledExactlyOnceWith(chats[1].id, { pinned: false })
  dispatchClose(next)
  expectClosed()
})

test('changing the compact selection closes the previous chat’s actions', async () => {
  const user = userEvent.setup()
  const props = {
    chats: [{ id: 'first', title: 'First' }, { id: 'second', title: 'Second' }],
    busyIds: new Set<string>(), protectedIds: new Set<string>(), disabled: false,
    onNew: vi.fn(), onOpen: vi.fn(), onDelete: vi.fn(), onUpdate: vi.fn(),
    onRename: vi.fn(), onMoveToCoding: vi.fn(), onExport: vi.fn(),
  }
  const { container, rerender } = render(<ChatHistory {...props} layout="compact" selectedId="first" />)
  const picker = within(container.querySelector<HTMLElement>('.compact-history')!)
  await user.click(picker.getByRole('button', { name: 'More options for First' }))
  expect(picker.getByRole('group', { name: 'Chat actions' })).toBeVisible()
  rerender(<ChatHistory {...props} layout="compact" selectedId="second" />)
  expect(picker.queryByRole('group', { name: 'Chat actions' })).toBeNull()
  await user.click(picker.getByRole('button', { name: 'More options for Second' }))
  await user.click(picker.getByRole('button', { name: 'Rename' }))
  expect(props.onRename).toHaveBeenCalledExactlyOnceWith(props.chats[1])
})
