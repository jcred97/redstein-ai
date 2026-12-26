import { act, fireEvent, screen, waitFor } from '@testing-library/react'
import { expect, test, vi } from 'vitest'
import { setupDesktop } from './desktop'

const id = '4a6f1200-13c5-4051-b30b-d1db8d471e51'
const send = () => screen.getByRole('button', { name: 'Send message' })
const draft = () => screen.getByRole('textbox', { name: 'Message Redstein' })

test.each([false, true])('Send rechecks and reloads an idle Ask default before the next status poll, uncensored=%s', async uncensored => {
  const connection = uncensored ? 'llama-cpp-uncensored' : 'llama-cpp'
  const entry = {
    id, name: 'Home', status: 'available', category: uncensored ? 'uncensored' : 'standard',
    redsteinStandard: !uncensored, redsteinUncensored: uncensored,
  }
  const ready = { phase: 'ready', id, idleMinutes: 15, idleDeadline: Date.now() + 900_000 }
  const runtimeStatus = vi.fn().mockResolvedValue(ready)
  const load = vi.fn(async () => {
    runtimeStatus.mockResolvedValue(ready)
    return ready
  })
  vi.stubGlobal('localModelLibrary', { runtimeStatus, list: async () => ({ models: [entry] }), load })
  const { user, chats, bridge, remount } = setupDesktop()
  const first = { id: 'first', model: id, connection, question: 'Remember red', reply: 'Noted.' } as const
  chats.set('local', {
    id: 'local', title: 'Local notes', provider: 'llama.cpp', connection, model: id,
    mode: 'chat', localOnly: true, exchanges: [first],
  })
  remount()
  await user.click(await screen.findByRole('button', { name: 'Local notes' }))
  const name = 'Select model, current model ' + (uncensored ? 'Home Uncensored' : 'Home')
  await screen.findByRole('button', { name })
  await user.type(draft(), 'Which color?')
  runtimeStatus.mockResolvedValue({ phase: 'idle', idleMinutes: 15 })
  expect(draft()).toHaveValue('Which color?')
  expect(load).not.toHaveBeenCalled()
  expect(bridge.askLlama).not.toHaveBeenCalled()
  bridge.askLlama.mockResolvedValueOnce({ reply: 'Red.' })
  await user.click(send())
  await waitFor(() => expect(chats.get('local')?.exchanges).toHaveLength(2))
  expect(load).toHaveBeenCalledExactlyOnceWith(id, 'auto')
  expect(load).toHaveBeenCalledBefore(bridge.askLlama)
  expect(bridge.askLlama).toHaveBeenCalledExactlyOnceWith(expect.any(String), {
    chatId: 'local', connection, model: id, previousTurnId: first.id, prompt: 'Which color?',
  })
  expect(chats.get('local')).toMatchObject({ localOnly: true, exchanges: [first, { model: id, connection, reply: 'Red.' }] })
  expect(screen.getByRole('button', { name })).toBeEnabled()
  expect(bridge.askChatGPT).not.toHaveBeenCalled()
  expect(bridge.askRedstein).not.toHaveBeenCalled()
})

test('idle unload preserves a custom Ask selection and draft until the original model is loaded manually', async () => {
  localStorage.setItem('chat.connection', 'llama-cpp')
  localStorage.setItem('llama-cpp.chatModel', id)
  const entry = { id, name: 'Custom', status: 'available', category: 'standard' }
  const ready = { phase: 'ready', id, idleMinutes: 5, idleDeadline: Date.now() + 300_000 }
  const runtimeStatus = vi.fn().mockResolvedValue(ready)
  const load = vi.fn()
  vi.stubGlobal('localModelLibrary', { runtimeStatus, list: async () => ({ models: [entry] }), load })
  vi.useFakeTimers()
  try {
    const { bridge } = setupDesktop()
    const poll = () => act(async () => { await vi.advanceTimersByTimeAsync(5000) })
    await poll()
    fireEvent.change(draft(), { target: { value: 'Private question' } })
    expect(send()).toBeEnabled()
    runtimeStatus.mockResolvedValue({ phase: 'idle', idleMinutes: 5 })
    await poll()
    expect(send()).toBeDisabled()
    expect(screen.getByText(/load the selected model in Settings/)).toBeVisible()
    expect(screen.getByRole('button', { name: 'Select model, current model Custom' })).toBeVisible()
    expect(draft()).toHaveValue('Private question')
    runtimeStatus.mockResolvedValue(ready)
    await poll()
    expect(send()).toBeEnabled()
    expect(draft()).toHaveValue('Private question')
    expect(load).not.toHaveBeenCalled()
    expect(bridge.askLlama).not.toHaveBeenCalled()
    expect(bridge.askChatGPT).not.toHaveBeenCalled()
    expect(bridge.askRedstein).not.toHaveBeenCalled()
  } finally {
    vi.useRealTimers()
  }
})
