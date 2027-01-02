import { act, fireEvent, screen, waitFor, within } from '@testing-library/react'
import { expect, test, vi } from 'vitest'
import { setupDesktop } from './desktop'

const button = (name: string) => screen.getByRole('button', { name })

test('a saved plan chat switches models on send and restores the notice without changing the default', async () => {
  const send = vi.fn().mockResolvedValue({ status: 'success', text: 'Second reply' })
  const savePreference = vi.fn()
  vi.stubGlobal('sendCodexMessage', send)
  vi.stubGlobal('codexModelPreference', {
    read: async () => ({ accountKey: 'owner', model: 'gpt-6.2-sol', models: [
      { id: 'one', model: 'gpt-6.2-sol' }, { id: 'two', model: 'gpt-6.2-astra' },
    ] }),
    save: savePreference,
  })
  const { user, codingProjects, codingChats, repository, remount } = setupDesktop()
  codingProjects.set('app', 'Desktop')
  codingChats.set('task', {
    id: 'task', title: 'First task', projectId: 'app', accountKey: 'owner',
    provider: 'openai', connection: 'chatgpt', mode: 'codex',
    exchanges: [{ id: 'first', question: 'First task', reply: 'First reply', model: 'gpt-6.2-sol', connection: 'chatgpt' }],
  })
  repository.sources.mockResolvedValue({ paths: ['C:\\Demo'] })
  repository.list.mockResolvedValue({ entries: [{ name: 'app.ts', kind: 'file' }] })
  const source = 'const sample = true\r\n\r\nexport { sample }\r\n'
  repository.preview.mockResolvedValue({ text: source })
  async function reopen() {
    await user.click(button('Coding'))
    await user.click(await screen.findByRole('button', { name: 'First task' }))
    await screen.findByText('First reply')
  }
  await reopen()
  const draft = screen.getByLabelText('Coding message')
  await user.type(draft, 'Continue')
  await user.click(button('Attach files'))
  await user.click(await screen.findByLabelText('Select app.ts'))
  await user.click(button('Attach selected files'))
  await user.click(button('Close files'))
  await user.click(button('Select model, current model GPT-6.2 Sol'))
  for (const name of ['API', 'Local', 'Uncensored']) expect(button(name)).toBeDisabled()
  await user.click(button('GPT-6.2 Astra'))
  expect(draft).toHaveValue('Continue')
  expect(screen.getByLabelText('Attached files')).toHaveTextContent('app.ts')
  expect(button('Send message')).toBeEnabled()
  expect(screen.queryByLabelText('About model changes')).toBeNull()
  expect(send).not.toHaveBeenCalled()
  await user.click(button('Send message'))
  const dialog = await screen.findByRole('dialog', { name: 'Review before sending' })
  expect(dialog).toHaveTextContent('OpenAI via ChatGPT · GPT-6.2 Astra')
  const review = within(dialog)
  const content = await review.findByRole('code')
  expect(review.getByText('TypeScript')).toBeVisible()
  expect(content.textContent).toBe(source)
  expect(content.querySelector('.token.keyword')).toHaveTextContent('const')
  expect(content.querySelector('[data-line="3"]')).not.toBeNull()
  await user.click(review.getByRole('button', { name: 'Word wrap' }))
  await user.click(review.getByRole('button', { name: 'Copy code' }))
  expect(await navigator.clipboard.readText()).toBe(source)
  expect(repository.preview).toHaveBeenCalledOnce()
  expect(send).not.toHaveBeenCalled()
  send.mockResolvedValueOnce({ status: 'context-error', error: 'An attached file changed.' })
  await user.click(button('Send with files'))
  expect(await screen.findByText('An attached file changed.')).toBeVisible()
  expect(draft).toHaveValue('Continue')
  expect(screen.getByLabelText('Attached files')).toHaveTextContent('app.ts')
  expect(codingChats.get('task')?.exchanges).toHaveLength(1)
  await user.click(button('Send message'))
  expect((await screen.findByRole('code')).textContent).toBe(source)
  expect(send).toHaveBeenCalledOnce()
  await user.click(button('Send with files'))
  await screen.findByText('Second reply')
  expect(screen.queryByLabelText('Attached files')).toBeNull()
  expect(codingChats.get('task')?.exchanges.at(-1)?.question).toBe('Continue')
  expect(send).toHaveBeenCalledWith(expect.any(String), expect.objectContaining({
    prompt: 'Continue', contextFiles: [{ source: 'C:\\Demo', path: 'app.ts', reviewedText: source }],
    chatId: 'task', previousTurnId: 'first', model: 'gpt-6.2-astra', accountKey: 'owner', projectId: 'app',
  }))
  const notice = 'Model changed from GPT-6.2 Sol to GPT-6.2 Astra.'
  expect(screen.getByRole('note')).toHaveTextContent(notice)
  expect(savePreference).not.toHaveBeenCalled()
  remount()
  await reopen()
  expect(screen.getByRole('note')).toHaveTextContent(notice)
  expect(button('Select model, current model GPT-6.2 Astra')).toBeEnabled()
})

