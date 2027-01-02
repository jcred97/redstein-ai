import { act, screen, waitFor, within } from '@testing-library/react'
import { expect, test, vi } from 'vitest'
import type { RuntimeStatus } from '../src/bridge/localModels'
import { setupDesktop, simulateKeyChange } from './desktop'
import { makePdf } from './pdfFile'

const id = '4a6f1200-13c5-4051-b30b-d1db8d471e51'
const homeLabel = (uncensored: boolean) => uncensored ? 'Home model Uncensored' : 'Home model'
const button = (name: string | RegExp) => screen.getByRole('button', { name })
const trigger = () => screen.findByRole('button', { name: /Select model/ })
const history = () => within(screen.getByRole('navigation', { name: 'Chat history' }))

test.each(['llama-cpp', 'ollama', 'llama-cpp-uncensored', 'ollama-uncensored'])(
  'an empty or legacy local preference (%s) uses the verified Ask default for its category', async connection => {
    localStorage.setItem('chat.connection', connection)
    if (connection.startsWith('ollama')) localStorage.setItem(connection + '.chatModel', 'legacy:8b')
    const uncensored = connection.endsWith('-uncensored')
    const entry = uncensored
      ? { id, name: 'Redstein Uncensored', displayName: 'Qwen 3.5 9B Uncensored', redsteinUncensored: true, category: 'uncensored', status: 'available' }
      : { id, name: 'Redstein Standard', displayName: 'Gemma 4 12B', redsteinStandard: true, category: 'standard', status: 'available' }
    vi.stubGlobal('localModelLibrary', {
      runtimeStatus: async () => ({ phase: 'ready', id }), list: async () => ({ models: [entry] }),
    })
    const { user, bridge } = setupDesktop()
    const expectedName = uncensored ? 'Qwen 3.5 9B Uncensored' : 'Gemma 4 12B'
    await screen.findByRole('button', { name: 'Select model, current model ' + expectedName })
    expect(bridge.askLlama).not.toHaveBeenCalled()
    expect(bridge.desktopChats.lockLocal).not.toHaveBeenCalled()
    await user.type(screen.getByRole('textbox', { name: 'Message Redstein' }), 'Hi{Enter}')
    await waitFor(() => expect(bridge.askLlama).toHaveBeenCalledWith(expect.any(String),
      expect.objectContaining({ connection: uncensored ? 'llama-cpp-uncensored' : 'llama-cpp', model: id, prompt: 'Hi' })))
    expect(bridge.desktopChats.lockLocal).toHaveBeenCalledBefore(bridge.askLlama)
  })

test.each(['', 'removed-standard-id'])('installing the default refreshes an empty Local chat with preference "%s"', async previous => {
  localStorage.setItem('chat.connection', 'llama-cpp')
  if (previous) localStorage.setItem('llama-cpp.chatModel', previous)
  const list = vi.fn().mockResolvedValue({ models: [] })
  const load = vi.fn()
  vi.stubGlobal('localModelLibrary', { runtimeStatus: async () => ({ phase: 'idle' }), list, load })
  const { bridge } = setupDesktop()
  await waitFor(() => expect(list).toHaveBeenCalled())
  list.mockResolvedValue({ models: [
    { id, name: 'Redstein Standard', displayName: 'Gemma 4 12B', redsteinStandard: true, category: 'standard', status: 'available' },
  ] })
  await act(async () => { window.dispatchEvent(new Event('local-model-library-changed')) })
  expect(await screen.findByRole('button', { name: 'Select model, current model Gemma 4 12B' })).toBeVisible()
  expect(localStorage.getItem('llama-cpp.chatModel')).toBe(previous || null)
  expect(load).not.toHaveBeenCalled()
  expect(bridge.askLlama).not.toHaveBeenCalled()
})

test('a legacy local preference without a verified default never sends its tag or falls back to cloud', async () => {
  localStorage.setItem('chat.connection', 'ollama-uncensored')
  localStorage.setItem('ollama-uncensored.chatModel', 'old:8b')
  vi.stubGlobal('localModelLibrary', { list: async () => ({ models: [] }) })
  const { bridge, user } = setupDesktop()
  const draft = screen.getByRole('textbox', { name: 'Message Redstein' })
  await user.type(draft, 'Private{Enter}')
  expect(draft).toHaveValue('Private')
  expect(button('Send message')).toBeDisabled()
  expect(document.body).not.toHaveTextContent('old:8b')
  expect(bridge.askLlama).not.toHaveBeenCalled()
  expect(bridge.askChatGPT).not.toHaveBeenCalled()
  expect(bridge.askRedstein).not.toHaveBeenCalled()
  expect(bridge.desktopChats.lockLocal).not.toHaveBeenCalled()
})

test.each(['available', 'missing'])('a registered local choice takes priority over the Ask default when its file is %s', async status => {
  localStorage.setItem('chat.connection', 'llama-cpp')
  localStorage.setItem('llama-cpp.chatModel', 'previous')
  const entry = { id, name: 'Redstein Standard', redsteinStandard: true, category: 'standard', status: 'available' }
  vi.stubGlobal('localModelLibrary', {
    runtimeStatus: async () => ({ phase: 'ready', id }), list: async () => ({ models: [
      entry, { id: 'previous', name: 'Another model', category: 'standard', status },
    ] }),
  })
  const { bridge } = setupDesktop()
  await screen.findByRole('button', { name: 'Select model, current model Another model' })
  expect(button('Send message')).toBeDisabled()
  expect(bridge.askLlama).not.toHaveBeenCalled()
})

function homeModel(uncensored: boolean) {
  return {
    id, name: 'Home model', status: 'available', category: uncensored ? 'uncensored' : 'standard',
    redsteinStandard: !uncensored, redsteinUncensored: uncensored,
  }
}

