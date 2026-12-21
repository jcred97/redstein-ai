import { act, screen, within } from '@testing-library/react'
import { expect, test, vi } from 'vitest'
import { setupDesktop } from './desktop'

const button = (name: string) => screen.getByRole('button', { name })
const entry = (name: string) => screen.findByRole('button', { name })
const first = 'C:\\Work\\app'
const second = 'D:\\Work\\notes'

async function setup() {
  const desktop = setupDesktop()
  desktop.codingProjects.set('app', 'Redstein')
  desktop.codingProjects.set('other', 'Other')
  vi.stubGlobal('sendCodexMessage', vi.fn())
  await desktop.user.click(button('Coding'))
  await desktop.user.click(button('Redstein'))
  return desktop
}

test('Files browses on demand, keeps a draft and remembers each source without sending', async () => {
  const { repository, user, requests, planRequests } = await setup()
  repository.sources.mockResolvedValue({ paths: [first, second] })
  const code = '<button>Do not render this</button>'
  repository.preview.mockResolvedValue({ text: code })
  repository.list.mockImplementation(async (_, source, path) => {
    if (source === second) return { entries: [{ name: 'notes.md', kind: 'file' }] }
    if (path === 'src') return { entries: [{ name: 'main.tsx', kind: 'file' }] }
    return { entries: [{ name: 'src', kind: 'directory' }] }
  })
  const draft = screen.getByLabelText('Coding message')
  await user.type(draft, 'Keep this draft')
  expect(button('Files')).toHaveAttribute('aria-expanded', 'false')
  expect(repository.sources).not.toHaveBeenCalled()
  expect(repository.list).not.toHaveBeenCalled()
  await user.click(button('Files'))
  const src = await entry('src')
  expect(repository.list).toHaveBeenCalledExactlyOnceWith('app', first, '')
  await user.click(src)
  expect(repository.list).toHaveBeenLastCalledWith('app', first, 'src')
  await user.click(await screen.findByRole('checkbox', { name: 'Select src/main.tsx' }))
  expect(repository.preview).not.toHaveBeenCalled()
  await user.click(await entry('main.tsx'))
  expect(repository.preview).toHaveBeenCalledExactlyOnceWith('app', first, 'src/main.tsx')
  expect(await screen.findByText(code)).toBeVisible()
  expect(screen.queryByRole('button', { name: 'Do not render this' })).toBeNull()
  expect(screen.getByText('src/main.tsx')).toBeVisible()
  const picker = screen.getByRole('combobox', { name: 'Source folder' }) as HTMLSelectElement
  await user.selectOptions(picker, picker.options[1])
  expect(await entry('notes.md')).toBeVisible()
  expect(screen.queryByText(code)).toBeNull()
  expect(screen.queryByText('src/main.tsx')).toBeNull()
  await user.selectOptions(picker, picker.options[0])
  expect(await entry('main.tsx')).toHaveAttribute('aria-current', 'true')
  await user.keyboard('{Escape}')
  expect(button('Files')).toHaveFocus()
  await user.click(button('Files'))
  expect(await entry('main.tsx')).toBeVisible()
  expect(repository.preview).toHaveBeenCalledTimes(1)
  expect(screen.getByRole('checkbox', { name: 'Select src/main.tsx' })).toBeChecked()
  await user.click(button('Collapse all folders'))
  expect(button('src')).toHaveAttribute('aria-expanded', 'false')
  expect(screen.getByText('1 file selected')).toBeVisible()
  await user.click(button('Close files'))
  expect(draft).toHaveValue('Keep this draft')
  expect(window.sendCodexMessage).not.toHaveBeenCalled()
  expect([...requests, ...planRequests]).toHaveLength(0)
})

test('a late preview cannot replace the same relative path in another source', async () => {
  const { repository, user } = await setup()
  repository.sources.mockResolvedValue({ paths: [first, second] })
  repository.list.mockResolvedValue({ entries: [{ name: 'README.md', kind: 'file' }] })
  let finish!: (value: { text: string }) => void
  repository.preview.mockReturnValueOnce(new Promise(resolve => { finish = resolve }))
    .mockResolvedValueOnce({ text: 'Second source' })

  await user.click(button('Files'))
  await user.click(await entry('README.md'))
  const picker = screen.getByRole('combobox', { name: 'Source folder' }) as HTMLSelectElement
  await user.selectOptions(picker, picker.options[1])
  await user.click(await entry('README.md'))
  expect(repository.preview).toHaveBeenLastCalledWith('app', second, 'README.md')
  expect(await screen.findByText('Second source')).toBeVisible()
  await act(async () => { finish({ text: 'First source' }) })
  expect(screen.queryByText('First source')).toBeNull()
  expect(screen.getByText('Second source')).toBeVisible()
  await user.click(button('Close preview'))
  expect(screen.queryByText('Second source')).toBeNull()
  expect(button('README.md')).toBeVisible()
})