test('Coding API runs through Codex and reopens on the same connection with no ChatGPT fallback', async () => {
  const send = vi.fn<Window['sendCodexMessage']>()
    .mockResolvedValueOnce({ status: 'api-unavailable' })
    .mockResolvedValue({ status: 'success', text: 'API reply' })
  vi.stubGlobal('sendCodexMessage', send)
  vi.stubGlobal('openAISettings', { status: async () => ({ suffix: '1234' }) })
  vi.stubGlobal('codexModelPreference', { read: async () => ({ error: 'Signed out' }) })
  const { user, bridge, codingProjects, codingChats, remount, emitUpdate } = setupDesktop()
  codingProjects.set('app', 'Desktop')
  await user.click(button('Coding'))
  await user.click(button('Desktop'))
  await user.click(button('Select model'))
  await user.click(button('API'))
  await user.click(await screen.findByRole('button', { name: 'GPT-6.2 Sol' }))
  expect(screen.queryByLabelText('Chat connection')).toBeNull()
  await user.click(button('Intelligence level, Medium'))
  await user.click(button('High'))
  const input = screen.getByRole('textbox', { name: 'Coding message' })
  await user.type(input, 'API task{Enter}')
  await screen.findByText(/Check your OpenAI API key/)
  expect(input).toHaveValue('API task')
  expect(send).toHaveBeenCalledOnce()
  expect(bridge.desktopChats.save).not.toHaveBeenCalled()
  await user.click(button('Send message'))
  await screen.findByText('API reply')
  const [id, { chatId }] = send.mock.calls[1]
  const route = { chatId, projectId: 'app', workspace: 'coding', model: 'gpt-6.2-sol', connection: 'openai-api', effort: 'high' }
  expect(send.mock.calls[1][1]).toEqual({ ...route, prompt: 'API task' })
  expect(localStorage.getItem('openai.reasoningEffort.gpt-6.2-sol')).toBe('high')
  expect(codingChats.get(chatId)).toMatchObject({ connection: 'openai-api', mode: 'codex' })
  expect(screen.queryByLabelText('Reply statistics')).toBeNull()
  localStorage.setItem('openai.reasoningEffort.gpt-6.2-sol', 'low')
  remount()
  await user.click(button('Coding'))
  await user.click(await screen.findByRole('button', { name: 'API task' }))
  await screen.findByText('API reply')
  expect(screen.queryByLabelText('Reply statistics')).toBeNull()
  expect(screen.queryByLabelText('Chat connection')).toBeNull()
  expect(button('Intelligence level, High')).toBeEnabled()
  let finish!: () => void
  send.mockImplementationOnce(() => new Promise(resolve => {
    finish = () => resolve({ status: 'success', text: 'Follow-up reply' })
  }))
  await user.type(screen.getByRole('textbox', { name: 'Coding message' }), 'Continue{Enter}')
  const [followUpId, followUp] = send.mock.calls[2]
  expect(followUp).toEqual({ ...route, previousTurnId: id, prompt: 'Continue' })
  const clock = vi.spyOn(Date, 'now').mockReturnValue(Date.now() + 2000)
  try {
    act(() => emitUpdate(followUpId, 'Follow-up'))
    expect(await screen.findByText('Follow-up')).toBeVisible()
    expect(bridge.desktopChats.save).toHaveBeenCalledOnce()
  } finally {
    clock.mockRestore()
  }
  await act(async () => finish())
  expect(bridge.desktopChats.save).toHaveBeenCalledTimes(2)
  expect(bridge.desktopChats.save).toHaveBeenLastCalledWith(
    chatId, followUpId, 'Continue', 'Follow-up reply', route.model, undefined, 'app',
    { workspace: 'coding', connection: 'openai-api', mode: 'codex', previousTurnId: id, effort: 'high' },
  )
  expect(codingChats.get(chatId)?.exchanges).toHaveLength(2)
  await screen.findByText('Follow-up reply')
  await user.click(button('Select model, current model GPT-6.2 Sol'))
  expect(button('Local')).toBeDisabled()
  expect(button('Uncensored')).toBeDisabled()
  await user.click(button('GPT-6.2 Astra'))
  await user.type(screen.getByLabelText('Coding message'), 'Switch{Enter}')
  await waitFor(() => expect(codingChats.get(chatId)?.exchanges).toHaveLength(3))
  expect(send.mock.calls[3][1]).toMatchObject({
    chatId, connection: 'openai-api', previousTurnId: send.mock.calls[2][0], model: 'gpt-6.2-astra',
  })
  expect(bridge.askRedstein).not.toHaveBeenCalled()
  expect(bridge.askChatGPT).not.toHaveBeenCalled()
})

async function selectCodingUltrafast() {
  const send = vi.fn<Window['sendCodexMessage']>().mockResolvedValue({ status: 'success', text: 'API reply' })
  vi.stubGlobal('sendCodexMessage', send)
  vi.stubGlobal('openAISettings', { status: async () => ({ suffix: '1234' }) })
  vi.stubGlobal('codexModelPreference', { read: async () => ({ error: 'Signed out' }) })
  const { user, bridge, codingProjects } = setupDesktop()
  bridge.listOpenAIModels.mockResolvedValue({
    models: ['gpt-6.2-sol'], reasoning_efforts: { 'gpt-6.2-sol': ['medium', 'high'] },
    speed_tiers: { 'gpt-6.2-sol': ['fast', 'ultrafast'] },
  })
  codingProjects.set('app', 'Desktop')
  await user.click(button('Coding'))
  await user.click(button('Desktop'))
  await user.click(button('Select model'))
  await user.click(button('API'))
  await user.click(await screen.findByRole('button', { name: 'GPT-6.2 Sol' }))
  await user.click(button('Speed, Normal'))
  await user.click(button('Ultrafast'))
  expect(send).not.toHaveBeenCalled()
  const input = screen.getByRole('textbox', { name: 'Coding message' })
  return { user, bridge, send, input }
}

test('Coding API explains a speed rejection and waits for a manual retry with the draft intact', async () => {
  const { user, bridge, send, input } = await selectCodingUltrafast()
  send.mockResolvedValueOnce({ status: 'speed-unavailable' })
  await user.type(input, 'Keep my draft{Enter}')
  expect(await screen.findByText('OpenAI rejected this speed. Choose another speed or model and try again.')).toBeVisible()
  expect(input).toHaveValue('Keep my draft')
  expect(button('Speed, Ultrafast')).toBeEnabled()
  expect(button('Intelligence level, Medium')).toBeEnabled()
  expect(bridge.desktopChats.save).not.toHaveBeenCalled()
  expect(bridge.askChatGPT).not.toHaveBeenCalled()
  expect(send).toHaveBeenCalledOnce()
  await user.click(button('Speed, Ultrafast'))
  await user.click(button('Normal'))
  expect(send).toHaveBeenCalledOnce()
  await user.click(button('Send message'))
  await screen.findByText('API reply')
  expect(send.mock.calls[1][1]).toMatchObject({ connection: 'openai-api', prompt: 'Keep my draft', effort: 'medium' })
  expect(send.mock.calls[1][1].speed).toBeUndefined()
})

test('Coding API uses the chosen speed independently of intelligence and can return to Normal', async () => {
  const { user, send, input } = await selectCodingUltrafast()
  send.mockResolvedValueOnce({ status: 'success', text: 'API reply', outputTokens: 35, reportedSpeed: 'fast' })
  await user.type(input, 'First{Enter}')
  await screen.findByText('API reply')
  expect(send.mock.calls[0][1]).toMatchObject({ connection: 'openai-api', effort: 'medium', speed: 'ultrafast' })
  expect(await screen.findByLabelText('Reply statistics')).toHaveTextContent('35 tokens')
  await user.click(button('Speed, Ultrafast'))
  await user.click(button('Normal'))
  await user.type(input, 'Continue{Enter}')
  await waitFor(() => expect(send).toHaveBeenCalledTimes(2))
  expect(send.mock.calls[1][1].speed).toBeUndefined()
})

const uncensored = '28abc739-597a-45a8-8079-b6304ed64243'
const standard = '4a6f1200-13c5-4051-b30b-d1db8d471e51'

