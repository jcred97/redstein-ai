import { act, fireEvent, render, screen } from '@testing-library/react'
import { expect, test, vi } from 'vitest'
import type { Exchange } from '../src/bridge/chat'
import { ChatTranscript } from '../src/chat/transcript/ChatTranscript'

const image = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII='

function renderPreviews(count: number) {
  const read = vi.fn<NonNullable<Window['localImages']>['read']>().mockResolvedValue({ image })
  vi.stubGlobal('localImages', { read })
  let serial = 0
  const create = vi.fn(() => 'blob:preview-' + ++serial)
  const revoke = vi.fn()
  vi.stubGlobal('URL', class extends URL {
    static createObjectURL = create
    static revokeObjectURL = revoke
  })

  type Entry = { target: Element; isIntersecting: boolean }
  const observers = new Set<PreviewObserver>()
  class PreviewObserver {
    targets = new Set<Element>()
    constructor(readonly notify: (entries: Entry[], observer: PreviewObserver) => void,
      readonly options: IntersectionObserverInit) {}
    observe(target: Element) {
      observers.add(this)
      this.targets.add(target)
    }
    unobserve(target: Element) { this.targets.delete(target) }
    disconnect() {
      observers.delete(this)
      this.targets.clear()
    }
  }
  vi.stubGlobal('IntersectionObserver', PreviewObserver)

  const exchanges: Exchange[] = Array.from({ length: count }, (_, index) => ({
    id: 'turn-' + index, question: 'Draw ' + index, reply: 'Created an image.', replyImage: true,
    connection: index % 2 ? 'llama-cpp' : 'openai-api',
  }))
  const transcript = (chatId = 'saved') => <ChatTranscript chatId={chatId} exchanges={[...exchanges]} onOpenSource={vi.fn()} />
  const { rerender, unmount } = render(transcript())
  const log = screen.getByRole('log')
  for (const observer of observers) {
    expect(observer.options.root).toBe(log)
    expect(observer.options.rootMargin).toMatch(/^400px(?: 0px(?: 400px 0px)?)?$/)
  }
  const targets = () => Array.from(observers).flatMap(observer => [...observer.targets])
  async function show(...ids: string[]) {
    await act(async () => {
      for (const observer of observers) {
        const entries = Array.from(observer.targets, target => ({
          target, isIntersecting: ids.includes(target.closest('[data-turn-id]')?.getAttribute('data-turn-id') ?? ''),
        }))
        if (entries.length) observer.notify(entries, observer)
      }
    })
  }
  return { read, create, revoke, show, targets, refresh: (chatId?: string) => rerender(transcript(chatId)), unmount }
}

test('100 saved image replies read only nearby API and llama.cpp turns, once each', async () => {
  const { read, targets, show, refresh } = renderPreviews(100)
  expect(targets()).toHaveLength(100)
  expect(read).not.toHaveBeenCalled()
  expect(screen.queryByText('Loading image...')).toBeNull()
  await show()
  expect(read).not.toHaveBeenCalled()
  await show('turn-98', 'turn-99')
  expect(targets()).toHaveLength(98)
  expect(read).toHaveBeenCalledTimes(2)
  expect(read).toHaveBeenCalledWith('saved', 'turn-98')
  expect(read).toHaveBeenCalledWith('saved', 'turn-99')
  expect(screen.getAllByAltText('Generated image preview')).toHaveLength(2)
  refresh()
  await show('turn-3')
  await show('turn-98', 'turn-99')
  expect(read).toHaveBeenCalledTimes(3)
  expect(read).toHaveBeenLastCalledWith('saved', 'turn-3')
  expect(screen.getAllByAltText('Generated image preview')).toHaveLength(3)
})

test('docking Canvas keeps the same image turn in view and preserves following the latest reply', () => {
  let resize!: () => void
  vi.stubGlobal('ResizeObserver', class {
    constructor(private measure: () => void) {}
    observe(target: Element) {
      if (target.matches('[role="log"]')) resize = this.measure
    }
    disconnect() {}
  })
  renderPreviews(3)
  const log = screen.getByRole('log')
  let width = 480
  let top = 0
  const turnHeight = () => width + 100
  Object.defineProperties(log, {
    clientWidth: { get: () => width },
    clientHeight: { value: 400 },
    scrollHeight: { get: () => 3 * turnHeight() },
    scrollTop: {
      get: () => top,
      set: (value: number) => { top = Math.min(value, log.scrollHeight - log.clientHeight) },
    },
  })
  log.querySelectorAll('[data-turn-id]').forEach((turn, i) => {
    vi.spyOn(turn, 'getBoundingClientRect').mockImplementation(() =>
      new DOMRect(0, i * turnHeight() - log.scrollTop, width, turnHeight()))
  })
  act(resize)
  const middle = screen.getByRole('button', { name: 'Jump to turn 2' })
  fireEvent.click(middle)
  fireEvent.scroll(log)
  const offset = turnHeight() - log.scrollTop
  width = 316
  act(resize)
  expect(turnHeight() - log.scrollTop).toBe(offset)
  expect(middle).toHaveAttribute('aria-current', 'location')
  fireEvent.scroll(log, { target: { scrollTop: log.scrollHeight } })
  width = 480
  act(resize)
  expect(log.scrollTop + log.clientHeight).toBe(log.scrollHeight)
})

test('a reused turn ID in another chat waits for its own preview', async () => {
  const { read, revoke, show, refresh } = renderPreviews(1)
  await show('turn-0')
  refresh('other')
  expect(revoke).toHaveBeenCalledExactlyOnceWith('blob:preview-1')
  expect(screen.queryByAltText('Generated image preview')).toBeNull()
  expect(read).toHaveBeenCalledOnce()
  await show('turn-0')
  expect(read).toHaveBeenLastCalledWith('other', 'turn-0')
  expect(screen.getByAltText('Generated image preview')).toHaveAttribute('src', 'blob:preview-2')
})

test('a missing PNG shows the recovery message when its preview comes into range', async () => {
  const { read, create, show } = renderPreviews(2)
  const error = 'Restore the original PNG in its saved folder and reopen the chat.'
  read.mockResolvedValueOnce({ error })
  await show('turn-1')
  expect(screen.getByText(error)).toBeVisible()
  expect(create).not.toHaveBeenCalled()
  await show('turn-0', 'turn-1')
  expect(read).toHaveBeenCalledTimes(2)
  expect(screen.getByAltText('Generated image preview')).toBeVisible()
  expect(screen.getByText(error)).toBeVisible()
})

test('leaving the transcript releases loaded previews and ignores late reads', async () => {
  const { read, create, revoke, show, targets, unmount } = renderPreviews(3)
  await show('turn-0')
  let finish!: (result: { image: string }) => void
  read.mockImplementationOnce(() => new Promise(resolve => { finish = resolve }))
  await show('turn-1')
  expect(read).toHaveBeenCalledTimes(2)
  expect(revoke).not.toHaveBeenCalled()
  unmount()
  expect(targets()).toHaveLength(0)
  expect(revoke).toHaveBeenCalledExactlyOnceWith('blob:preview-1')
  await act(async () => finish({ image }))
  expect(create).toHaveBeenCalledOnce()
})
