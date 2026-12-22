import { act, screen, waitFor, within } from '@testing-library/react'
import { expect, test, vi } from 'vitest'
import { setupDesktop } from './desktop'

function mockReducedMotion(matches: boolean) {
  const media = Object.assign(new EventTarget(), { matches })
  vi.stubGlobal('matchMedia', () => media)
  return (reduced: boolean) => {
    media.matches = reduced
    act(() => { media.dispatchEvent(new Event('change')) })
  }
}

function setupAnimations() {
  vi.stubGlobal('openAISettings', { status: async () => ({ suffix: null }) })
  const desktop = setupDesktop()
  const { user } = desktop

  async function openAnimations() {
    await user.click(screen.getByRole('button', { name: 'JR profile and settings' }))
    await user.click(screen.getByRole('button', { name: 'Settings' }))
    await user.click(screen.getByRole('button', { name: 'Appearance' }))
    return screen.getByRole('combobox', { name: 'Animations' })
  }

  return { ...desktop, openAnimations }
}

test('Appearance previews all six effects and replays them without making requests or saving chats', async () => {
  const setReduced = mockReducedMotion(true)
  const { user, bridge, openAnimations } = setupAnimations()
  bridge.listOpenAIModels.mockClear()
  const animations = await openAnimations()
  const gallery = () => within(screen.getByRole('region', { name: 'Live previews' }))
  const replay = () => gallery().getByRole('button', { name: 'Replay all' })
  expect(replay()).toBeDisabled()
  setReduced(false)
  expect(replay()).toBeEnabled()
  await user.selectOptions(animations, 'Disabled')
  expect(replay()).toBeDisabled()
  await user.selectOptions(animations, 'Enabled')
  for (const label of [
    'Working indicator', 'Reply typing', 'Composer transition',
    'Recents spinner', 'Conversation fade', 'Model loading',
  ]) {
    expect(gallery().getByText(label)).toBeVisible()
  }
  expect(replay()).toBeEnabled()
  await user.click(replay())
  expect(bridge.askRedstein).not.toHaveBeenCalled()
  expect(bridge.listOpenAIModels).not.toHaveBeenCalled()
  expect(bridge.desktopChats.save).not.toHaveBeenCalled()
})

test('Animations follows the system by default and remembers a desktop override across launches', async () => {
  const setReduced = mockReducedMotion(true)
  const { user, remount, openAnimations } = setupAnimations()
  const root = document.documentElement
  const animations = await openAnimations()
  expect(animations).toHaveDisplayValue('System default')
  expect(root).toHaveAttribute('data-motion', 'disabled')
  setReduced(false)
  expect(root).toHaveAttribute('data-motion', 'enabled')
  setReduced(true)
  await user.selectOptions(animations, 'Enabled')
  expect(root).toHaveAttribute('data-motion', 'enabled')
  expect(localStorage.getItem('redstein.motion')).toBe('enabled')

  root.removeAttribute('data-motion')
  remount()
  expect(root).toHaveAttribute('data-motion', 'enabled')
  const restored = await openAnimations()
  expect(restored).toHaveDisplayValue('Enabled')
  await user.selectOptions(restored, 'Disabled')
  setReduced(false)
  expect(root).toHaveAttribute('data-motion', 'disabled')
  expect(localStorage.getItem('redstein.motion')).toBe('disabled')
  await user.selectOptions(restored, 'System default')
  expect(root).toHaveAttribute('data-motion', 'enabled')
  expect(localStorage.getItem('redstein.motion')).toBeNull()
  remount()
  expect(await openAnimations()).toHaveDisplayValue('System default')
})

test('a large streaming burst catches up in one tick with motion enabled', async () => {
  mockReducedMotion(false)
  vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval'] })
  try {
    const { user, requests, emit, finish } = setupDesktop()
    await screen.findByRole('button', { name: /current model GPT-6\.2 Sol/ })
    await user.type(screen.getByRole('textbox', { name: 'Message Redstein' }), 'Hello{Enter}')
    await waitFor(() => expect(requests).toHaveLength(1))
    const burst = 'Streaming text. '.repeat(80).trim()
    act(() => {
      emit(0, burst)
      vi.advanceTimersByTime(6)
    })
    expect(screen.getByLabelText('Redstein’s reply')).toHaveTextContent(burst)
    await act(async () => finish(0, burst + ' Done.'))
    expect(screen.getByLabelText('Redstein’s reply')).toHaveTextContent(burst + ' Done.')
  } finally {
    vi.useRealTimers()
  }
})

test('reducing motion during a reply reveals buffered text and keeps streaming and saving', async () => {
  const setReduced = mockReducedMotion(false)
  vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval'] })
  try {
    const { user, requests, emit, finish, chats } = setupDesktop()
    await screen.findByRole('button', { name: /current model GPT-6\.2 Sol/ })
    await user.type(screen.getByRole('textbox', { name: 'Message Redstein' }), 'Hello{Enter}')
    await waitFor(() => expect(requests).toHaveLength(1))
    act(() => {
      emit(0, 'Hello there')
      vi.advanceTimersByTime(6)
    })
    const reply = screen.getByLabelText('Redstein’s reply')
    expect(reply).toHaveTextContent(/^H$/)
    setReduced(true)
    act(() => { vi.advanceTimersByTime(6) })
    expect(reply).toHaveTextContent(/^Hello there$/)
    act(() => {
      emit(0, ', welcome')
      vi.advanceTimersByTime(6)
    })
    expect(reply).toHaveTextContent(/^Hello there, welcome$/)
    await act(async () => finish(0, 'Hello there, welcome back'))
    await act(async () => { vi.advanceTimersByTime(6) })
    expect(chats.get(requests[0].chatId)?.exchanges[0].reply).toBe('Hello there, welcome back')
  } finally {
    vi.useRealTimers()
  }
})
