import { act, screen, waitFor } from '@testing-library/react'
import { expect, test, vi } from 'vitest'
import { setupDesktop } from './desktop'

const button = (name: string) => screen.getByRole('button', { name })
const question = 'What can you say about this repo?'
const source = 'C:\\Demo'
const readme = { source, path: 'README.md', reviewedText: 'Project overview' }
const result = { folders: 3, skipped: 4, limited: true, files: [readme], jsonLimit: 47884 }
const authorized = { accessId: 'turn-access' }

async function setup(connection: 'openai-api' | 'chatgpt' = 'openai-api') {
  const plan = connection === 'chatgpt'
  const send = vi.fn<Window['sendCodexMessage']>().mockResolvedValue({ status: 'success', text: plan ? 'Plan reply' : 'API reply' })
  vi.stubGlobal('sendCodexMessage', send)
  vi.stubGlobal('openAISettings', { status: async () => ({ suffix: '1234' }) })
  vi.stubGlobal('codexModelPreference', { read: async () => plan
    ? { accountKey: 'owner', model: 'gpt-6.3-astra', models: [{ id: 'one', model: 'gpt-6.3-astra' }] }
    : { error: 'Signed out' } })
  const { user, codingProjects, repository } = setupDesktop()
  codingProjects.set('app', 'Desktop')
  repository.sources.mockResolvedValue({ paths: [source, 'D:\\Other'] })
  await user.click(button('Coding'))
  await user.click(button('Desktop'))
  if (plan) {
    await screen.findByRole('button', { name: 'Select model, current model GPT-6.3 Astra' })
  } else {
    await user.click(button('Select model'))
    await user.click(button('API'))
    await user.click(await screen.findByRole('button', { name: 'GPT-6.2 Sol' }))
  }
  const input = screen.getByLabelText('Coding message')
  return { user, input, repository, send }
}

test('repository questions prompt for scoped permission and send only retained files once', async () => {
  const { user, input, repository, send } = await setup()
  repository.explore.mockResolvedValue({ ...result, files: [readme, { ...readme, path: 'index.ts', reviewedText: 'Other' }] })
  await user.type(input, question + '{Enter}')
  expect(await screen.findByLabelText(source)).toBeChecked()
  expect(screen.getByLabelText('D:\\Other')).not.toBeChecked()
  expect(repository.explore).not.toHaveBeenCalled()
  await user.click(button('Explore locally'))
  expect(repository.explore).toHaveBeenCalledWith('app', expect.any(String), [source], question, [])
  expect(await screen.findByText('Project overview')).toBeVisible()
  expect(screen.getByRole('dialog')).toHaveTextContent('OpenAI API · gpt-6.2-sol')
  expect(screen.getByRole('dialog')).toHaveTextContent('4 skipped · Limit reached')
  await user.click(button('Remove index.ts'))
  expect(send).not.toHaveBeenCalled()
  await user.click(button('Send with files'))
  await screen.findByText('API reply')
  expect(send.mock.calls[0][1]).toMatchObject({ prompt: question, contextFiles: [readme] })
  expect(send.mock.calls[0][1]).not.toHaveProperty('accessId')
  await user.type(input, 'Continue{Enter}')
  await waitFor(() => expect(send).toHaveBeenCalledTimes(2))
  expect(send.mock.calls[1][1]).not.toHaveProperty('contextFiles')
})

