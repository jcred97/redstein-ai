import { act, screen, waitFor } from '@testing-library/react'
import { expect, test, vi } from 'vitest'
import { setupDesktop } from './desktop'

const button = (name: string) => screen.getByRole('button', { name })
const question = 'What can you say about this repo?'
const source = 'C:\\Demo'
const readme = { source, path: 'README.md', reviewedText: 'Project overview' }
const result = { folders: 3, skipped: 4, limited: true, files: [readme], jsonLimit: 47884 }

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
  await user.click(button('Explore locally'))
  await screen.findByText('Project overview')
  expect(button('Send with files')).toBeDisabled()
  await user.click(button('Remove app.ts'))
  expect(button('Send with files')).toBeEnabled()
  await user.click(button('Cancel'))
  expect(screen.getByLabelText('Attached files')).toHaveTextContent('app.ts')
  expect(send).not.toHaveBeenCalled()
})