async function prepareColdSend(uncensored = false) {
  localStorage.setItem('chat.connection', uncensored ? 'llama-cpp-uncensored' : 'llama-cpp')
  const entry = homeModel(uncensored)
  const runtimeStatus = vi.fn().mockResolvedValue({ phase: 'idle' })
  let resolveLoad!: (status: RuntimeStatus) => void
  const pending = new Promise<RuntimeStatus>(resolve => { resolveLoad = resolve })
  const load = vi.fn().mockReturnValue(pending)
  function finish(status: RuntimeStatus) {
    runtimeStatus.mockResolvedValue(status)
    resolveLoad(status)
  }
  const cancelLoad = vi.fn().mockResolvedValue({ phase: 'idle' })
  const switchModel = vi.fn()
  vi.stubGlobal('localModelLibrary', { runtimeStatus, list: async () => ({ models: [entry] }), load, cancelLoad, switchModel })
  const { user, bridge, planRequests, chats } = setupDesktop()
  await screen.findByRole('button', { name: 'Select model, current model ' + homeLabel(uncensored) })
  const input = screen.getByRole('textbox', { name: 'Message Redstein' })
  await user.type(input, 'Private draft')
  await waitFor(() => expect(button('Send message')).toBeEnabled())
  expect(load).not.toHaveBeenCalled()
  return { user, bridge, input, runtimeStatus, load, cancelLoad, switchModel, finish, entry, planRequests, chats }
}

test.each(['checking', 'loading'])('switching chats while %s keeps both local requests independent', async phase => {
  const { user, bridge, runtimeStatus, load, cancelLoad, finish, planRequests, chats } = await prepareColdSend()
  let checked!: (status: RuntimeStatus) => void
  if (phase === 'checking') runtimeStatus.mockReturnValueOnce(new Promise(resolve => { checked = resolve }))
  await user.click(button('Send message'))
  if (phase === 'loading') await waitFor(() => expect(load).toHaveBeenCalledOnce())
  await user.click(button('New chat'))
  expect(cancelLoad).not.toHaveBeenCalled()
  if (phase === 'checking') await act(async () => checked({ phase: 'idle' }))
  await waitFor(() => expect(load).toHaveBeenCalledOnce())
  await act(async () => finish({ phase: 'ready', id, backend: 'cuda' }))
  await waitFor(() => expect(planRequests).toHaveLength(1))
  const first = bridge.askLlama.mock.calls[0][1]
  expect(first.prompt).toBe('Private draft')
  runtimeStatus.mockResolvedValue({ phase: 'ready', id, backend: 'cuda', busy: true })
  await user.type(screen.getByRole('textbox', { name: 'Message Redstein' }), 'Second question{Enter}')
  await waitFor(() => expect(planRequests).toHaveLength(2))
  expect(bridge.askLlama.mock.calls[1][1].chatId).not.toBe(first.chatId)
  await user.click(button('Private draft'))
  await user.click(button('Second question'))
  expect(bridge.stopRedstein).not.toHaveBeenCalled()
  await user.click(button('Stop response'))
  expect(bridge.stopRedstein).toHaveBeenCalledExactlyOnceWith(planRequests[1].id)
  await act(async () => planRequests[0].resolve({ reply: 'Background answer' }))
  await waitFor(() => expect(chats.get(first.chatId)?.exchanges[0].reply).toBe('Background answer'))
  expect(screen.queryByText('Background answer')).toBeNull()
  await user.click(button('Private draft'))
  expect(await screen.findByText('Background answer')).toBeVisible()
  expect(bridge.desktopChats.save).toHaveBeenCalledOnce()
})

test.each([true, false])('a hidden model switch waits for its own chat and rechecks availability, ready=%s', async ready => {
  const { user, bridge, runtimeStatus, switchModel } = await prepareColdSend()
  const confirm = vi.fn(() => false)
  vi.stubGlobal('confirm', confirm)
  let checked!: (status: RuntimeStatus) => void
  runtimeStatus.mockReturnValueOnce(new Promise(resolve => { checked = resolve }))
  await user.click(button('Send message'))
  await user.click(button('New chat'))
  const other = { phase: 'ready', id: 'other', backend: 'cuda' } as const
  await act(async () => checked(other))
  expect(confirm).not.toHaveBeenCalled()
  expect(bridge.askLlama).not.toHaveBeenCalled()
  runtimeStatus.mockResolvedValue(ready ? { ...other, id } : other)
  await user.click(button('Private draft'))
  if (ready) {
    await waitFor(() => expect(bridge.askLlama).toHaveBeenCalledOnce())
    expect(confirm).not.toHaveBeenCalled()
  } else {
    await waitFor(() => expect(confirm).toHaveBeenCalledOnce())
    expect(screen.getByRole('textbox', { name: 'Message Redstein' })).toHaveValue('Private draft')
    expect(bridge.askLlama).not.toHaveBeenCalled()
  }
  expect(switchModel).not.toHaveBeenCalled()
})