test.each([
  ['chatgpt', 'once'], ['chatgpt', 'trust'], ['openai-api', 'once'], ['openai-api', 'trust'],
] as const)('%s %s requires explicit cloud consent for the exact scope', async (connection, mode) => {
  const { user, input, repository, send } = await setup(connection)
  const destination = connection === 'chatgpt' ? { connection, accountKey: 'owner' } : { connection }
  repository.explore.mockResolvedValue(authorized)
  await user.type(input, question + '{Enter}')
  expect(await screen.findByLabelText('Review files')).toBeChecked()
  await user.click(screen.getByLabelText(mode === 'trust' ? 'Trust this project' : 'Allow once'))
  const submit = button(mode === 'trust' ? 'Trust and send' : 'Explore and send')
  expect(submit).toBeDisabled()
  const consent = screen.getByLabelText(/Allow sharing paths.*Test account/)
  await user.click(consent)
  await user.click(screen.getByLabelText('D:\\Other'))
  expect(consent).not.toBeChecked()
  expect(submit).toBeDisabled()
  await user.click(consent)
  expect(repository.explore).not.toHaveBeenCalled()
  await user.click(submit)
  await screen.findByText(connection === 'chatgpt' ? 'Plan reply' : 'API reply')
  expect(repository.access).toHaveBeenCalledWith('app', destination)
  expect(repository.explore).toHaveBeenCalledWith('app', expect.any(String), [source, 'D:\\Other'], question, [], {
    mode, chatId: send.mock.calls[0][1].chatId, destination,
    identity: 'test-id', cloudConsent: true,
  })
  expect(send.mock.calls[0][1]).toMatchObject({ prompt: question, ...authorized })
  expect(send.mock.calls[0][1]).not.toHaveProperty('contextFiles')
  if (connection === 'chatgpt') {
    expect(send.mock.calls[0][1]).toMatchObject({ accountKey: 'owner', model: 'gpt-6.3-astra', workspace: 'coding' })
    expect(send.mock.calls[0][1]).not.toHaveProperty('connection')
  }
  await user.type(input, 'Continue{Enter}')
  await waitFor(() => expect(send).toHaveBeenCalledTimes(2))
  expect(send.mock.calls[1][1]).not.toHaveProperty('accessId')
})

test('unavailable tools leave review available and wait for explicit approval', async () => {
  const { user, input, repository, send } = await setup()
  const error = 'Repository tools are unavailable for this connection. Choose Review files to continue.'
  repository.explore.mockResolvedValueOnce({ error }).mockResolvedValue(result)
  await user.type(input, question + '{Enter}')
  await user.click(await screen.findByLabelText('Allow once'))
  await user.click(screen.getByLabelText(/Allow sharing paths.*Test account/))
  await user.click(button('Explore and send'))
  expect(await screen.findByText(error)).toBeVisible()
  expect(repository.explore).toHaveBeenCalledTimes(1)
  expect(send).not.toHaveBeenCalled()
  await user.click(screen.getByLabelText('Review files'))
  expect(screen.queryByText(error)).toBeNull()
  await user.click(button('Explore locally'))
  expect(await screen.findByText('Project overview')).toBeVisible()
  expect(send).not.toHaveBeenCalled()
  await user.click(button('Send with files'))
  await screen.findByText('API reply')
  expect(send.mock.calls[0][1]).toMatchObject({ prompt: question, contextFiles: [readme] })
  expect(send.mock.calls[0][1]).not.toHaveProperty('accessId')
})

test.each(['chatgpt', 'openai-api'] as const)('%s saved trust reuses only the approved folders on explicit request', async connection => {
  const { user, input, repository, send } = await setup(connection)
  const other = 'D:\\Other'
  repository.access.mockResolvedValue({ identity: 'test-id', label: 'Test account', trusted: [other] })
  repository.explore.mockResolvedValue(authorized)
  await user.type(input, question + '{Enter}')
  expect(await screen.findByLabelText('Review files')).toBeChecked()
  await user.click(screen.getByLabelText('Use saved trust'))
  expect(screen.queryByLabelText(/Allow sharing paths/)).toBeNull()
  expect(screen.getByLabelText(source)).not.toBeChecked()
  expect(screen.getByLabelText(other)).toBeDisabled()
  expect(send).not.toHaveBeenCalled()
  await user.click(button('Explore and send'))
  await screen.findByText(connection === 'chatgpt' ? 'Plan reply' : 'API reply')
  expect(repository.explore).toHaveBeenCalledWith('app', expect.any(String), [other], question, [],
    expect.objectContaining({ mode: 'trusted', cloudConsent: false }))
})