async function openLocal(tab: 'Local' | 'Uncensored', withOtherChat = false) {
  const codex = vi.fn()
  vi.stubGlobal('sendCodexMessage', codex)
  vi.stubGlobal('codexModelPreference', { read: async () => ({ error: 'Signed out' }) })
  const id = tab === 'Local' ? standard : uncensored
  const ready = { phase: 'ready', id }
  const runtimeStatus = vi.fn().mockResolvedValue(ready)
  const load = vi.fn().mockImplementation(async () => {
    runtimeStatus.mockResolvedValue(ready)
    return ready
  })
  const cancelLoad = vi.fn().mockResolvedValue({ phase: 'idle' })
  vi.stubGlobal('localModelLibrary', {
    runtimeStatus, load, cancelLoad,
    list: async () => ({ models: [{ id, name: 'Home', category: tab === 'Local' ? 'standard' : 'uncensored', status: 'available' }] }),
  })
  const desktop = setupDesktop()
  desktop.codingProjects.set('app', 'Desktop')
  if (withOtherChat) {
    desktop.codingChats.set('other', {
      id: 'other', projectId: 'app', title: 'Other chat', provider: 'openai', connection: 'openai-api', mode: 'codex',
      exchanges: [{ id: 'other-turn', model: 'gpt-6.2-sol', question: 'Other question', reply: 'Elsewhere', connection: 'openai-api' }],
    })
  }
  const { user } = desktop
  await user.click(button('Coding'))
  await user.click(button('Select model'))
  await user.click(button(tab))
  await user.click(await screen.findByRole('button', { name: tab === 'Local' ? 'Home' : 'Home Uncensored' }))
  const input = screen.getByRole('textbox', { name: 'Coding message' })
  await user.type(input, 'Local task')
  expect(button('Send message')).toBeDisabled()
  await user.click(button('Desktop'))
  return { ...desktop, codex, input, runtimeStatus, load, cancelLoad }
}

async function startLocalCodingReply(tab: 'Local' | 'Uncensored') {
  const desktop = await openLocal(tab, true)
  await desktop.user.click(button('Send message'))
  await waitFor(() => expect(desktop.bridge.askLlama).toHaveBeenCalledOnce())
  return desktop
}

test('a first local Coding reply stays reachable while generating and becomes one saved chat', async () => {
  const { user, bridge, planRequests } = await startLocalCodingReply('Local')
  await user.click(button('Other chat'))
  await screen.findByText('Elsewhere')
  await user.click(button('Local task'))
  expect(button('Stop response')).toBeEnabled()
  expect(bridge.desktopChats.load).toHaveBeenCalledExactlyOnceWith('other', 'coding')
  await user.click(button('Other chat'))
  await screen.findByText('Elsewhere')
  await act(async () => planRequests[0].resolve({ reply: 'Finished in background' }))
  expect(await screen.findByRole('button', { name: 'Pin chat Local task' })).toBeInTheDocument()
  expect(screen.getAllByRole('button', { name: 'Local task' })).toHaveLength(1)
  expect(screen.queryByText('Finished in background')).toBeNull()
  expect(bridge.desktopChats.save).toHaveBeenCalledOnce()
  expect(bridge.askLlama).toHaveBeenCalledOnce()
})

test('a failed first local Coding save can be retried after navigation without regenerating', async () => {
  const { user, bridge, planRequests, codingChats } = await startLocalCodingReply('Local')
  const save = bridge.desktopChats.save
  save.mockResolvedValueOnce({ error: 'Storage busy' })
  await act(async () => planRequests[0].resolve({ reply: 'Unsaved answer' }))
  await screen.findByRole('button', { name: 'Retry saving reply' })
  await user.click(button('Other chat'))
  await screen.findByText('Elsewhere')
  await user.click(button('Local task'))
  expect(bridge.desktopChats.load).toHaveBeenCalledExactlyOnceWith('other', 'coding')
  expect(await screen.findByText('Unsaved answer')).toBeVisible()
  expect(button('Choose project')).toHaveTextContent('Desktop')
  expect(button('Select model, current model Home')).toBeDisabled()
  expect(screen.getByRole('alert')).toHaveTextContent('Storage busy')
  await user.click(button('Retry saving reply'))
  await screen.findByRole('button', { name: 'Pin chat Local task' })
  expect(screen.queryByRole('button', { name: 'Retry saving reply' })).toBeNull()
  expect(save).toHaveBeenCalledTimes(2)
  expect(save.mock.calls[1]).toEqual(save.mock.calls[0])
  expect(bridge.askLlama).toHaveBeenCalledOnce()
  expect(codingChats.get(save.mock.calls[0][0])).toMatchObject({
    projectId: 'app', localOnly: true, connection: 'llama-cpp', model: standard,
    exchanges: [{ id: planRequests[0].id, reply: 'Unsaved answer' }],
  })
  expect(screen.getAllByRole('button', { name: 'Local task' })).toHaveLength(1)
})

function delayLocalLock(bridge: ReturnType<typeof setupDesktop>['bridge'], error?: string) {
  const lock = bridge.desktopChats.lockLocal
  const persist = lock.getMockImplementation()!
  let release!: () => void
  const waiting = new Promise<void>(resolve => { release = resolve })
  lock.mockImplementationOnce(async (...args) => {
    await waiting
    if (error) return { error }
    return persist(...args)
  })
  return release
}

test.each(['Local', 'Uncensored'] as const)('Stop during the first %s lock keeps Coding local without generating', async tab => {
  const { user, bridge, input, codex, codingChats } = await openLocal(tab)
  const release = delayLocalLock(bridge)
  const lock = bridge.desktopChats.lockLocal
  bridge.askLlama.mockResolvedValue({ reply: 'Manual reply' })
  await user.click(button('Send message'))
  await waitFor(() => expect(lock).toHaveBeenCalledOnce())
  const [chatId] = lock.mock.calls[0]
  await user.type(input, 'Next task')
  await user.click(button('Stop response'))
  expect(input).toHaveValue('Local task\n\nNext task')
  expect(button('Send message')).toBeDisabled()
  await act(async () => release())
  expect(input).toHaveValue('Local task\n\nNext task')
  expect(bridge.askLlama).not.toHaveBeenCalled()
  expect(bridge.desktopChats.save).not.toHaveBeenCalled()
  expect(bridge.stopRedstein).not.toHaveBeenCalled()
  expect(bridge.askChatGPT).not.toHaveBeenCalled()
  expect(bridge.askRedstein).not.toHaveBeenCalled()
  expect(codex).not.toHaveBeenCalled()

  const picker = screen.getByRole('button', { name: /Select model, current model Home/ })
  await user.click(picker)
  const menu = within(screen.getByRole('group', { name: 'Select model' }))
  expect(menu.queryByRole('button', { name: /ChatGPT|Codex|API/ })).toBeNull()
  await user.click(picker)
  await user.click(button('Send message'))
  await screen.findByText('Manual reply')
  expect(lock).toHaveBeenCalledOnce()
  expect(bridge.askLlama).toHaveBeenCalledOnce()
  expect(bridge.desktopChats.save).toHaveBeenCalledOnce()
  expect(codingChats.get(chatId)).toMatchObject({ localOnly: true, projectId: 'app' })
})

