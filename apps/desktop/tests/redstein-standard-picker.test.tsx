import { screen, waitFor, within } from '@testing-library/react'
import { expect, test, vi } from 'vitest'
import { setupDesktop } from './desktop'

const label = 'Gemma 4 12B'
const uncensoredLabel = 'Qwen 3.5 9B Uncensored'
const standard = {
  id: '4a6f1200-13c5-4051-b30b-d1db8d471e51', name: 'Redstein Standard', redsteinStandard: true,
  category: 'standard', status: 'available', quantization: 'Q4_0', displayName: label,
}
const other = { id: 'df619584-438d-4071-8bfa-fdaac5d0695b', name: 'Home', category: 'standard', status: 'available' }
const uncensored = {
  id: '98705c55-8b6b-4579-8f0e-5054ef5760ba', name: 'Redstein Uncensored', redsteinUncensored: true,
  category: 'uncensored', status: 'available', quantization: 'Q5_K_M', displayName: uncensoredLabel,
}

async function openLocal(loaded?: string, coding = false, entry: typeof other & { displayName?: string } = standard) {
  const library = {
    runtimeStatus: async () => loaded ? { phase: 'ready', id: loaded } : { phase: 'idle' },
    list: async () => ({ models: [other, entry, uncensored] }), load: vi.fn(),
  }
  vi.stubGlobal('localModelLibrary', library)
  const { user, bridge, codingProjects } = setupDesktop()
  if (coding) {
    codingProjects.set('app', 'Desktop')
    await user.click(screen.getByRole('button', { name: 'Coding' }))
  }
  const trigger = await screen.findByRole('button', { name: /Select model/ })
  await user.click(trigger)
  const menu = within(screen.getByRole('group', { name: 'Select model' }))
  await user.click(menu.getByRole('button', { name: 'Local' }))
  return { user, bridge, library, trigger, menu }
}

test('browsing Local preserves cloud selection until Enter picks the unloaded Ask default', async () => {
  const { user, bridge, library, trigger, menu } = await openLocal()
  const row = await menu.findByRole('button', { name: label })
  expect(row.textContent).toBe(label)
  expect(row.previousElementSibling).toBeNull()
  expect(trigger).toHaveAccessibleName('Select model, current model GPT-6.2 Sol')
  expect(localStorage.getItem('llama-cpp.chatModel')).toBeNull()
  await user.type(menu.getByRole('searchbox'), '{Enter}')
  await screen.findByRole('button', { name: 'Select model, current model ' + label })
  expect(localStorage.getItem('llama-cpp.chatModel')).toBe(standard.id)
  await user.type(screen.getByRole('textbox', { name: 'Message Redstein' }), 'Draft')
  expect(screen.getByRole('button', { name: 'Send message' })).toBeEnabled()
  expect(document.body).not.toHaveTextContent(/will load when you send|Loading model/)
  expect(library.load).not.toHaveBeenCalled()
  expect(bridge.askLlama).not.toHaveBeenCalled()
})

test('the loaded default appears once and stays out of Uncensored', async () => {
  const { user, menu } = await openLocal(standard.id)
  const row = await menu.findByRole('button', { name: label })
  expect(row.textContent).toBe(label)
  await user.click(menu.getByRole('button', { name: 'Uncensored' }))
  expect(menu.queryByRole('button', { name: label })).toBeNull()
})

test('Uncensored Enter selects its own unloaded default without locking or sending', async () => {
  const { user, menu, bridge, library, trigger } = await openLocal(standard.id)
  await menu.findByRole('button', { name: label })
  expect(menu.queryByRole('button', { name: uncensoredLabel })).toBeNull()
  await user.click(menu.getByRole('button', { name: 'Uncensored' }))
  const row = await menu.findByRole('button', { name: uncensoredLabel })
  expect(row.textContent).toBe(uncensoredLabel)
  expect(trigger).toHaveAccessibleName('Select model, current model GPT-6.2 Sol')
  await user.type(menu.getByRole('searchbox'), '{Enter}')
  await screen.findByRole('button', { name: 'Select model, current model ' + uncensoredLabel })
  expect(localStorage.getItem('llama-cpp-uncensored.chatModel')).toBe(uncensored.id)
  expect(localStorage.getItem('llama-cpp.chatModel')).toBeNull()
  await user.type(screen.getByRole('textbox', { name: 'Message Redstein' }), 'Draft')
  expect(screen.getByRole('button', { name: 'Send message' })).toBeEnabled()
  expect(document.body).not.toHaveTextContent(/will load when you send|Loading model/)
  expect(library.load).not.toHaveBeenCalled()
  expect(bridge.desktopChats.lockLocal).not.toHaveBeenCalled()
  expect(bridge.askLlama).not.toHaveBeenCalled()
})