test('one Send loads once, ignores a second Enter and locks before the Uncensored reply', async () => {
  const { user, bridge, input, load, finish, runtimeStatus } = await prepareColdSend(true)
  let checked!: (status: RuntimeStatus) => void
  runtimeStatus.mockReturnValueOnce(new Promise<RuntimeStatus>(resolve => { checked = resolve }))
  await user.keyboard('{Enter}{Enter}')
  expect(load).not.toHaveBeenCalled()
  const spinner = history().getByRole('status', { name: 'Reply in progress for Private draft' })
  expect(spinner).toBeVisible()
  expect(history().getByRole('button', { name: 'Private draft' })).toHaveAttribute('aria-current', 'page')
  await act(async () => checked({ phase: 'idle' }))
  const log = within(await screen.findByRole('log'))
  expect(spinner).toBeVisible()
  expect(log.getByLabelText('Your message')).toHaveTextContent('Private draft')
  expect(input).toHaveValue('')
  expect(input).toHaveAttribute('readonly')
  const loading = log.getByRole('button', { name: /Loading model…/ })
  expect(loading.querySelector('.working-dots')).toBeVisible()
  expect(loading).toHaveTextContent(/\d+s/)
  expect(loading).toHaveAttribute('aria-expanded', 'false')
  await user.click(loading)
  expect(loading).toHaveAttribute('aria-expanded', 'true')
  expect(log.getByText('Loading model')).toBeVisible()
  expect(button('Stop loading model')).toBeEnabled()
  expect(screen.queryByRole('button', { name: 'Cancel' })).toBeNull()
  expect(document.body).not.toHaveTextContent(/Preparing|will load when you send/)
  expect(load).toHaveBeenCalledExactlyOnceWith(id, 'auto', undefined, expect.any(String))
  expect(bridge.askLlama).not.toHaveBeenCalled()
  await act(async () => finish({ phase: 'ready', id, backend: 'cuda' }))
  await waitFor(() => expect(bridge.askLlama).toHaveBeenCalledOnce())
  expect(screen.queryByRole('button', { name: /Loading model…/ })).toBeNull()
  expect(screen.getByLabelText('Your message')).toHaveTextContent('Private draft')
  expect(button('Stop response')).toBeEnabled()
  expect(spinner).toBeVisible()
  expect(bridge.askLlama.mock.calls[0][1]).toMatchObject({ model: id, connection: 'llama-cpp-uncensored', prompt: 'Private draft' })
  expect(bridge.desktopChats.lockLocal).toHaveBeenCalledBefore(bridge.askLlama)
  await user.click(button('Stop response'))
  expect(history().queryByRole('status')).toBeNull()
})

test('stopping model loading restores the draft even if the model becomes ready late', async () => {
  const { user, bridge, input, cancelLoad, finish, load } = await prepareColdSend()
  await user.upload(screen.getByLabelText('Choose attachments'), new File(['Private'], 'load.txt'))
  await screen.findByText('load.txt')
  await user.click(button('Send message'))
  await waitFor(() => expect(load).toHaveBeenCalledOnce())
  const stop = button('Stop loading model')
  expect(history().getByRole('status', { name: 'Reply in progress for Private draft' })).toBeVisible()
  expect(stop.closest('form')).toBe(input.closest('form'))
  await user.click(stop)
  expect(cancelLoad).toHaveBeenCalledExactlyOnceWith(id, load.mock.calls[0][3])
  expect(history().queryByRole('status')).toBeNull()
  expect(history().queryByRole('button', { name: 'Private draft' })).toBeNull()
  expect(screen.queryByRole('button', { name: /Loading model…/ })).toBeNull()
  expect(screen.queryByLabelText('Your message')).toBeNull()
  expect(input).toHaveValue('Private draft')
  expect(input).not.toHaveAttribute('readonly')
  await act(async () => finish({ phase: 'ready', id, backend: 'cuda' }))
  expect(input).toHaveValue('Private draft')
  expect(button('Remove load.txt')).toBeEnabled()
  expect(bridge.askLlama).not.toHaveBeenCalled()
  expect(bridge.desktopChats.save).not.toHaveBeenCalled()
})

test('a failed load leaves the draft without retrying or sending to cloud', async () => {
  const { user, bridge, input, load, finish } = await prepareColdSend()
  await user.click(button('Send message'))
  await waitFor(() => expect(load).toHaveBeenCalledOnce())
  await act(async () => finish({ phase: 'idle', error: 'Not enough free NVIDIA memory.' }))
  await screen.findByText(/Not enough free NVIDIA memory/)
  expect(history().queryByRole('status')).toBeNull()
  expect(history().queryByRole('button', { name: 'Private draft' })).toBeNull()
  expect(input).toHaveValue('Private draft')
  expect(screen.queryByLabelText('Your message')).toBeNull()
  expect(load).toHaveBeenCalledOnce()
  expect(bridge.askLlama).not.toHaveBeenCalled()
  expect(bridge.askChatGPT).not.toHaveBeenCalled()
  expect(bridge.askRedstein).not.toHaveBeenCalled()
})

test('a registration that changed during loading cannot receive the draft', async () => {
  const { user, bridge, input, entry, load, finish } = await prepareColdSend()
  await user.click(button('Send message'))
  await waitFor(() => expect(load).toHaveBeenCalledOnce())
  entry.status = 'changed'
  await act(async () => finish({ phase: 'ready', id, backend: 'cuda' }))
  expect(input).toHaveValue('Private draft')
  expect(bridge.askLlama).not.toHaveBeenCalled()
})

test('Send rechecks the shared engine and leaves another active reply running', async () => {
  const { user, bridge, input, runtimeStatus, load, switchModel } = await prepareColdSend()
  const confirm = vi.fn(() => true)
  vi.stubGlobal('confirm', confirm)
  runtimeStatus.mockResolvedValue({ phase: 'ready', id: 'other', backend: 'cuda', busy: true })
  await user.click(button('Send message'))
  expect(input).toHaveValue('Private draft')
  expect(confirm).not.toHaveBeenCalled()
  expect(switchModel).not.toHaveBeenCalled()
  expect(load).not.toHaveBeenCalled()
  expect(bridge.askLlama).not.toHaveBeenCalled()
})