test('a preview error leaves the file tree usable', async () => {
  const { repository, user } = await setup()
  repository.sources.mockResolvedValue({ paths: [first] })
  repository.list.mockResolvedValue({ entries: [
    { name: 'image.png', kind: 'file' }, { name: 'notes.md', kind: 'file' },
  ] })
  repository.preview.mockResolvedValueOnce({ error: 'Cannot preview binary files.' })
    .mockResolvedValueOnce({ text: 'Local notes' })
  await user.click(button('Files'))
  await user.click(await entry('image.png'))
  expect(await screen.findByText('Cannot preview binary files.')).toBeVisible()
  await user.click(button('notes.md'))
  expect(await screen.findByText('Local notes')).toBeVisible()
  expect(screen.queryByText('Cannot preview binary files.')).toBeNull()
})

test('file selection uses relative paths, stays local and is isolated by source folder', async () => {
  const { repository, user, requests, planRequests } = await setup()
  repository.sources.mockResolvedValue({ paths: [first, second] })
  repository.list.mockImplementation(async (_, source, path) => ({
    entries: source === first && !path
      ? [{ name: 'src', kind: 'directory' }, { name: 'index.ts', kind: 'file' }]
      : [{ name: 'index.ts', kind: 'file' }],
  }))
  const checkbox = (path: string) => screen.getByRole('checkbox', { name: `Select ${path}` })
  await user.click(button('Files'))
  await user.click(await entry('src'))
  await screen.findByRole('checkbox', { name: 'Select src/index.ts' })
  expect(screen.getAllByRole('checkbox')).toHaveLength(2)
  await user.click(checkbox('index.ts'))
  expect(checkbox('src/index.ts')).not.toBeChecked()
  await user.click(checkbox('src/index.ts'))
  expect(screen.getByText('2 files selected')).toBeVisible()
  await user.click(checkbox('index.ts'))
  expect(checkbox('index.ts')).not.toBeChecked()
  expect(screen.getByText('1 file selected')).toBeVisible()
  expect(repository.list).toHaveBeenCalledTimes(2)

  const picker = screen.getByRole('combobox', { name: 'Source folder' }) as HTMLSelectElement
  await user.selectOptions(picker, picker.options[1])
  await entry('index.ts')
  expect(checkbox('index.ts')).not.toBeChecked()
  expect(screen.queryByText('1 file selected')).toBeNull()
  await user.click(checkbox('index.ts'))
  await user.selectOptions(picker, picker.options[0])
  expect(await screen.findByRole('checkbox', { name: 'Select src/index.ts' })).toBeChecked()
  expect(checkbox('index.ts')).not.toBeChecked()
  await user.click(button('Clear selection'))
  expect(checkbox('src/index.ts')).not.toBeChecked()
  await user.selectOptions(picker, picker.options[1])
  expect(await screen.findByRole('checkbox', { name: 'Select index.ts' })).toBeChecked()
  expect(repository.preview).not.toHaveBeenCalled()
  expect(window.sendCodexMessage).not.toHaveBeenCalled()
  expect([...requests, ...planRequests]).toHaveLength(0)
})