test('the loaded Uncensored default appears once and locks only on a send', async () => {
  const { user, menu, bridge } = await openLocal(uncensored.id)
  await user.click(menu.getByRole('button', { name: 'Uncensored' }))
  const row = await menu.findByRole('button', { name: uncensoredLabel })
  expect(row.textContent).toBe(uncensoredLabel)
  await user.click(row)
  await screen.findByRole('button', { name: 'Select model, current model ' + uncensoredLabel })
  expect(bridge.desktopChats.lockLocal).not.toHaveBeenCalled()
  await user.type(screen.getByRole('textbox', { name: 'Message Redstein' }), 'Hello{Enter}')
  expect(bridge.desktopChats.lockLocal).toHaveBeenCalledWith(expect.any(String), undefined)
  expect(bridge.askLlama).toHaveBeenCalledWith(expect.any(String), expect.objectContaining({
    connection: 'llama-cpp-uncensored', model: uncensored.id, prompt: 'Hello',
  }))
})

test('another loaded Local model remains selectable and empty Enter preserves it', async () => {
  const { user, menu } = await openLocal(other.id)
  expect((await menu.findByRole('button', { name: label })).textContent).toBe(label)
  await user.click(menu.getByRole('button', { name: 'Home' }))
  await user.click(await screen.findByRole('button', { name: 'Select model, current model Home' }))
  const reopened = within(screen.getByRole('group', { name: 'Select model' }))
  await reopened.findByRole('button', { name: label })
  await user.type(reopened.getByRole('searchbox'), '{Enter}')
  expect(localStorage.getItem('llama-cpp.chatModel')).toBe(other.id)
  expect(reopened.getByRole('button', { name: 'Home' })).toHaveAttribute('aria-pressed', 'true')
})