async function selectLoaded(coding: boolean, uncensored: boolean) {
  const runtimeStatus = vi.fn().mockResolvedValue({ phase: 'ready', id, backend: 'cpu' })
  const entry = homeModel(uncensored)
  const switchModel = vi.fn(async () => {
    const ready = { phase: 'ready', id, backend: 'cuda' }
    runtimeStatus.mockResolvedValue(ready)
    return ready
  })
  vi.stubGlobal('localModelLibrary', { runtimeStatus, list: async () => ({ models: [entry] }), switchModel })
  const app = setupDesktop()
  if (coding) {
    app.codingProjects.set('app', 'Desktop')
    await app.user.click(button('Coding'))
  }
  await app.user.click(await trigger())
  const menu = within(screen.getByRole('group', { name: 'Select model' }))
  await app.user.click(menu.getByRole('button', { name: uncensored ? 'Local' : 'Uncensored' }))
  await menu.findByText(uncensored ? /Load a standard model in Settings/ : /Load an uncensored model in Settings/)
  expect(menu.queryByRole('button', { name: homeLabel(uncensored) })).toBeNull()
  await app.user.click(menu.getByRole('button', { name: uncensored ? 'Uncensored' : 'Local' }))
  await app.user.click(await menu.findByRole('button', { name: homeLabel(uncensored) }))
  await screen.findByRole('button', { name: 'Select model, current model ' + homeLabel(uncensored) })
  expect(document.body).not.toHaveTextContent(id)
  return { ...app, runtimeStatus, entry, switchModel }
}

test('replacing the API key leaves an active local request and its local-only lock intact', async () => {
  const changeKey = simulateKeyChange()
  const { user, bridge, chats, planRequests } = await selectLoaded(false, false)
  await user.type(screen.getByRole('textbox', { name: 'Message Redstein' }), 'Private draft{Enter}')
  await waitFor(() => expect(bridge.askLlama).toHaveBeenCalledOnce())
  const { chatId } = bridge.askLlama.mock.calls[0][1]
  await changeKey('replace')
  expect(bridge.stopRedstein).not.toHaveBeenCalled()
  await act(async () => planRequests[0].resolve({ reply: 'Local answer' }))
  await waitFor(() => expect(chats.get(chatId)).toMatchObject({
    localOnly: true, connection: 'llama-cpp', exchanges: [{ question: 'Private draft', reply: 'Local answer' }],
  }))
  expect(bridge.askChatGPT).not.toHaveBeenCalled()
  expect(bridge.askRedstein).not.toHaveBeenCalled()
})

test.each([false, true])('Ask sends selected files once and reopens a text-only local exchange, uncensored=%s', async uncensored => {
  const { Document, Packer, Paragraph } = await import('docx')
  const proposal = new Document({ sections: [{ children: [new Paragraph('Proposal 12:30')] }] })
  const word = new File([await Packer.toArrayBuffer(proposal)], 'plan.docx')
  const pdf = await makePdf({ content: ['Schedule', { text: 'Approved 14:00', pageBreak: 'before' }] })
  const { user, bridge, chats, planRequests, remount } = await selectLoaded(false, uncensored)
  const input = () => screen.getByRole('textbox', { name: 'Message Redstein' })
  const csv = new File(['id,value\nprivate,15.25\nother,4.75'], 'rows.csv')
  const selection = { sheet: 'CSV', range: 'B2:B3', rows: [[{ number: '15.25' }], [{ number: '4.75' }]] }
  bridge.previewLocalSheet.mockResolvedValue({ text: 'Local total: 20.00', total: '20.00' })
  await user.upload(screen.getByLabelText('Choose attachments'), [
    new File(['private'], 'notes.md'), csv, word, pdf,
  ])
  await user.type(await screen.findByRole('textbox', { name: 'Range' }), 'B2:B3')
  await waitFor(() => expect(button('Attach range')).toBeEnabled())
  await user.click(button('Attach range'))
  expect(bridge.previewLocalSheet).toHaveBeenLastCalledWith({ name: csv.name, mime: 'text/csv', size: csv.size, selection })
  await user.click(await screen.findByRole('button', { name: 'Preview rows.csv' }))
  expect(screen.getByRole('table')).toHaveTextContent('15.25')
  expect(screen.getByRole('table')).not.toHaveTextContent('private')
  await user.click(button('Close preview'))
  await user.click(await screen.findByRole('button', { name: 'Preview local.pdf' }))
  const preview = screen.getByRole('dialog')
  expect(preview).toHaveTextContent('Selectable text only')
  expect(preview.querySelector('pre')?.textContent).toBe('[PDF page 1]\nSchedule\n\n[PDF page 2]\nApproved 14:00')
  await user.click(button('Close preview'))
  expect(input()).toHaveAccessibleDescription(/text file contents.*selected spreadsheet ranges.*extracted document text/)
  expect(bridge.desktopChats.lockLocal).not.toHaveBeenCalled()
  expect(bridge.askLlama).not.toHaveBeenCalled()
  await user.type(input(), 'Review files{Enter}')
  await waitFor(() => expect(bridge.askLlama).toHaveBeenCalledOnce())
  const [turnId, request] = bridge.askLlama.mock.calls[0]
  const connection = uncensored ? 'llama-cpp-uncensored' : 'llama-cpp'
  expect(bridge.desktopChats.lockLocal).toHaveBeenCalledBefore(bridge.askLlama)
  expect(request).toMatchObject({
    connection, model: id, prompt: 'Review files',
    localFiles: [
      { name: 'notes.md', mime: 'text/markdown', size: 7, data: btoa('private') },
      { name: 'rows.csv', mime: 'text/csv', selection },
      { name: 'plan.docx', size: word.size, extractedText: '[DOCX body]\nProposal 12:30' },
      { name: 'local.pdf', size: pdf.size, mime: 'application/pdf', extractedText: '[PDF page 1]\nSchedule\n\n[PDF page 2]\nApproved 14:00' },
    ],
  })
  expect(request.localFiles?.[1]).toEqual({ name: 'rows.csv', mime: 'text/csv', size: csv.size, selection })
  expect(request.localFiles?.slice(1).some(file => 'data' in file)).toBe(false)
  const log = within(screen.getByRole('log', { name: 'Conversation' }))
  for (const name of ['notes.md', 'plan.docx', 'local.pdf']) expect(log.getByText(name)).toBeVisible()
  expect(screen.queryByRole('button', { name: 'Remove notes.md' })).toBeNull()
  await act(async () => planRequests[0].resolve({ reply: 'Reviewed.' }))
  await waitFor(() => expect(chats.get(request.chatId)?.exchanges).toHaveLength(1))
  expect(bridge.desktopChats.save.mock.calls[0].slice(2, 6)).toEqual(['Review files', 'Reviewed.', id, undefined])
  expect(screen.getByText('Local total 20.00').parentElement).toHaveTextContent('CSV!B2:B3')
  expect(JSON.stringify(chats.get(request.chatId))).not.toMatch(/notes\.md|rows\.csv|private|cHJpdmF0ZQ==|plan\.docx|local\.pdf|Proposal|Approved/)
  remount()
  await user.click(await screen.findByRole('button', { name: 'Review files' }))
  await screen.findByText('Reviewed.')
  expect(screen.queryByText('Local total 20.00')).toBeNull()
  expect(screen.queryByText('notes.md')).toBeNull()
  await user.type(input(), 'Follow up{Enter}')
  await waitFor(() => expect(bridge.askLlama).toHaveBeenCalledTimes(2))
  expect(bridge.askLlama.mock.calls[1][1]).toEqual({
    chatId: request.chatId, connection, model: id, previousTurnId: turnId, prompt: 'Follow up',
  })
  expect(bridge.askRedstein).not.toHaveBeenCalled()
  expect(bridge.askChatGPT).not.toHaveBeenCalled()
})