test('a failed local lock after Stop keeps one draft and retries the lock on manual Send', async () => {
  const { user, bridge, input } = await openLocal('Local')
  const release = delayLocalLock(bridge, 'Local lock failed')
  await user.click(button('Send message'))
  await waitFor(() => expect(bridge.desktopChats.lockLocal).toHaveBeenCalledOnce())
  await user.click(button('Stop response'))
  expect(input).toHaveValue('Local task')
  await act(async () => release())
  expect(await screen.findByRole('alert')).toHaveTextContent('Local lock failed')
  expect(input).toHaveValue('Local task')
  expect(bridge.askLlama).not.toHaveBeenCalled()
  expect(bridge.desktopChats.save).not.toHaveBeenCalled()

  bridge.askLlama.mockResolvedValue({ reply: 'Retry succeeded' })
  await user.click(button('Send message'))
  await screen.findByText('Retry succeeded')
  expect(bridge.desktopChats.lockLocal).toHaveBeenCalledTimes(2)
  expect(bridge.desktopChats.lockLocal.mock.calls[1]).toEqual(bridge.desktopChats.lockLocal.mock.calls[0])
  expect(bridge.askLlama).toHaveBeenCalledOnce()
  expect(bridge.desktopChats.save).toHaveBeenCalledOnce()
})

test('starting another Coding chat keeps a local model load and both drafts separate', async () => {
  const { user, bridge, runtimeStatus, load, cancelLoad, planRequests } = await openLocal('Local')
  runtimeStatus.mockResolvedValue({ phase: 'idle' })
  let finish!: () => void
  load.mockImplementationOnce(() => new Promise(resolve => {
    finish = () => {
      const ready = { phase: 'ready', id: standard }
      runtimeStatus.mockResolvedValue(ready)
      resolve(ready)
    }
  }))
  await user.click(button('Send message'))
  await screen.findByText('Loading model…')
  await user.click(button('New chat for Desktop'))
  const next = screen.getByRole('textbox', { name: 'Coding message' })
  expect(next).toHaveValue('')
  await user.type(next, 'New task')
  expect(within(screen.getByRole('list', { name: 'Desktop chats' })).getByRole('button', { name: 'Local task' })).toBeVisible()
  expect(cancelLoad).not.toHaveBeenCalled()
  await act(async () => finish())
  await waitFor(() => expect(bridge.askLlama).toHaveBeenCalledOnce())
  expect(bridge.askLlama.mock.calls[0][1]).toMatchObject({ prompt: 'Local task', projectId: 'app' })
  await act(async () => planRequests[0].resolve({ reply: 'Background answer' }))
  await waitFor(() => expect(bridge.desktopChats.save).toHaveBeenCalledOnce())
  expect(next).toHaveValue('New task')
  expect(screen.queryByText('Background answer')).toBeNull()
  await user.click(button('Local task'))
  expect(await screen.findByText('Background answer')).toBeVisible()
})

test('stopping a Coding model load after navigation preserves the draft and ignores late readiness', async () => {
  const { user, bridge, runtimeStatus, load, cancelLoad } = await openLocal('Local')
  runtimeStatus.mockResolvedValue({ phase: 'idle' })
  let finish!: () => void
  load.mockImplementationOnce(() => new Promise(resolve => {
    finish = () => resolve({ phase: 'ready', id: standard })
  }))
  await user.click(button('Send message'))
  expect(await screen.findByText('Loading model…')).toBeVisible()
  expect(button('Choose project')).toBeDisabled()
  await user.click(button('New chat for Desktop'))
  await user.click(button('Local task'))
  await user.click(button('Stop loading model'))
  expect(cancelLoad).toHaveBeenCalledExactlyOnceWith(standard, load.mock.calls[0][3])
  await act(async () => finish())
  expect(screen.getByRole('textbox', { name: 'Coding message' })).toHaveValue('Local task')
  expect(button('Send message')).toBeEnabled()
  expect(bridge.desktopChats.lockLocal).not.toHaveBeenCalled()
  expect(bridge.askLlama).not.toHaveBeenCalled()
  expect(bridge.desktopChats.save).not.toHaveBeenCalled()
})

test('Stop during the local-only write keeps attached files and requires fresh confirmation', async () => {
  const { bridge, user, input, repository } = await openLocal('Local')
  const release = delayLocalLock(bridge)
  repository.sources.mockResolvedValue({ paths: ['C:\\Demo'] })
  repository.list.mockResolvedValue({ entries: [{ name: 'app.ts', kind: 'file' }] })
  repository.preview.mockResolvedValueOnce({ text: 'first version' }).mockResolvedValue({ text: 'updated version' })
  bridge.askLlama.mockResolvedValue({ reply: 'Local reply' })
  await user.click(button('Files'))
  await user.click(await screen.findByLabelText('Select app.ts'))
  await user.click(button('Attach selected files'))
  await user.click(button('Close files'))
  await user.click(button('Send message'))
  await screen.findByText('first version')
  await user.click(button('Send with files'))
  await waitFor(() => expect(bridge.desktopChats.lockLocal).toHaveBeenCalledOnce())
  await user.click(button('Stop response'))
  await act(async () => release())
  expect(input).toHaveValue('Local task')
  expect(screen.getByLabelText('Attached files')).toHaveTextContent('app.ts')
  expect(repository.preview).toHaveBeenCalledOnce()
  expect(bridge.askLlama).not.toHaveBeenCalled()
  expect(bridge.desktopChats.save).not.toHaveBeenCalled()

  await user.click(button('Send message'))
  expect(await screen.findByText('updated version')).toBeVisible()
  expect(bridge.askLlama).not.toHaveBeenCalled()
  await user.click(button('Send with files'))
  await screen.findByText('Local reply')
  expect(bridge.askLlama).toHaveBeenCalledOnce()
  expect(bridge.askLlama.mock.calls[0][1]).toMatchObject({
    contextFiles: [{ source: 'C:\\Demo', path: 'app.ts', reviewedText: 'updated version' }],
  })
})

test('local file sends require confirmation and failures restore the draft for a fresh review', async () => {
  const { bridge, user, input, repository, codex } = await openLocal('Local')
  repository.sources.mockResolvedValue({ paths: ['C:\\Demo'] })
  repository.list.mockResolvedValue({ entries: [{ name: 'app.ts', kind: 'file' }] })
  repository.preview.mockResolvedValueOnce({ error: 'File unavailable' })
    .mockResolvedValueOnce({ text: 'first version' }).mockResolvedValue({ text: 'second version' })
  bridge.askLlama.mockResolvedValueOnce({ error: 'File changed. Review again.' }).mockResolvedValue({ reply: 'Local reply' })
  await user.click(button('Files'))
  await user.click(await screen.findByLabelText('Select app.ts'))
  await user.click(button('Attach selected files'))
  await user.click(button('Close files'))
  await user.click(button('Send message'))
  expect(await screen.findByRole('alert')).toHaveTextContent('File unavailable')
  expect(button('Send with files')).toBeDisabled()
  await user.click(button('Cancel'))
  expect(bridge.askLlama).not.toHaveBeenCalled()
  await user.click(button('Send message'))
  expect(await screen.findByText('first version')).toBeVisible()
  expect(screen.getByRole('dialog')).toHaveTextContent('Local · Home')
  await user.click(button('Send with files'))
  expect(await screen.findByText('File changed. Review again.')).toBeVisible()
  expect(input).toHaveValue('Local task')
  expect(screen.getByLabelText('Attached files')).toBeVisible()
  await user.click(button('Send message'))
  expect(await screen.findByText('second version')).toBeVisible()
  await user.click(button('Send with files'))
  await screen.findByText('Local reply')
  expect(bridge.askLlama.mock.calls[1][1]).toMatchObject({
    prompt: 'Local task', contextFiles: [{ source: 'C:\\Demo', path: 'app.ts', reviewedText: 'second version' }],
  })
  expect(screen.queryByLabelText('Attached files')).toBeNull()
  await user.type(input, 'Follow up{Enter}')
  expect(bridge.askLlama.mock.calls[2][1]).not.toHaveProperty('contextFiles')
  expect(codex).not.toHaveBeenCalled()
})