test('attaching checked paths keeps the draft local and clears only the active source selection', async () => {
  vi.stubGlobal('codexModelPreference', { read: async () => ({ accountKey: 'a', model: 'other' }) })
  vi.stubGlobal('listCodexModels', async () => ({
    status: 'success', models: [{ id: 'model', model: 'other', displayName: 'Other model' }],
  }))
  const { repository, user, requests, planRequests } = await setup()
  repository.sources.mockResolvedValue({ paths: [first, second] })
  repository.list.mockImplementation(async (_, source, path) => ({
    entries: source === second ? [{ name: 'private.md', kind: 'file' }]
      : path ? [{ name: 'index.ts', kind: 'file' }]
      : [{ name: 'src', kind: 'directory' }, { name: 'README.md', kind: 'file' }],
  }))
  const draft = screen.getByLabelText('Coding message')
  await user.type(draft, 'Keep this')
  expect(button('Send message')).toBeEnabled()
  await user.click(button('Attach files'))
  const picker = await screen.findByRole('combobox', { name: 'Source folder' }) as HTMLSelectElement
  await user.selectOptions(picker, picker.options[1])
  await user.click(await screen.findByRole('checkbox', { name: 'Select private.md' }))
  await user.selectOptions(picker, picker.options[0])
  await user.click(await entry('src'))
  await user.click(await screen.findByRole('checkbox', { name: 'Select src/index.ts' }))
  await user.click(screen.getByRole('checkbox', { name: 'Select README.md' }))
  expect(screen.queryByLabelText('Attached files')).toBeNull()
  await user.click(button('Attach selected files'))
  const files = screen.getByRole('group', { name: 'Attached files' })
  expect(files).toHaveTextContent('src/index.ts')
  expect(files).toHaveTextContent('README.md')
  expect(files).not.toHaveTextContent('private.md')
  expect(screen.getByRole('checkbox', { name: 'Select src/index.ts' })).not.toBeChecked()
  await user.click(screen.getByRole('checkbox', { name: 'Select src/index.ts' }))
  await user.click(button('Attach selected files'))
  expect(within(files).getAllByText('src/index.ts')).toHaveLength(1)
  await user.selectOptions(picker, picker.options[1])
  expect(await screen.findByRole('checkbox', { name: 'Select private.md' })).toBeChecked()
  await user.click(button('Close files'))
  expect(files).toBeVisible()
  expect(button('Send message')).toBeDisabled()
  await user.click(draft)
  await user.keyboard('{Enter}')
  await user.click(button('Clear attachments'))
  expect(screen.queryByLabelText('Attached files')).toBeNull()
  expect(button('Send message')).toBeEnabled()
  expect(draft).toHaveValue('Keep this')
  expect(repository.preview).not.toHaveBeenCalled()
  expect(window.sendCodexMessage).not.toHaveBeenCalled()
  expect(window.desktopChats.save).not.toHaveBeenCalled()
  expect([...requests, ...planRequests]).toHaveLength(0)
})

test('attached files stay with their Coding draft when opening a chat in the same project', async () => {
  vi.stubGlobal('codexModelPreference', { read: async () => ({ accountKey: 'a', model: null }) })
  const { user, codingProjects, codingChats, repository } = setupDesktop()
  codingProjects.set('app', 'Redstein')
  codingChats.set('task', {
    id: 'task', title: 'Other chat', projectId: 'app', accountKey: 'a',
    provider: 'openai', connection: 'chatgpt', mode: 'codex',
    exchanges: [{ id: 'turn', model: 'a', question: 'Question', reply: 'Answer', connection: 'chatgpt' }],
  })
  repository.sources.mockResolvedValue({ paths: [first] })
  repository.list.mockResolvedValue({ entries: [{ name: 'app.ts', kind: 'file' }] })
  await user.click(button('Coding'))
  await user.click(await entry('Redstein'))
  await user.click(button('Files'))
  await user.click(await screen.findByRole('checkbox', { name: 'Select app.ts' }))
  await user.click(button('Attach selected files'))
  await user.click(button('Other chat'))
  expect(await screen.findByText('Answer')).toBeVisible()
  expect(screen.queryByLabelText('Attached files')).toBeNull()
  await user.click(button('Search projects'))
  await user.selectOptions(screen.getByRole('combobox', { name: 'Search in' }), 'drafts')
  await user.click(button('Draft · 1 attached file'))
  expect(screen.getByLabelText('Attached files')).toHaveTextContent('app.ts')
  expect(screen.getByLabelText('Coding message')).toHaveValue('')
})

test('empty Files keeps settings in the project menu and closes when changing projects', async () => {
  const { repository, user } = await setup()
  expect(screen.queryByRole('button', { name: 'Repository' })).toBeNull()
  await user.click(button('Files'))
  expect(await screen.findByText('No source folders yet.')).toBeVisible()
  expect(screen.queryByRole('button', { name: 'Local project settings' })).toBeNull()
  await user.click(button('Project options for Redstein'))
  await user.click(await entry('Local project settings'))
  expect(screen.getByRole('dialog', { name: 'Edit project' })).toBeVisible()
  await user.click(button('Cancel'))
  await user.click(button('Other'))
  expect(button('Files')).toHaveAttribute('aria-expanded', 'false')
  expect(repository.sources).toHaveBeenCalledExactlyOnceWith('app')
  expect(repository.list).not.toHaveBeenCalled()
})

test('a failed directory listing can be retried without reopening the panel', async () => {
  const { repository, user } = await setup()
  repository.sources.mockResolvedValue({ paths: [first] })
  repository.list.mockResolvedValueOnce({ error: 'Folder unavailable' })
    .mockResolvedValueOnce({ entries: [{ name: 'README.md', kind: 'file' }] })
  await user.click(button('Files'))
  expect(await screen.findByText('Folder unavailable')).toBeVisible()
  await user.click(button('Retry'))
  expect(await entry('README.md')).toBeVisible()
})
