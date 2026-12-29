import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { expect, test, vi } from 'vitest'
import { ChatTranscript } from '../src/chat/transcript/ChatTranscript'
import { setupDesktop } from './desktop'

const exchanges = [1, 2, 3].map(n => ({
  id: 'turn-' + n, question: 'Question ' + n, reply: 'Answer ' + n, model: 'gpt-6.2-sol',
}))
const marker = (n: number) => screen.getByRole('button', { name: 'Jump to turn ' + n })

test.each(['Ask Redstein', 'Coding'])('%s previews the hovered exchange independently of sidebar resizing', async workspace => {
  const { chats, codingChats, codingProjects, user, remount, requests } = setupDesktop()
  const chat = { id: 'chat', title: 'Saved conversation', exchanges }
  const coding = workspace === 'Coding'
  if (coding) {
    codingProjects.set('project', 'Desktop')
    codingChats.set(chat.id, {
      ...chat, projectId: 'project', mode: 'codex', provider: 'openai', connection: 'openai-api',
      exchanges: exchanges.map(turn => ({ ...turn, connection: 'openai-api' })),
    })
    await user.click(screen.getByRole('button', { name: 'Coding' }))
  } else {
    chats.set(chat.id, chat)
    remount()
  }
  expect(screen.queryByRole('navigation', { name: 'Conversation navigation' })).toBeNull()
  await user.click(await screen.findByRole('button', { name: chat.title }))
  const navigation = await screen.findByRole('navigation', { name: 'Conversation navigation' })
  expect(within(navigation).getAllByRole('button')).toHaveLength(exchanges.length)
  expect(screen.getByRole('separator', { name: coding ? 'Resize Coding sidebar' : 'Resize chat sidebar' })).toBeVisible()
  await user.hover(marker(2))
  expect(screen.getByRole('tooltip')).toHaveTextContent('Question 2')
  expect(screen.getByRole('tooltip')).toHaveTextContent('Answer 2')
  await user.hover(marker(3))
  expect(screen.getByRole('tooltip')).toHaveTextContent('Answer 3')
  await user.unhover(marker(3))
  expect(screen.queryByRole('tooltip')).toBeNull()
  expect(requests).toHaveLength(0)
})

function renderConversation(replyImage = false, turnHeight = 500) {
  const messages = exchanges.map(turn => ({ ...turn, replyImage }))
  render(<ChatTranscript chatId="chat" exchanges={messages} onOpenSource={vi.fn()} />)
  const log = screen.getByRole('log')
  Object.defineProperties(log, {
    clientWidth: { value: 500 },
    clientHeight: { value: 400, configurable: true },
    scrollHeight: { value: messages.length * turnHeight },
  })
  vi.spyOn(log, 'getBoundingClientRect').mockImplementation(() => new DOMRect(0, 70, 500, log.clientHeight))
  const turns = log.querySelectorAll('[data-turn-id]')
  turns.forEach((turn, i) => {
    vi.spyOn(turn, 'getBoundingClientRect').mockImplementation(() =>
      new DOMRect(0, 70 + i * turnHeight - log.scrollTop, 500, turnHeight))
  })
  return log
}

test.each(['text', 'image'])('compact Search keeps the latest %s reply or the earlier reading position in view', kind => {
  let resize!: () => void
  vi.stubGlobal('ResizeObserver', class {
    constructor(private measure: () => void) {}
    observe(target: Element) {
      if (target.matches('[role="log"]')) resize = this.measure
    }
    disconnect() {}
  })
  vi.stubGlobal('IntersectionObserver', class { observe() {} disconnect() {} })
  const turnHeight = kind === 'text' ? 250 : 500
  const log = renderConversation(kind === 'image', turnHeight)
  let top = 0
  Object.defineProperty(log, 'scrollTop', {
    get: () => Math.min(top, log.scrollHeight - log.clientHeight),
    set: (value: number) => { top = Math.min(value, log.scrollHeight - log.clientHeight) },
  })
  act(resize)
  fireEvent.scroll(log, { target: { scrollTop: turnHeight + 20 } })
  for (const height of [351, 400]) {
    Object.defineProperty(log, 'clientHeight', { value: height })
    act(resize)
    expect(log.scrollTop).toBe(turnHeight + 20)
    expect(marker(2)).toHaveAttribute('aria-current', 'location')
  }
  fireEvent.scroll(log, { target: { scrollTop: log.scrollHeight } })
  for (const height of [351, 400]) {
    Object.defineProperty(log, 'clientHeight', { value: height })
    act(resize)
    expect(log.scrollTop + log.clientHeight).toBe(log.scrollHeight)
    expect(marker(3)).toHaveAttribute('aria-current', 'location')
  }
})

test('clicking a marker brings its turn into view and scrolling updates the current marker', async () => {
  const log = renderConversation()
  fireEvent.click(marker(2))
  expect(log.scrollTop).toBeGreaterThan(400)
  expect(log.scrollTop).toBeLessThanOrEqual(500)
  fireEvent.scroll(log)
  await waitFor(() => expect(marker(2)).toHaveAttribute('aria-current', 'location'))
  fireEvent.scroll(log, { target: { scrollTop: 1100 } })
  await waitFor(() => expect(marker(3)).toHaveAttribute('aria-current', 'location'))
  expect(marker(2)).not.toHaveAttribute('aria-current', 'location')
  fireEvent.scroll(log, { target: { scrollTop: 650 } })
  await waitFor(() => expect(marker(2)).toHaveAttribute('aria-current', 'location'))
  fireEvent.scroll(log, { target: { scrollTop: 0 } })
  await waitFor(() => expect(marker(1)).toHaveAttribute('aria-current', 'location'))
})

test('keyboard previews leave the transcript in place until the user activates a marker', async () => {
  const user = userEvent.setup()
  const log = renderConversation()
  await user.click(marker(1))
  const start = log.scrollTop
  await user.keyboard('{End}{ArrowUp}')
  expect(marker(2)).toHaveFocus()
  expect(screen.getByRole('tooltip')).toHaveTextContent('Answer 2')
  expect(log.scrollTop).toBe(start)
  await user.keyboard('{Escape}')
  expect(screen.queryByRole('tooltip')).toBeNull()
  await user.keyboard('{Enter}')
  expect(log.scrollTop).toBeGreaterThan(400)
})