test.each(['Local', 'Uncensored'] as const)('%s uses the Coding project and resumes locally after a restart without ChatGPT', async tab => {
  const { bridge, user, remount, codex, codingChats, chats, runtimeStatus, load } = await openLocal(tab)
  expect(screen.queryByLabelText('Chat connection')).toBeNull()
  expect(screen.queryByRole('button', { name: /^Intelligence level,/ })).toBeNull()
  expect(screen.queryByRole('button', { name: /^Speed,/ })).toBeNull()
  bridge.askLlama.mockResolvedValue({ reply: 'Local result', outputTokens: 40, generationNs: 2_000_000_000 })
  await user.click(button('Send message'))
  await screen.findByText('Local result')
  expect(await screen.findByLabelText('Reply statistics')).toHaveTextContent('20 tok/s · 40 tokens')
  const [id, { chatId }] = bridge.askLlama.mock.calls[0]
  const scope = { workspace: 'coding', projectId: 'app' }
  const isUncensored = tab === 'Uncensored'
  const route = { ...scope, chatId, connection: isUncensored ? 'llama-cpp-uncensored' : 'llama-cpp', model: isUncensored ? uncensored : standard }
  expect(bridge.desktopChats.lockLocal).toHaveBeenCalledWith(chatId, undefined, { ...scope, connection: route.connection })
  expect(bridge.askLlama).toHaveBeenCalledWith(id, { ...route, prompt: 'Local task' })
  expect(codingChats.get(chatId)).toMatchObject({ projectId: 'app', connection: route.connection })
  expect(codingChats.get(chatId)?.localOnly).toBe(true)
  expect(button('Choose project')).toBeDisabled()
  expect(chats.has(chatId)).toBe(false)
  runtimeStatus.mockResolvedValue({ phase: 'idle' })
  remount()
  await user.click(button('Coding'))
  await user.click(await screen.findByRole('button', { name: 'Local task' }))
  await screen.findByText('Local result')
  expect(screen.queryByLabelText('Reply statistics')).toBeNull()
  expect(await screen.findByRole('button', { name: 'Select model, current model Home' + (isUncensored ? ' Uncensored' : '') })).toBeEnabled()
  expect(screen.queryByLabelText('Chat connection')).toBeNull()
  expect(load).not.toHaveBeenCalled()
  await user.type(screen.getByRole('textbox', { name: 'Coding message' }), 'Continue{Enter}')
  await waitFor(() => expect(codingChats.get(chatId)?.exchanges).toHaveLength(2))
  expect(load).toHaveBeenCalledExactlyOnceWith(route.model, 'auto', undefined, expect.any(String))
  expect(bridge.askLlama).toHaveBeenLastCalledWith(expect.any(String), {
    ...route, previousTurnId: id, prompt: 'Continue',
  })
  expect(bridge.desktopChats.save).toHaveBeenLastCalledWith(
    chatId, bridge.askLlama.mock.calls[1][0], 'Continue', 'Local result', route.model, undefined, 'app',
    { workspace: 'coding', connection: route.connection, previousTurnId: id },
  )
  expect(bridge.desktopChats.lockLocal).toHaveBeenCalledOnce()
  expect(codex).not.toHaveBeenCalled()
  expect(bridge.askChatGPT).not.toHaveBeenCalled()
  expect(bridge.askRedstein).not.toHaveBeenCalled()
})

test('a stopped first Uncensored reply stays accessible after opening another Coding chat', async () => {
  const { user, bridge, planRequests, emitPlan } = await startLocalCodingReply('Uncensored')
  act(() => emitPlan(0, 'Partial answer'))
  await screen.findByText('Partial answer')
  await user.click(button('Stop response'))
  expect(bridge.stopRedstein).toHaveBeenCalledExactlyOnceWith(planRequests[0].id)
  await user.click(button('Other chat'))
  await screen.findByText('Elsewhere')
  await act(async () => planRequests[0].resolve({ reply: 'Late answer' }))
  await user.click(button('Local task'))
  expect(await screen.findByText('Partial answer')).toBeVisible()
  expect(screen.queryByText('Late answer')).toBeNull()
  expect(button('Select model, current model Home Uncensored')).toBeEnabled()
  expect(button('Choose project')).toBeDisabled()
  expect(bridge.desktopChats.load).toHaveBeenCalledExactlyOnceWith('other', 'coding')
  expect(bridge.desktopChats.save).not.toHaveBeenCalled()
  expect(bridge.askLlama).toHaveBeenCalledOnce()
})

test('an unavailable standard Local model keeps the Coding draft without cloud fallback', async () => {
  const { bridge, user, input, codex } = await openLocal('Local')
  const error = 'This model is no longer loaded.'
  bridge.askLlama.mockResolvedValue({ error })
  await user.click(button('Send message'))
  expect(await screen.findByText(error)).toBeVisible()
  expect(input).toHaveValue('Local task')
  expect(bridge.askLlama).toHaveBeenCalledOnce()
  expect(bridge.desktopChats.lockLocal).toHaveBeenCalledOnce()
  expect(bridge.desktopChats.save).not.toHaveBeenCalled()
  expect(codex).not.toHaveBeenCalled()
  expect(bridge.askChatGPT).not.toHaveBeenCalled()
  expect(bridge.askRedstein).not.toHaveBeenCalled()
})

test('a failed Uncensored request preserves the draft and keeps Codex locked out', async () => {
  const { bridge, user, input, codex } = await openLocal('Uncensored')
  bridge.askLlama.mockResolvedValue({ error: 'Model unloaded' })
  await user.click(button('Send message'))
  await screen.findByText('Model unloaded')
  expect(input).toHaveValue('Local task')
  await user.click(button('Select model, current model Home Uncensored'))
  const picker = within(screen.getByRole('group', { name: 'Select model' }))
  expect(picker.getByRole('button', { name: 'Local' })).toBeEnabled()
  expect(picker.queryByRole('button', { name: /ChatGPT|Codex|API/ })).toBeNull()
  expect(bridge.desktopChats.save).not.toHaveBeenCalled()
  expect(codex).not.toHaveBeenCalled()
})