test.each([false, true])('saved chats switch local models only on Send and restore the last saved choice, Coding=%s', async coding => {
  let loaded = standard.id
  const switchModel = vi.fn(async (_previous: string, next: string) => {
    loaded = next
    return { phase: 'ready', id: next }
  })
  vi.stubGlobal('confirm', vi.fn(() => true))
  vi.stubGlobal('localModelLibrary', {
    runtimeStatus: async () => ({ phase: 'ready', id: loaded }),
    list: async () => ({ models: [standard, uncensored] }), switchModel,
  })
  const app = setupDesktop()
  const { user, bridge, remount } = app
  const chats = coding ? app.codingChats : app.chats
  const scope = coding ? { workspace: 'coding', projectId: 'app' } : {}
  app.codingProjects.set('app', 'Desktop')
  chats.set('local', {
    id: 'local', title: 'Local notes', model: standard.id, provider: 'llama.cpp', mode: 'chat',
    connection: 'llama-cpp', localOnly: false, projectId: coding ? 'app' : null,
    exchanges: [{ id: 'first', question: 'Remember red', reply: 'Noted.', model: standard.id, connection: 'llama-cpp' }],
  })
  bridge.askLlama.mockResolvedValueOnce({ reply: 'Red.' }).mockResolvedValueOnce({ reply: 'Still red.' })
  async function reopen(expected: string) {
    remount()
    if (coding) await user.click(screen.getByRole('button', { name: 'Coding' }))
    await user.click(await screen.findByRole('button', { name: 'Local notes' }))
    return screen.findByRole('button', { name: 'Select model, current model ' + expected })
  }
  const draft = () => screen.getByRole('textbox', { name: coding ? 'Coding message' : 'Message Redstein' })
  const initial = await reopen(label)
  await user.type(draft(), 'Which color?')
  await user.click(initial)
  const menu = within(screen.getByRole('group', { name: 'Select model' }))
  expect(menu.queryByRole('button', { name: /ChatGPT|API|Codex/ })).toBeNull()
  await user.click(menu.getByRole('button', { name: 'Uncensored' }))
  await user.click(await menu.findByRole('button', { name: uncensoredLabel }))
  expect(draft()).toHaveValue('Which color?')
  expect(switchModel).not.toHaveBeenCalled()
  expect(bridge.askLlama).not.toHaveBeenCalled()
  expect(localStorage.getItem('chat.connection')).toBeNull()
  await user.click(screen.getByRole('button', { name: 'Send message' }))
  await waitFor(() => expect(chats.get('local')?.exchanges).toHaveLength(2))
  expect(bridge.askLlama.mock.calls[0][1]).toMatchObject({
    ...scope, chatId: 'local', connection: 'llama-cpp-uncensored', model: uncensored.id, previousTurnId: 'first',
  })
  await user.click(await reopen(uncensoredLabel))
  const reopened = within(screen.getByRole('group', { name: 'Select model' }))
  expect(reopened.queryByRole('button', { name: /ChatGPT|API|Codex/ })).toBeNull()
  await user.click(reopened.getByRole('button', { name: 'Local' }))
  await user.click(await reopened.findByRole('button', { name: label }))
  await user.type(draft(), 'Again?{Enter}')
  await waitFor(() => expect(chats.get('local')?.exchanges).toHaveLength(3))
  expect(bridge.askLlama.mock.calls[1][1]).toMatchObject({
    ...scope, chatId: 'local', connection: 'llama-cpp', model: standard.id, previousTurnId: bridge.askLlama.mock.calls[0][0],
  })
  await reopen(label)
  const notices = within(screen.getByRole('log')).getAllByRole('note')
  await waitFor(() => expect(notices[0]).toHaveTextContent(`Model changed from ${label} to ${uncensoredLabel}.`))
  expect(notices[1]).toHaveTextContent(`Model changed from ${uncensoredLabel} to ${label}.`)
  expect(chats.get('local')?.exchanges.map(turn => turn.model)).toEqual([standard.id, uncensored.id, standard.id])
  expect(chats.get('local')?.localOnly).toBe(true)
  expect(switchModel).toHaveBeenCalledTimes(2)
  expect(bridge.askChatGPT).not.toHaveBeenCalled()
  expect(bridge.askRedstein).not.toHaveBeenCalled()
})

test('a saved Ask chat can replace a missing Standard model with another loaded Standard model', async () => {
  vi.stubGlobal('localModelLibrary', {
    runtimeStatus: async () => ({ phase: 'ready', id: other.id }),
    list: async () => ({ models: [other] }),
  })
  const { user, chats, bridge, remount } = setupDesktop()
  chats.set('local', {
    id: 'local', title: 'Old notes', model: standard.id, provider: 'llama.cpp', mode: 'chat',
    connection: 'llama-cpp', localOnly: true,
    exchanges: [{ id: 'first', question: 'Remember red', reply: 'Noted.', model: standard.id, connection: 'llama-cpp' }],
  })
  remount()
  await user.click(await screen.findByRole('button', { name: 'Old notes' }))
  await screen.findByText(/Choose another local model/)
  await user.type(screen.getByRole('textbox', { name: 'Message Redstein' }), 'Which color?')
  expect(screen.getByRole('button', { name: 'Send message' })).toBeDisabled()
  await user.click(screen.getByRole('button', { name: /Select model/ }))
  await user.click(await screen.findByRole('button', { name: 'Home' }))
  expect(bridge.askLlama).not.toHaveBeenCalled()
  await user.click(screen.getByRole('button', { name: 'Send message' }))
  expect(bridge.askLlama).toHaveBeenCalledWith(expect.any(String), {
    chatId: 'local', connection: 'llama-cpp', model: other.id, previousTurnId: 'first', prompt: 'Which color?',
  })
})