test('blocked plan exploration restores the question and waits for a reviewed send', async () => {
  const { user, input, repository, send } = await setup('chatgpt')
  repository.explore.mockResolvedValueOnce(authorized).mockResolvedValue(result)
  send.mockResolvedValueOnce({ status: 'blocked' })
  await user.type(input, question + '{Enter}')
  await user.click(await screen.findByLabelText('Allow once'))
  await user.click(screen.getByLabelText(/Allow sharing paths.*Test account/))
  await user.click(button('Explore and send'))
  await screen.findByText(/Open Explore and choose Review files/)
  expect(input).toHaveValue(question)
  await user.click(button('Explore'))
  expect(await screen.findByLabelText('Review files')).toBeChecked()
  await user.click(button('Explore locally'))
  await screen.findByText('Project overview')
  expect(send).toHaveBeenCalledTimes(1)
  await user.click(button('Send with files'))
  await screen.findByText('Plan reply')
  expect(send.mock.calls[1][1]).toMatchObject({ accountKey: 'owner', prompt: question, contextFiles: [readme] })
  expect(send.mock.calls[1][1]).not.toHaveProperty('accessId')
})

test('local exploration stays on the chosen connection and fails closed without a turn grant', async () => {
  const codex = vi.fn()
  vi.stubGlobal('sendCodexMessage', codex)
  vi.stubGlobal('codexModelPreference', { read: async () => ({ error: 'Signed out' }) })
  vi.stubGlobal('listOllamaModels', async () => ({ models: [
    { name: 'llama3.1:latest', category: 'standard', size: 4_900_000_000 },
  ] }))
  const { user, codingProjects, repository, bridge } = setupDesktop()
  codingProjects.set('app', 'Desktop')
  repository.sources.mockResolvedValue({ paths: [source] })
  repository.access.mockResolvedValue({ identity: 'local', label: 'On device', trusted: [] })
  repository.explore.mockResolvedValueOnce(result).mockResolvedValue(authorized)
  bridge.askOllama.mockResolvedValue({ reply: 'Local reply' })
  await user.click(button('Coding'))
  await user.click(button('Desktop'))
  await user.click(button('Select model'))
  await user.click(button('Local'))
  await user.click(await screen.findByRole('button', { name: 'Llama 3.1' }))
  await user.type(screen.getByLabelText('Coding message'), question + '{Enter}')
  await user.click(await screen.findByLabelText('Allow once'))
  expect(screen.queryByLabelText(/Allow sharing paths/)).toBeNull()
  await user.click(button('Explore and send'))
  await screen.findByText('Could not verify file permissions. Try again.')
  expect(bridge.askOllama).not.toHaveBeenCalled()
  await user.click(button('Explore and send'))
  await screen.findByText('Local reply')
  expect(repository.explore).toHaveBeenCalledWith('app', expect.any(String), [source], question, [],
    expect.objectContaining({ destination: { connection: 'ollama' }, cloudConsent: false }))
  expect(bridge.askOllama.mock.calls[0][1]).toMatchObject({ prompt: question, ...authorized })
  expect(bridge.askOllama.mock.calls[0][1]).not.toHaveProperty('contextFiles')
  expect(codex).not.toHaveBeenCalled()
})

test('project settings show and revoke the saved scope immediately', async () => {
  const { user, repository } = await setup()
  repository.trust.mockResolvedValue({ trust: { sources: [source], connection: 'openai-api', label: 'OpenAI API · Test account' } })
  await user.click(button('Project options for Desktop'))
  await user.click(button('Local project settings'))
  await screen.findByText(source)
  expect(screen.getByRole('dialog')).toHaveTextContent('OpenAI API · Test account')
  await user.click(button('Revoke trust'))
  expect(repository.revokeTrust).toHaveBeenCalledWith('app')
  await screen.findByText(/No saved trust/)
  expect(repository.save).not.toHaveBeenCalled()
})

