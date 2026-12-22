import { act, screen, waitFor } from '@testing-library/react'
import { expect, test, vi } from 'vitest'
import { setupDesktop } from './desktop'

const button = (name: string) => screen.getByRole('button', { name })
const question = 'What can you say about this repo?'
const source = 'C:\\Demo'
const readme = { source, path: 'README.md', reviewedText: 'Project overview' }
const result = { folders: 3, skipped: 4, limited: true, files: [readme], jsonLimit: 47884 }
const authorized = { ...readme, reviewedText: '', accessId: 'turn-access' }

async function setup() {
  const send = vi.fn<Window['sendCodexMessage']>().mockResolvedValue({ status: 'success', text: 'API reply' })
  vi.stubGlobal('sendCodexMessage', send)
  vi.stubGlobal('openAISettings', { status: async () => ({ suffix: '1234' }) })
  vi.stubGlobal('codexModelPreference', { read: async () => ({ error: 'Signed out' }) })
  const { user, codingProjects, repository } = setupDesktop()
  codingProjects.set('app', 'Desktop')
  repository.sources.mockResolvedValue({ paths: [source, 'D:\\Other'] })
  await user.click(button('Coding'))
  await user.click(button('Desktop'))
  await user.click(button('Select model'))
  await user.click(button('API'))
  await user.click(await screen.findByRole('button', { name: 'GPT-6.2 Sol' }))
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
  await user.type(input, 'Continue{Enter}')
  await waitFor(() => expect(send).toHaveBeenCalledTimes(2))
  expect(send.mock.calls[1][1]).not.toHaveProperty('contextFiles')
})

test.each(['once', 'trust'] as const)('%s requires explicit cloud consent for the exact scope', async mode => {
  const { user, input, repository, send } = await setup()
  repository.explore.mockResolvedValue({ ...result, files: [authorized] })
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
  await screen.findByText('API reply')
  expect(repository.explore).toHaveBeenCalledWith('app', expect.any(String), [source, 'D:\\Other'], question, [], {
    mode, chatId: send.mock.calls[0][1].chatId, destination: { connection: 'openai-api' },
    identity: 'test-id', cloudConsent: true,
  })
  expect(send.mock.calls[0][1].contextFiles).toEqual([authorized])
})

test('saved trust reuses only the approved folders on explicit request', async () => {
  const { user, input, repository, send } = await setup()
  const other = 'D:\\Other'
  repository.access.mockResolvedValue({ identity: 'test-id', label: 'Test account', trusted: [other] })
  repository.explore.mockResolvedValue({ ...result, files: [{ ...authorized, source: other }] })
  await user.type(input, question + '{Enter}')
  expect(await screen.findByLabelText('Review files')).toBeChecked()
  await user.click(screen.getByLabelText('Use saved trust'))
  expect(screen.getByLabelText(source)).not.toBeChecked()
  expect(screen.getByLabelText(other)).toBeDisabled()
  expect(send).not.toHaveBeenCalled()
  await user.click(button('Explore and send'))
  await screen.findByText('API reply')
  expect(repository.explore).toHaveBeenCalledWith('app', expect.any(String), [other], question, [],
    expect.objectContaining({ mode: 'trusted', cloudConsent: false }))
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
  repository.explore.mockResolvedValueOnce(result).mockResolvedValue({ ...result, files: [authorized] })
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
  expect(bridge.askOllama.mock.calls[0][1]).toMatchObject({ contextFiles: [authorized] })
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