async function openCoding() {
  const send = vi.fn<Window['sendCodexMessage']>().mockResolvedValue({ status: 'success', text: 'Done' })
  vi.stubGlobal('sendCodexMessage', send)
  vi.stubGlobal('codexModelPreference', {
    read: async () => ({ accountKey: 'account', model: null }),
    save: async () => ({ ok: true }),
  })
  vi.stubGlobal('listCodexModels', async () => ({
    status: 'success', models: [{ id: 'entry', model: 'code', displayName: 'Code model' }],
  }))
  const desktop = setupDesktop()
  desktop.codingProjects.set('app', 'Desktop')
  desktop.codingProjects.set('api', 'Backend')
  await desktop.user.click(button('Coding'))
  const input = screen.getByRole('textbox', { name: 'Coding message' })
  await desktop.user.type(input, '  Build a timer  ')
  await desktop.user.click(button('Select model'))
  await desktop.user.click(await screen.findByRole('button', { name: 'Code model' }))
  return { ...desktop, input, send }
}

test('two Coding chats save independently when the second finishes first', async () => {
  const { user, input, send, bridge } = await openCoding()
  let finish!: () => void
  send.mockImplementationOnce(() => new Promise(resolve => {
    finish = () => resolve({ status: 'success', text: 'Timer ready' })
  }))
  await user.click(button('Desktop'))
  await user.click(button('Send message'))
  await user.type(input, 'Timer follow-up')
  await user.click(button('New chat for Backend'))
  const next = screen.getByRole('textbox', { name: 'Coding message' })
  expect(next).toHaveValue('')
  await user.type(next, 'Check API{Enter}')
  await screen.findByText('Done')
  expect(send).toHaveBeenCalledTimes(2)
  const [, first] = send.mock.calls[0]
  const [, second] = send.mock.calls[1]
  expect(first.chatId).not.toBe(second.chatId)
  await act(async () => finish())
  const save = bridge.desktopChats.save
  await waitFor(() => expect(save).toHaveBeenCalledTimes(2))
  expect(save.mock.calls.map(args => [args[0], args[6]])).toEqual([
    [second.chatId, 'api'], [first.chatId, 'app'],
  ])
  expect(screen.queryByText('Timer ready')).toBeNull()
  await user.click(button('Build a timer'))
  expect(await screen.findByText('Timer ready')).toBeVisible()
  expect(screen.getByRole('textbox', { name: 'Coding message' })).toHaveValue('Timer follow-up')
  expect(bridge.stopRedstein).not.toHaveBeenCalled()
})

async function reviewTimerFile() {
  const desktop = await openCoding()
  const { user, repository } = desktop
  repository.sources.mockResolvedValue({ paths: ['C:\\Demo'] })
  repository.list.mockResolvedValue({ entries: [{ name: 'timer.ts', kind: 'file' }] })
  repository.preview.mockResolvedValue({ text: 'const timer = 123' })
  await user.click(button('Desktop'))
  await user.click(button('Attach files'))
  await user.click(await screen.findByLabelText('Select timer.ts'))
  await user.click(button('Attach selected files'))
  await user.click(button('Close files'))
  await user.click(button('Send message'))
  expect((await screen.findByRole('code')).textContent).toBe('const timer = 123')
  return desktop
}

test('stopping before output restores attachments and requires a fresh review before resending', async () => {
  const { user, input, send, bridge, repository } = await reviewTimerFile()
  let finish!: () => void
  send.mockImplementationOnce(() => new Promise(resolve => {
    finish = () => resolve({ status: 'success', text: 'Late reply' })
  }))
  await user.click(button('Send with files'))
  await user.click(button('Stop response'))
  await act(async () => finish())
  expect(bridge.stopRedstein).toHaveBeenCalledWith(send.mock.calls[0][0])
  expect(bridge.desktopChats.save).not.toHaveBeenCalled()
  expect(screen.queryByText('Late reply')).toBeNull()
  expect(input).toHaveValue('  Build a timer  ')
  expect(screen.getByLabelText('Attached files')).toHaveTextContent('timer.ts')
  expect(repository.preview).toHaveBeenCalledOnce()
  repository.preview.mockResolvedValue({ text: 'const timer = 456' })
  await user.click(button('Send message'))
  expect((await screen.findByRole('code')).textContent).toBe('const timer = 456')
  await user.click(button('Cancel'))
  expect(send).toHaveBeenCalledOnce()
  expect(bridge.desktopChats.save).not.toHaveBeenCalled()
})

test('retrying a failed save never rereads or resends the confirmed file', async () => {
  const { user, input, send, bridge, repository } = await reviewTimerFile()
  const save = bridge.desktopChats.save
  save.mockResolvedValueOnce({ error: 'Storage busy' })
  await user.click(button('Send with files'))
  const retry = await screen.findByRole('button', { name: 'Retry saving reply' })
  expect(send.mock.calls[0][1].contextFiles).toEqual([
    { source: 'C:\\Demo', path: 'timer.ts', reviewedText: 'const timer = 123' },
  ])
  expect(screen.getByLabelText('Attached files')).toHaveTextContent('timer.ts')
  await user.type(input, 'Next task{Enter}')
  await user.click(retry)
  await waitFor(() => expect(button('Send message')).toBeEnabled())
  expect(save.mock.calls[1]).toEqual(save.mock.calls[0])
  expect(save.mock.calls[0][2]).toBe('Build a timer')
  expect(JSON.stringify(save.mock.calls)).not.toMatch(/timer\.ts|const timer = 123/)
  expect(screen.queryByLabelText('Attached files')).toBeNull()
  expect(input).toHaveValue('Next task')
  expect(send).toHaveBeenCalledOnce()
  await user.click(button('Send message'))
  expect(send.mock.calls[1][1]).not.toHaveProperty('contextFiles')
  expect(repository.preview).toHaveBeenCalledOnce()
})

async function startCodingReply() {
  const desktop = await openCoding()
  const { user, send } = desktop
  let finish!: (result: Awaited<ReturnType<Window['sendCodexMessage']>>) => void
  send.mockImplementationOnce(() => new Promise(resolve => { finish = resolve }))
  await user.click(button('Desktop'))
  await user.click(button('Send message'))
  return { ...desktop, finish }
}

test('creating a project during a reply keeps the reply and follow-up draft in the original chat', async () => {
  const { user, input, send, finish, codingChats } = await startCodingReply()
  const { chatId } = send.mock.calls[0][1]
  await user.type(input, 'Next')
  await user.click(button('New project'))
  await user.type(screen.getByRole('textbox', { name: 'Project name' }), 'Mobile')
  await user.click(button('Create project'))
  expect(button('Choose project')).toHaveTextContent('Mobile')
  expect(screen.getByRole('textbox', { name: 'Coding message' })).toHaveValue('')
  await act(async () => finish({ status: 'success', text: 'Done' }))
  await waitFor(() => expect(codingChats.get(chatId)?.projectId).toBe('app'))
  expect(screen.queryByText('Done')).toBeNull()
  await user.click(button('Build a timer'))
  expect(await screen.findByText('Done')).toBeVisible()
  expect(screen.getByRole('textbox', { name: 'Coding message' })).toHaveValue('Next')
  expect(send).toHaveBeenCalledOnce()
})