test('sending the question alone bypasses discovery and file access', async () => {
  const { user, input, repository, send } = await setup()
  await user.type(input, question + '{Enter}')
  await user.click(button('Send without exploration'))
  await screen.findByText('API reply')
  expect(repository.explore).not.toHaveBeenCalled()
  expect(repository.preview).not.toHaveBeenCalled()
  expect(send.mock.calls[0][1]).not.toHaveProperty('contextFiles')
})

test('empty discovery allows retry with a different folder and no automatic send', async () => {
  const { user, input, repository, send } = await setup()
  await user.type(input, question + '{Enter}')
  await screen.findByLabelText(source)
  await user.click(button('Explore locally'))
  expect(await screen.findByRole('alert')).toHaveTextContent('No additional files found')
  await user.click(screen.getByLabelText(source))
  expect(button('Explore locally')).toBeDisabled()
  await user.click(screen.getByLabelText('D:\\Other'))
  repository.explore.mockResolvedValue({ ...result, files: [{ ...readme, source: 'D:\\Other' }] })
  await user.click(button('Explore locally'))
  await screen.findByText('Project overview')
  expect(repository.explore).toHaveBeenLastCalledWith('app', expect.any(String), ['D:\\Other'], question, [])
  expect(send).not.toHaveBeenCalled()
})

test('declining and cancelling preserve the question and ignore late results', async () => {
  const { user, input, repository, send } = await setup()
  await user.type(input, question + '{Enter}')
  await user.click(button('Cancel'))
  expect(repository.explore).not.toHaveBeenCalled()
  let finish!: (value: typeof result) => void
  repository.explore.mockImplementation(() => new Promise(resolve => { finish = resolve }))
  await user.click(button('Explore'))
  await screen.findByLabelText(source)
  await user.click(button('Explore locally'))
  const id = repository.explore.mock.calls[0][1]
  const progress = repository.onExploreProgress.mock.calls.at(-1)![0]
  act(() => progress({ requestId: id, folders: 7, skipped: 3, selected: 1 }))
  expect(screen.getByRole('dialog')).toHaveTextContent('7 folders')
  await user.click(button('Cancel'))
  expect(repository.cancelExplore).toHaveBeenCalledWith('app', id)
  await act(async () => finish(result))
  expect(screen.queryByRole('dialog')).toBeNull()
  expect(send).not.toHaveBeenCalled()
  expect(input).toHaveValue(question)
})

test('explicit exploration preserves manual attachments and permits a smaller combined review', async () => {
  const { user, input, repository, send } = await setup()
  repository.list.mockResolvedValue({ entries: [{ name: 'app.ts', kind: 'file' }] })
  repository.preview.mockResolvedValue({ text: 'a'.repeat(47870) })
  repository.explore.mockResolvedValue(result)
  await user.click(button('Attach files'))
  await user.click(await screen.findByLabelText('Select app.ts'))
  await user.click(button('Attach selected files'))
  await user.click(button('Close files'))
  await user.type(input, 'Explain the architecture')
  await user.click(button('Explore'))
  await screen.findByLabelText(source)
  expect(screen.queryByLabelText('Trust this project')).toBeNull()
  expect(repository.access).not.toHaveBeenCalled()
  await user.click(button('Explore locally'))
  await screen.findByText('Project overview')
  expect(button('Send with files')).toBeDisabled()
  await user.click(button('Remove app.ts'))
  expect(button('Send with files')).toBeEnabled()
  await user.click(button('Cancel'))
  expect(screen.getByLabelText('Attached files')).toHaveTextContent('app.ts')
  expect(send).not.toHaveBeenCalled()
})