test('a local attachment survives overflow and early Stop, and is consumed on a visible Stop', async () => {
  const { user, bridge, planRequests, emitPlan } = await selectLoaded(false, true)
  const input = screen.getByRole('textbox', { name: 'Message Redstein' })
  await user.upload(screen.getByLabelText('Choose attachments'), [
    new File(['data'], 'test.txt'), new File(['more data'], 'extra.md'),
  ])
  await screen.findByText('test.txt')
  await user.type(input, 'Explain{Enter}')
  await user.type(input, 'Next draft')
  await act(async () => planRequests[0].resolve({ error: 'Remove files or shorten the text.' }))
  expect(input).toHaveValue('Explain\n\nNext draft')
  expect(screen.getByText('Remove files or shorten the text.')).toBeInTheDocument()
  await user.click(button('Remove extra.md'))
  expect(screen.queryByText('Remove files or shorten the text.')).toBeNull()
  expect(button('Remove test.txt')).toBeEnabled()
  await user.click(button('Send message'))
  await user.click(button('Stop response'))
  await act(async () => planRequests[1].resolve({ reply: 'Late' }))
  expect(input).toHaveValue('Explain\n\nNext draft')
  expect(button('Remove test.txt')).toBeEnabled()
  await user.click(button('Send message'))
  act(() => emitPlan(2, 'Visible'))
  await screen.findByText('Visible')
  await user.type(input, 'New question')
  await user.click(button('Stop response'))
  await act(async () => planRequests[2].resolve({ error: 'Late' }))
  expect(input).toHaveValue('New question')
  expect(within(screen.getByRole('log')).getByText('test.txt')).toBeVisible()
  expect(screen.queryByRole('button', { name: 'Remove test.txt' })).toBeNull()
  expect(bridge.desktopChats.save).not.toHaveBeenCalled()
  await user.click(button('Send message'))
  expect(bridge.askLlama.mock.calls.map(([, request]) => request.localFiles?.length)).toEqual([2, 1, 1, undefined])
})

test('files stay in the local composer when a prompt would generate an image', async () => {
  const { user, bridge } = await selectLoaded(false, false)
  await user.upload(screen.getByLabelText('Choose attachments'), new File(['read me'], 'memo.txt'))
  await screen.findByText('memo.txt')
  await user.type(screen.getByRole('textbox', { name: 'Message Redstein' }), '/image a cat{Enter}')
  expect(screen.getByText(/Remove attachments to generate an image/)).toBeVisible()
  expect(button('Send message')).toBeDisabled()
  expect(button('Remove memo.txt')).toBeEnabled()
  expect(bridge.askLlama).not.toHaveBeenCalled()
  expect(bridge.generateOpenAIImage).not.toHaveBeenCalled()
})

test.each([false, true])('Ask streams and restores the bound model only after confirmation, uncensored=%s', async uncensored => {
  const { user, bridge, chats, planRequests, emitPlan, remount, runtimeStatus, switchModel } = await selectLoaded(false, uncensored)
  const connection = uncensored ? 'llama-cpp-uncensored' : 'llama-cpp'
  const input = () => screen.getByRole('textbox', { name: 'Message Redstein' })
  await user.type(input(), 'Remember red{Enter}')
  const first = planRequests[0]
  const { chatId } = bridge.askLlama.mock.calls[0][1]
  expect(bridge.askLlama).toHaveBeenCalledWith(first.id, { chatId, connection, model: id, prompt: 'Remember red' })
  expect(bridge.desktopChats.lockLocal).toHaveBeenCalledWith(chatId, undefined)
  act(() => emitPlan(0, 'Noted'))
  await waitFor(() => expect(screen.getByRole('log')).toHaveTextContent('Noted'))
  await act(async () => first.resolve({ reply: 'Noted.', outputTokens: 9, generationNs: 500_000_000 }))
  await waitFor(() => expect(chats.get(chatId)).toMatchObject({ provider: 'llama.cpp', connection }))
  expect(screen.getByLabelText('Reply statistics')).toHaveTextContent('18 tok/s · 9 tokens')
  expect(await trigger()).toBeEnabled()
  remount()
  await user.click(await screen.findByRole('button', { name: 'Remember red' }))
  expect(await screen.findByRole('button', { name: 'Select model, current model ' + homeLabel(uncensored) })).toBeEnabled()
  await user.type(input(), 'Which color?{Enter}')
  expect(bridge.askLlama.mock.calls[1][1]).toMatchObject({ chatId, connection, model: id, previousTurnId: first.id })
  await user.click(button('Stop response'))
  expect(bridge.stopRedstein).toHaveBeenCalledWith(planRequests[1].id)
  await act(async () => planRequests[1].resolve({ reply: 'Late response' }))
  expect(input()).toHaveValue('Which color?')
  expect(screen.queryByText('Late response')).toBeNull()
  const confirm = vi.fn().mockReturnValueOnce(false).mockReturnValueOnce(true)
  vi.stubGlobal('confirm', confirm)
  runtimeStatus.mockResolvedValue({ phase: 'ready', id: 'different-model', backend: 'cuda' })
  remount()
  await user.click(await screen.findByRole('button', { name: 'Remember red' }))
  expect(await screen.findByRole('button', { name: 'Select model, current model ' + homeLabel(uncensored) })).toBeEnabled()
  expect(confirm).not.toHaveBeenCalled()
  await user.type(input(), 'Another question{Enter}')
  await waitFor(() => expect(confirm).toHaveBeenCalledOnce())
  expect(input()).toHaveValue('Another question')
  expect(switchModel).not.toHaveBeenCalled()
  expect(bridge.askLlama).toHaveBeenCalledTimes(2)
  await user.click(button('Send message'))
  await waitFor(() => expect(bridge.askLlama).toHaveBeenCalledTimes(3))
  expect(confirm).toHaveBeenCalledTimes(2)
  expect(switchModel).toHaveBeenCalledExactlyOnceWith('different-model', id, 'auto', undefined, expect.any(String))
  expect(bridge.askLlama.mock.calls[2][1]).toMatchObject({ chatId, connection, model: id, previousTurnId: first.id, prompt: 'Another question' })
  expect(bridge.askChatGPT).not.toHaveBeenCalled()
  expect(bridge.askRedstein).not.toHaveBeenCalled()
})

