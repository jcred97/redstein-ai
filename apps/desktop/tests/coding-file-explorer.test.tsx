import { screen } from '@testing-library/react'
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
  await user.click(await entry('main.tsx'))
  expect(screen.getByText('src/main.tsx')).toBeVisible()
  const picker = screen.getByRole('combobox', { name: 'Source folder' }) as HTMLSelectElement
  await user.selectOptions(picker, picker.options[1])
  expect(await entry('notes.md')).toBeVisible()
  expect(screen.queryByText('src/main.tsx')).toBeNull()
  await user.selectOptions(picker, picker.options[0])
  expect(await entry('main.tsx')).toHaveAttribute('aria-current', 'true')
  await user.keyboard('{Escape}')
  expect(button('Files')).toHaveFocus()
  await user.click(button('Files'))
  expect(await entry('main.tsx')).toBeVisible()
  await user.click(button('Collapse all folders'))
  expect(button('src')).toHaveAttribute('aria-expanded', 'false')
  await user.click(button('Close files'))
  expect(draft).toHaveValue('Keep this draft')
  expect(window.sendCodexMessage).not.toHaveBeenCalled()
  expect([...requests, ...planRequests]).toHaveLength(0)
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