test('Coding keeps request-specific steps beside a restored draft until editing', async () => {
  const { user, input, send, emitStatus, finish } = await startCodingReply()
  const id = send.mock.calls[0][0]
  act(() => {
    emitStatus(id, 'verifying')
    emitStatus(id, 'verifying')
    emitStatus('another-request', 'reading')
  })
  expect(screen.getByText('Checking project and chat…')).toBeVisible()
  act(() => emitStatus(id, 'requesting'))
  expect(screen.getByText('Waiting for model…')).toBeVisible()
  await act(async () => finish({ status: 'interrupted' }))
  act(() => emitStatus(id, 'finishing'))
  expect(input).toHaveValue('  Build a timer  ')
  await user.click(button('Request failed'))
  expect(screen.getByText('Checking project and chat')).toBeVisible()
  expect(screen.getByText('Waiting for model')).toBeVisible()
  expect(screen.queryByText('Checking attached files')).toBeNull()
  expect(screen.queryByText('Closing Codex')).toBeNull()
  await user.type(input, '!')
  expect(screen.queryByText('Waiting for model')).toBeNull()
})

test('Coding accepts a draft while streaming and finishing but waits for a manual send after saving', async () => {
  const { user, bridge, send, input, emitUpdate, emitStatus, finish } = await startCodingReply()
  const save = bridge.desktopChats.save.getMockImplementation()!
  let release!: () => void
  const waiting = new Promise<void>(resolve => { release = resolve })
  bridge.desktopChats.save.mockImplementationOnce(async (...args) => {
    await waiting
    return save(...args)
  })
  const id = send.mock.calls[0][0]
  act(() => emitUpdate(id, 'Done'))
  await screen.findByText('Done')
  expect(screen.getByText('Writing reply…')).toBeVisible()
  await user.type(input, 'Next{Enter}')
  expect(input).toHaveValue('Next')
  expect(button('Stop response')).toBeEnabled()
  expect(send).toHaveBeenCalledOnce()
  act(() => emitStatus(id, 'finishing'))
  expect(screen.queryByText('Finishing…')).toBeNull()
  await user.keyboard('{Enter}')
  expect(send).toHaveBeenCalledOnce()
  await act(async () => finish({ status: 'success', text: 'Done' }))
  expect(await screen.findByText('Saving reply…')).toBeVisible()
  expect(screen.queryByLabelText('Reply statistics')).toBeNull()
  expect(screen.queryByText('Finishing…')).toBeNull()
  await user.type(input, ' task{Enter}')
  expect(button('Send message')).toBeDisabled()
  expect(send).toHaveBeenCalledOnce()
  await act(async () => release())
  await waitFor(() => expect(button('Send message')).toBeEnabled())
  await user.click(screen.getByRole('button', { name: /Reply saved ·/ }))
  expect(screen.getByText('Closing Codex')).toBeVisible()
  expect(screen.getByText('Saving reply')).toBeVisible()
  expect(screen.queryByText('Finishing…')).toBeNull()
  expect(input).toHaveValue('Next task')
  expect(send).toHaveBeenCalledOnce()
  await user.click(button('Send message'))
  expect(send.mock.calls[1][1]).toMatchObject({ prompt: 'Next task', previousTurnId: id })
  await waitFor(() => expect(bridge.desktopChats.save).toHaveBeenCalledTimes(2))
})

test.each(['failure', 'stop'])('Coding restores the original prompt alongside the next draft on %s before output', async outcome => {
  const { user, input, send, finish, bridge } = await startCodingReply()
  await user.type(input, 'Next task')
  if (outcome === 'failure') await act(async () => finish({ status: 'interrupted' }))
  else await user.click(button('Stop response'))
  expect(input).toHaveValue('  Build a timer  \n\nNext task')
  expect(send).toHaveBeenCalledOnce()
  expect(bridge.desktopChats.save).not.toHaveBeenCalled()
})

test('no project blocks submit and a rejected project restores the exact Coding draft', async () => {
  const { user, input, bridge, send } = await openCoding()
  expect(button('Send message')).toBeDisabled()
  expect(screen.getByText('Choose a Coding project before sending.')).toBeVisible()
  fireEvent.submit(input.closest('form')!)
  await user.type(input, '{Enter}')
  expect(input).toHaveValue('  Build a timer  ')
  expect(send).not.toHaveBeenCalled()
  await user.click(button('Desktop'))
  send.mockResolvedValueOnce({ status: 'project-required' })
  await user.click(button('Send message'))
  expect(await screen.findByRole('alert')).toHaveTextContent('Choose an available Coding project')
  expect(input).toHaveValue('  Build a timer  ')
  expect(send).toHaveBeenCalledOnce()
  expect(bridge.desktopChats.save).not.toHaveBeenCalled()
  expect(bridge.askRedstein).not.toHaveBeenCalled()
  expect(bridge.askChatGPT).not.toHaveBeenCalled()
  expect(bridge.askLlama).not.toHaveBeenCalled()
})

test('a Coding save retry retains the verified project and a new chat gets a fresh ID', async () => {
  const { user, input, send, bridge } = await openCoding()
  const save = bridge.desktopChats.save
  save.mockResolvedValueOnce({ error: 'Storage busy' })
  await user.click(button('Desktop'))
  await user.click(button('Send message'))
  const retry = await screen.findByRole('button', { name: 'Retry saving reply' })
  expect(button('Save failed')).toBeVisible()
  await user.type(input, 'Next{Enter}')
  expect(screen.getByRole('alert')).toHaveTextContent('Storage busy')
  expect(send).toHaveBeenCalledOnce()
  expect(button('New chat for Backend')).toBeDisabled()
  expect(button('Backend')).toBeDisabled()
  expect(button('Choose project')).toBeDisabled()
  await user.click(retry)
  await waitFor(() => expect(retry).not.toBeInTheDocument())
  expect(save.mock.calls[1]).toEqual(save.mock.calls[0])
  expect(screen.getByRole('button', { name: /Reply saved ·/ })).toBeVisible()
  expect(send).toHaveBeenCalledOnce()
  expect(button('Choose project')).toBeDisabled()
  expect(button('Select model, current model Code model')).toBeEnabled()
  expect(input).toHaveValue('Next')
  await waitFor(() => expect(button('Send message')).toBeEnabled())
  await user.type(input, '{Enter}')
  await waitFor(() => expect(save).toHaveBeenCalledTimes(3))
  expect(save.mock.calls[2][6]).toBe('app')
  expect(save.mock.calls[2][7]).toMatchObject({ workspace: 'coding', previousTurnId: send.mock.calls[0][0] })
  await waitFor(() => expect(button('New chat for Backend')).toBeEnabled())
  await user.click(button('New chat for Backend'))
  expect(button('Choose project')).toHaveTextContent('Backend')
  expect(screen.queryByText('Done')).toBeNull()
  expect(button('Select model, current model Code model')).toBeEnabled()
  await user.type(screen.getByRole('textbox', { name: 'Coding message' }), 'New task{Enter}')
  expect(send.mock.calls[2][1].chatId).not.toBe(send.mock.calls[0][1].chatId)
  expect(send.mock.calls[2][1].projectId).toBe('api')
  expect(send.mock.calls[2][1].previousTurnId).toBeUndefined()
  await waitFor(() => expect(save).toHaveBeenCalledTimes(4))
})