test.each([
  {
    uncensored: false, partial: '',
    error: 'Your message is too long for this chat. Shorten it by at least 1 token to leave room for a reply.',
  },
  {
    uncensored: true, partial: 'Partial text',
    error: 'The reply reached the model’s context limit and wasn’t saved. Ask for a shorter answer or one part at a time.',
  },
])('Ask restores both drafts after a context limit and waits for Send, uncensored=$uncensored', async ({ uncensored, partial, error }) => {
  const { user, bridge, chats, planRequests, emitPlan } = await selectLoaded(false, uncensored)
  const input = screen.getByRole('textbox', { name: 'Message Redstein' })
  await user.type(input, 'Remember red{Enter}')
  const { chatId, connection } = bridge.askLlama.mock.calls[0][1]
  await act(async () => planRequests[0].resolve({ reply: 'Saved red' }))
  await waitFor(() => expect(chats.get(chatId)?.exchanges).toHaveLength(1))

  await user.type(input, '  Explain colors  {Enter}')
  const log = screen.getByRole('log')
  if (partial) {
    act(() => emitPlan(1, partial))
    await waitFor(() => expect(log).toHaveTextContent(partial))
  }
  await user.type(input, 'Next draft{Enter}')
  expect(input).toHaveValue('Next draft')
  expect(button('Stop response')).toBeEnabled()
  await act(async () => planRequests[1].resolve({ error }))
  expect(await screen.findByRole('alert')).toHaveTextContent(error)
  expect(input).toHaveValue('  Explain colors  \n\nNext draft')
  expect(log).toHaveTextContent('Saved red')
  expect(log).not.toHaveTextContent(/Explain colors|Partial text/)
  expect(chats.get(chatId)).toMatchObject({ localOnly: true, exchanges: [{ id: planRequests[0].id, reply: 'Saved red' }] })
  expect(bridge.desktopChats.save).toHaveBeenCalledOnce()
  expect(bridge.askLlama).toHaveBeenCalledTimes(2)
  expect(bridge.askChatGPT).not.toHaveBeenCalled()
  expect(bridge.askRedstein).not.toHaveBeenCalled()

  await user.clear(input)
  expect(screen.queryByRole('alert')).toBeNull()
  await user.type(input, 'One color?{Enter}')
  expect(bridge.askLlama.mock.calls[2][1]).toEqual({
    chatId, connection, model: id, previousTurnId: planRequests[0].id, prompt: 'One color?',
  })
  await act(async () => planRequests[2].resolve({ reply: 'Red.' }))
  expect(chats.get(chatId)?.exchanges.map(turn => turn.reply)).toEqual(['Saved red', 'Red.'])
})

test('switching local models keeps the extracted PDF and dismisses the previous token shortfall', async () => {
  const other = { ...homeModel(true), id: 'ec56e004-48bc-4b18-8830-b150541b40b9' }
  vi.stubGlobal('localModelLibrary', {
    runtimeStatus: async () => ({ phase: 'ready', id }),
    list: async () => ({ models: [homeModel(false), other] }),
  })
  localStorage.setItem('chat.connection', 'llama-cpp')
  localStorage.setItem('llama-cpp.chatModel', id)
  const { user, bridge } = setupDesktop()
  await screen.findByRole('button', { name: 'Select model, current model Home model' })
  await user.upload(screen.getByLabelText('Choose attachments'), await makePdf({ content: 'Trip plan' }))
  await screen.findByText('local.pdf')
  const error = 'Your message and files are too long for this chat. Shorten the text by at least 531 tokens.'
  bridge.askLlama.mockResolvedValueOnce({ error })
  const input = screen.getByRole('textbox', { name: 'Message Redstein' })
  await user.type(input, 'Review{Enter}')
  expect(await screen.findByRole('alert')).toHaveTextContent(error)
  await user.click(await trigger())
  const menu = within(screen.getByRole('group', { name: 'Select model' }))
  await user.click(menu.getByRole('button', { name: 'Uncensored' }))
  await user.click(await menu.findByRole('button', { name: homeLabel(true) }))
  expect(screen.queryByRole('alert')).toBeNull()
  expect(input).toHaveValue('Review')
  await user.click(button('Preview local.pdf'))
  expect(screen.getByRole('dialog')).toHaveTextContent('Trip plan')
  expect(bridge.askLlama).toHaveBeenCalledOnce()
  expect(bridge.desktopChats.save).not.toHaveBeenCalled()
})