test.each([false, true])('unloaded 35B appears after 9B, is searchable and loads only on Send, Coding=%s', async coding => {
  const name = 'Qwen 3.5 35B A3B Uncensored HauhauCS Aggressive'
  const shortName = 'Qwen 3.5 35B A3B Uncensored'
  const entry = { ...other, id: standard.id, category: 'uncensored', name }
  const { user, menu, library, bridge } = await openLocal(undefined, coding, entry)
  await user.click(menu.getByRole('button', { name: 'Uncensored' }))
  expect((await menu.findByRole('button', { name: uncensoredLabel })).previousElementSibling).toBeNull()
  expect(menu.getByRole('button', { name: shortName }).textContent).toBe(shortName)
  await user.type(menu.getByRole('searchbox'), 'HauhauCS{Enter}')
  expect(await screen.findByRole('button', { name: 'Select model, current model ' + shortName })).toBeVisible()
  if (!coding) expect(localStorage.getItem('llama-cpp-uncensored.chatModel')).toBe(entry.id)
  await user.type(screen.getByRole('textbox', { name: coding ? 'Coding message' : 'Message Redstein' }), 'Hello')
  if (coding) {
    expect(screen.getByRole('button', { name: 'Send message' })).toBeDisabled()
    await user.click(screen.getByRole('button', { name: 'Desktop' }))
  }
  expect(library.load).not.toHaveBeenCalled()
  library.load.mockImplementation(async () => {
    const ready = { phase: 'ready', id: entry.id }
    library.runtimeStatus = async () => ready
    return ready
  })
  bridge.askLlama.mockResolvedValueOnce({ reply: 'Hi' })
  await user.click(screen.getByRole('button', { name: 'Send message' }))
  await waitFor(() => expect(bridge.askLlama).toHaveBeenCalledExactlyOnceWith(expect.any(String),
    expect.objectContaining({ model: entry.id, connection: 'llama-cpp-uncensored', prompt: 'Hello' })))
  expect(library.load).toHaveBeenCalledExactlyOnceWith(entry.id, 'auto', undefined, expect.any(String))
  expect(library.load).toHaveBeenCalledBefore(bridge.askLlama)
  expect(screen.queryByRole('button', { name: /^Speed,/ })).toBeNull()
})

test('Coding lists installed defaults first even while another model is loaded', async () => {
  const { user, menu, library, bridge } = await openLocal(other.id, true)
  await menu.findByRole('button', { name: 'Home' })
  expect(menu.getByRole('button', { name: label }).previousElementSibling).toBeNull()
  await user.click(menu.getByRole('button', { name: 'Uncensored' }))
  expect(await menu.findByRole('button', { name: uncensoredLabel })).toBeVisible()
  expect(library.load).not.toHaveBeenCalled()
  expect(bridge.askLlama).not.toHaveBeenCalled()
})

test.each([
  { category: 'Local', entry: standard, expected: label },
  { category: 'Uncensored', entry: uncensored, expected: uncensoredLabel },
])('Coding shows the loaded $category model name in the list and composer', async ({ category, entry, expected }) => {
  const { user, menu } = await openLocal(entry.id, true)
  if (category === 'Uncensored') await user.click(menu.getByRole('button', { name: category }))
  const row = await menu.findByRole('button', { name: expected })
  expect(row.textContent).toBe(expected)
  await user.click(row)
  expect(await screen.findByRole('button', { name: 'Select model, current model ' + expected })).toBeVisible()
})

test.each(['Nova', 'Nova Abliterated'])('labels %s from its GGUF variant only once', async name => {
  const entry = { ...other, id: standard.id, category: 'uncensored', name, fileName: 'Nova-Abliterated-Q4.gguf' }
  const { user, menu } = await openLocal(entry.id, false, entry)
  await user.click(menu.getByRole('button', { name: 'Uncensored' }))
  await user.click(await menu.findByRole('button', { name: 'Nova Abliterated' }))
  expect(await screen.findByRole('button', { name: 'Select model, current model Nova Abliterated' })).toBeVisible()
})

test.each(['Hf', 'gemma-4-12b-it-qat-q4_0'])('verified Gemma with the GGUF name %s uses its short label', async name => {
  const entry = { ...standard, name }
  const { menu } = await openLocal(entry.id, false, entry)
  expect(await menu.findByRole('button', { name: label })).toBeVisible()
})

test('a library name alone does not identify the registered default', async () => {
  const entry = { ...other, id: standard.id, name: standard.name }
  const { menu } = await openLocal(entry.id, false, entry)
  expect(await menu.findByRole('button', { name: entry.name })).toBeVisible()
  expect(menu.queryByRole('button', { name: label })).toBeNull()
})

test('an unavailable registration does not appear as a default', async () => {
  const { menu } = await openLocal(other.id, false, { ...standard, status: 'missing' })
  await menu.findByRole('button', { name: 'Home' })
  expect(menu.queryByRole('button', { name: label })).toBeNull()
})