const models = [
  { id: 'first', model: 'one', displayName: 'Model One' },
  { id: 'second', model: 'two', displayName: 'Model Two' },
]

test('Coding restores the account’s intelligence level and sends the selected level with Codex', async () => {
  const send = vi.fn<Window['sendCodexMessage']>().mockResolvedValue({ status: 'success', text: 'Done' })
  const save = vi.fn().mockResolvedValue({ ok: true })
  vi.stubGlobal('sendCodexMessage', send)
  vi.stubGlobal('codexModelPreference', {
    read: async () => ({
      accountKey: 'current', model: 'one', efforts: { one: 'low' },
      models: [{ ...models[0], reasoningEfforts: ['low', 'medium', 'high'], defaultReasoningEffort: 'medium', speeds: ['fast'] }],
    }),
    save,
  })
  const { user, codingProjects, remount } = setupDesktop()
  codingProjects.set('project', 'Desktop')
  await user.click(button('Coding'))
  await user.click(button('Desktop'))
  await user.click(await screen.findByRole('button', { name: 'Intelligence level, Low' }))
  await user.click(button('High'))
  await waitFor(() => expect(save).toHaveBeenCalledWith('current', 'one', 'high'))
  await user.click(button('Speed, Normal'))
  expect(button('Ultrafast')).toBeDisabled()
  await user.click(button('Fast'))
  expect(send).not.toHaveBeenCalled()
  await user.type(screen.getByRole('textbox', { name: 'Coding message' }), 'Build{Enter}')
  await screen.findByText('Done')
  expect(send.mock.calls[0][1]).toMatchObject({ accountKey: 'current', model: 'one', effort: 'high', speed: 'fast' })
  expect(localStorage.getItem('openai.reasoningEffort.one')).toBeNull()
  remount()
  await user.click(button('Coding'))
  await user.click(await screen.findByRole('button', { name: 'Build' }))
  await screen.findByText('Done')
  await user.click(await screen.findByRole('button', { name: 'Intelligence level, High' }))
  await user.click(button('Medium'))
  await user.type(screen.getByRole('textbox', { name: 'Coding message' }), 'Continue{Enter}')
  await waitFor(() => expect(send.mock.calls[1][1]).toMatchObject({ model: 'one', effort: 'medium' }))
  expect(save).toHaveBeenCalledOnce()
})

test('new Coding drafts reuse the saved model from the session without launching Codex or saving again', async () => {
  const list = vi.fn()
  const save = vi.fn()
  const send = vi.fn().mockResolvedValue({ status: 'success', text: 'Done' })
  vi.stubGlobal('listCodexModels', list)
  vi.stubGlobal('sendCodexMessage', send)
  vi.stubGlobal('codexModelPreference', {
    read: async () => ({ accountKey: 'current', model: 'two', models }), save,
  })
  const { user, codingProjects } = setupDesktop()
  codingProjects.set('project', 'Desktop')
  await user.click(button('Coding'))
  expect(await screen.findByRole('button', { name: 'Select model, current model Model Two' })).toBeEnabled()
  await user.click(button('New chat for Desktop'))
  expect(await screen.findByRole('button', { name: 'Select model, current model Model Two' })).toBeEnabled()
  expect(button('Choose project')).toHaveTextContent('Desktop')
  await user.type(screen.getByRole('textbox', { name: 'Coding message' }), 'Hello')
  expect(list).not.toHaveBeenCalled()
  expect(save).not.toHaveBeenCalled()
  expect(send).not.toHaveBeenCalled()
  expect(screen.queryByRole('button', { name: /^Intelligence level,/ })).toBeNull()
  expect(screen.queryByRole('button', { name: /^Speed,/ })).toBeNull()
  await user.click(button('Send message'))
  expect(send.mock.calls[0][1].speed).toBeUndefined()
  expect(send.mock.calls[0][1].effort).toBeUndefined()
  expect(send).toHaveBeenCalledExactlyOnceWith(expect.any(String), expect.objectContaining({
    projectId: 'project', model: 'two', accountKey: 'current', prompt: 'Hello',
  }))
  await screen.findByText('Done')
})

test('an existing draft keeps its own choice across navigation and cannot silently switch accounts', async () => {
  let preference = { accountKey: 'original', model: 'one', models }
  let changed!: () => void
  vi.stubGlobal('onCodexModelsChanged', (listener: () => void) => { changed = listener })
  vi.stubGlobal('codexModelPreference', { read: async () => preference, save: async () => ({ ok: true }) })
  const list = vi.fn()
  vi.stubGlobal('listCodexModels', list)
  const { user, codingProjects } = setupDesktop()
  codingProjects.set('project', 'Desktop')
  await user.click(button('Coding'))
  await user.click(button('Desktop'))
  await user.type(screen.getByRole('textbox', { name: 'Coding message' }), 'My draft')
  expect(button('Send message')).toBeEnabled()
  await user.click(button('Ask Redstein'))
  preference = { ...preference, model: 'two' }
  await user.click(button('Coding'))
  expect(await screen.findByRole('button', { name: 'Select model, current model Model One' })).toBeEnabled()
  await user.click(button('Ask Redstein'))
  preference = { ...preference, accountKey: 'other' }
  await act(async () => changed())
  await user.click(button('Coding'))
  expect(button('Select model')).toBeEnabled()
  expect(screen.queryByRole('button', { name: /^Speed,/ })).toBeNull()
  expect(button('Send message')).toBeDisabled()
  expect(screen.getByRole('textbox', { name: 'Coding message' })).toHaveValue('My draft')
  expect(list).not.toHaveBeenCalled()
  await user.click(button('Select model'))
  await user.click(await screen.findByRole('button', { name: 'Model Two' }))
  expect(button('Send message')).toBeEnabled()
})

test('a cached catalog missing the saved model leaves the Coding draft unselected', async () => {
  const list = vi.fn()
  vi.stubGlobal('listCodexModels', list)
  vi.stubGlobal('codexModelPreference', { read: async () => ({ accountKey: 'a', model: 'retired', models }) })
  const { user, codingProjects } = setupDesktop()
  codingProjects.set('project', 'Desktop')
  await user.click(button('Coding'))
  await user.click(button('Desktop'))
  await user.type(screen.getByRole('textbox', { name: 'Coding message' }), 'Keep me')
  expect(button('Select model')).toBeEnabled()
  expect(button('Send message')).toBeDisabled()
  expect(list).not.toHaveBeenCalled()
})