test('an older Ask chat stays local and reopens on its last saved model after a switch exceeds context', async () => {
  const other = { ...homeModel(true), id: 'ec56e004-48bc-4b18-8830-b150541b40b9' }
  vi.stubGlobal('localModelLibrary', {
    runtimeStatus: async () => ({ phase: 'ready', id: other.id }),
    list: async () => ({ models: [homeModel(false), other] }),
  })
  const { user, bridge, chats, remount } = setupDesktop()
  const first = { id: 'one', model: id, question: 'Remember blue', reply: 'Saved blue', connection: 'llama-cpp' as const }
  chats.set('previous', {
    id: 'previous', title: 'Older thread', provider: 'llama.cpp', connection: 'llama-cpp', mode: 'chat',
    localOnly: false, model: id, exchanges: [first],
  })
  remount()
  await user.click(await screen.findByRole('button', { name: 'Older thread' }))
  await user.click(await screen.findByRole('button', { name: 'Select model, current model Home model' }))
  const menu = within(screen.getByRole('group', { name: 'Select model' }))
  expect(menu.queryByRole('button', { name: /ChatGPT|API/ })).toBeNull()
  await user.click(menu.getByRole('button', { name: 'Uncensored' }))
  await user.click(await menu.findByRole('button', { name: homeLabel(true) }))
  const error = 'The saved history leaves too little room for a reply. Start a new local chat with the details you need.'
  bridge.askLlama.mockResolvedValueOnce({ error })
  const input = screen.getByRole('textbox', { name: 'Message Redstein' })
  await user.type(input, 'Color?{Enter}')
  expect(await screen.findByRole('alert')).toHaveTextContent(error)
  expect(input).toHaveValue('Color?')
  expect(bridge.desktopChats.lockLocal).toHaveBeenCalledWith('previous', first.id)
  expect(bridge.desktopChats.lockLocal).toHaveBeenCalledBefore(bridge.askLlama)
  expect(bridge.askLlama).toHaveBeenCalledExactlyOnceWith(expect.any(String), {
    chatId: 'previous', model: other.id, connection: 'llama-cpp-uncensored', previousTurnId: first.id, prompt: 'Color?',
  })
  expect(chats.get('previous')).toMatchObject({ localOnly: true, exchanges: [first] })
  expect(bridge.desktopChats.save).not.toHaveBeenCalled()
  await user.clear(input)
  await user.click(button('New chat'))
  await user.click(button('Older thread'))
  expect(await screen.findByText('Saved blue')).toBeVisible()
  expect(await screen.findByRole('button', { name: 'Select model, current model Home model' })).toBeEnabled()
  expect(bridge.desktopChats.load).toHaveBeenCalledTimes(2)
  expect(bridge.askChatGPT).not.toHaveBeenCalled()
  expect(bridge.askRedstein).not.toHaveBeenCalled()
})

test('stopping the first Standard generation keeps both local categories available and cloud hidden', async () => {
  const { user, bridge, planRequests } = await selectLoaded(false, false)
  const input = screen.getByRole('textbox', { name: 'Message Redstein' })
  await user.type(input, 'Stay private{Enter}')
  expect(await trigger()).toBeDisabled()
  await user.type(input, 'Next draft')
  await user.click(button('Stop response'))
  await act(async () => planRequests[0].resolve({ error: 'Late context limit' }))
  expect(input).toHaveValue('Stay private\n\nNext draft')
  expect(screen.queryByRole('alert')).toBeNull()
  await user.click(await trigger())
  const menu = within(screen.getByRole('group', { name: 'Select model' }))
  expect(menu.getByRole('button', { name: 'Local' })).toBeEnabled()
  expect(menu.getByRole('button', { name: 'Uncensored' })).toBeEnabled()
  expect(menu.queryByRole('button', { name: /ChatGPT|API/ })).toBeNull()
  expect(bridge.desktopChats.save).not.toHaveBeenCalled()
})

test('Stop keeps visible local text and the next draft even if a context error arrives late', async () => {
  const { user, bridge, emitPlan, planRequests } = await selectLoaded(false, true)
  const input = screen.getByRole('textbox', { name: 'Message Redstein' })
  await user.type(input, 'Explain colors{Enter}')
  act(() => emitPlan(0, 'Partial reply'))
  await screen.findByText('Partial reply')
  await user.type(input, 'Next draft{Enter}')
  await user.click(button('Stop response'))
  await act(async () => planRequests[0].resolve({ error: 'Late context limit' }))
  expect(screen.getByText('Partial reply')).toBeVisible()
  expect(button('Stopped')).toBeVisible()
  expect(screen.queryByRole('alert')).toBeNull()
  expect(input).toHaveValue('Next draft')
  expect(bridge.askLlama).toHaveBeenCalledOnce()
  expect(bridge.desktopChats.save).not.toHaveBeenCalled()
})

test('failed locks keep the draft and retrying a save never resends the local message', async () => {
  const { user, bridge, chats } = await selectLoaded(false, true)
  const input = screen.getByRole('textbox', { name: 'Message Redstein' })
  await user.upload(screen.getByLabelText('Choose attachments'), new File(['memo'], 'once.txt'))
  await screen.findByText('once.txt')
  bridge.desktopChats.lockLocal.mockResolvedValueOnce({ error: 'Lock failed' })
  await user.type(input, 'Keep me{Enter}')
  expect(await screen.findByText('Lock failed')).toBeVisible()
  expect(input).toHaveValue('Keep me')
  expect(button('Remove once.txt')).toBeEnabled()
  expect(bridge.askLlama).not.toHaveBeenCalled()
  bridge.desktopChats.save.mockResolvedValueOnce({ error: 'Could not save.' })
  bridge.askLlama.mockResolvedValue({ reply: 'Local reply' })
  await user.click(button('Send message'))
  await user.click(await screen.findByRole('button', { name: 'Retry saving reply' }))
  await waitFor(() => expect(chats.size).toBe(1))
  expect(bridge.desktopChats.lockLocal).toHaveBeenCalledTimes(2)
  expect(bridge.askLlama).toHaveBeenCalledOnce()
  expect(bridge.askLlama.mock.calls[0][1].localFiles?.[0].name).toBe('once.txt')
  expect(bridge.desktopChats.save.mock.calls[0].slice(2, 6)).toEqual(['Keep me', 'Local reply', id, undefined])
  expect(bridge.desktopChats.save.mock.calls[1]).toEqual(bridge.desktopChats.save.mock.calls[0])
  expect(within(screen.getByRole('log')).getByText('once.txt')).toBeVisible()
  expect(screen.queryByRole('button', { name: 'Remove once.txt' })).toBeNull()
  await user.type(input, 'Next{Enter}')
  await waitFor(() => expect(bridge.askLlama).toHaveBeenCalledTimes(2))
  expect(bridge.askLlama.mock.calls[1][1].localFiles).toBeUndefined()
})

test('a failed Uncensored Ask draft can use Standard and reopens with its local lock intact', async () => {
  const { user, bridge, chats, entry, remount } = await selectLoaded(false, true)
  const input = screen.getByRole('textbox', { name: 'Message Redstein' })
  bridge.askLlama.mockResolvedValueOnce({ error: 'The model was unloaded.' }).mockResolvedValue({ reply: 'Private reply' })
  await user.type(input, 'Keep private{Enter}')
  await screen.findByText('The model was unloaded.')
  expect(input).toHaveValue('Keep private')
  entry.category = 'standard'
  entry.id = 'ec56e004-48bc-4b18-8830-b150541b40b9'
  vi.stubGlobal('localModelLibrary', {
    runtimeStatus: async () => ({ phase: 'ready', id: entry.id }), list: async () => ({ models: [entry] }),
  })
  await user.click(await trigger())
  const menu = within(screen.getByRole('group', { name: 'Select model' }))
  await user.click(menu.getByRole('button', { name: 'Local' }))
  await user.click(await menu.findByRole('button', { name: homeLabel(false) }))
  await waitFor(() => expect(button('Send message')).toBeEnabled())
  await user.click(button('Send message'))
  await screen.findByText('Private reply')
  const { chatId } = bridge.askLlama.mock.calls[1][1]
  expect(chats.get(chatId)).toMatchObject({ connection: 'llama-cpp', localOnly: true })
  remount()
  await user.click(await screen.findByRole('button', { name: 'Keep private' }))
  expect(await screen.findByText('Private reply')).toBeVisible()
  expect(await trigger()).toBeEnabled()
  expect(bridge.askRedstein).not.toHaveBeenCalled()
})

test('Coding verifies the project, keeps the local lock after failure and sends reviewed files once', async () => {
  const { user, bridge, repository, codingChats, remount } = await selectLoaded(true, true)
  const input = () => screen.getByRole('textbox', { name: 'Coding message' })
  await user.type(input(), 'Local task')
  expect(button('Send message')).toBeDisabled()
  await user.click(button('Desktop'))
  repository.sources.mockResolvedValue({ paths: ['C:\\Demo'] })
  repository.list.mockResolvedValue({ entries: [{ name: 'app.ts', kind: 'file' }] })
  repository.preview.mockResolvedValue({ text: 'sample source' })
  bridge.askLlama.mockResolvedValueOnce({ error: 'File changed. Review again.' }).mockResolvedValue({ reply: 'Local result' })
  await user.click(button('Explore'))
  await screen.findByText('C:\\Demo')
  expect(repository.access).not.toHaveBeenCalled()
  expect(screen.queryByText('Allow once')).toBeNull()
  await user.click(button('Cancel'))
  await user.click(button('Files'))
  await user.click(await screen.findByLabelText('Select app.ts'))
  await user.click(button('Attach selected files'))
  await user.click(button('Close files'))
  await user.click(button('Send message'))
  await screen.findByText('sample source')
  expect(screen.getByRole('dialog')).toHaveTextContent('Local · Home model Uncensored')
  expect(bridge.askLlama).not.toHaveBeenCalled()
  await user.click(button('Send with files'))
  await screen.findByText('File changed. Review again.')
  expect(input()).toHaveValue('Local task')
  const { chatId } = bridge.askLlama.mock.calls[0][1]
  const scope = { workspace: 'coding', projectId: 'app', connection: 'llama-cpp-uncensored' }
  expect(bridge.desktopChats.lockLocal).toHaveBeenCalledWith(chatId, undefined, scope)
  await user.click(button('Send message'))
  await screen.findByText('sample source')
  await user.click(button('Send with files'))
  await screen.findByText('Local result')
  const first = bridge.askLlama.mock.calls[1]
  expect(first[1]).toEqual({ ...scope, chatId, model: id, prompt: 'Local task',
    contextFiles: [{ source: 'C:\\Demo', path: 'app.ts', reviewedText: 'sample source' }] })
  expect(codingChats.get(chatId)).toMatchObject({ provider: 'llama.cpp', localOnly: true })
  remount()
  await user.click(button('Coding'))
  await user.click(await screen.findByRole('button', { name: 'Local task' }))
  expect(await screen.findByRole('button', { name: 'Select model, current model ' + homeLabel(true) })).toBeEnabled()
  await user.type(input(), 'Continue{Enter}')
  expect(bridge.askLlama.mock.calls[2][1]).toEqual({ ...scope, chatId, model: id, prompt: 'Continue', previousTurnId: first[0] })
  expect(bridge.desktopChats.lockLocal).toHaveBeenCalledOnce()
})
