import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { expect, test, vi } from 'vitest'
import { AIConnections } from '../src/settings/providers/AIConnections'

const key = 'redstein.localImageCheckpoint'
const checkpoint = 'local.safetensors'
const database = { mode: 'database', folder: '', custom: false }
const defaultFolder = { mode: 'both', folder: '', custom: false }
const customFolder = { mode: 'both', folder: 'D:/My pictures/Redstein', custom: true }

async function openLocal(listCheckpoints: ReturnType<typeof vi.fn>, folders = {}) {
  vi.stubGlobal('localImages', { listCheckpoints, getOutputFolder: async () => database, ...folders })
  vi.stubGlobal('openAISettings', { status: async () => ({ suffix: null }) })
  vi.stubGlobal('chatGPTSignIn', { account: async () => null })
  const user = userEvent.setup()
  const view = render(<AIConnections />)
  await user.click(screen.getByRole('button', { name: 'Local' }))
  await user.click(screen.getByRole('button', { name: 'Image tools' }))
  const select = screen.getByRole('combobox', { name: 'Image checkpoint' })
  const check = screen.getByRole('button', { name: 'Check connection' })
  return { user, select, check, unmount: view.unmount }
}

test('the manager waits for user input, shows progress and cancels from Local settings', async () => {
  const idle = {
    directory: 'D:/Redstein/image-models',
    installed: { comfy: false, sdxl: false, sd15: false },
    downloadBytes: { comfy: 2e9, sdxl: 7e9, sd15: 4e9 },
  }
  const running = { ...idle, active: { phase: 'Downloading ComfyUI', received: 1e9, total: 2e9 } }
  const managerStatus = vi.fn().mockResolvedValue(idle)
  const install = vi.fn(async () => {
    managerStatus.mockResolvedValue(running)
    return running
  })
  const cancelInstall = vi.fn(async () => { managerStatus.mockResolvedValue(idle) })
  const { user } = await openLocal(vi.fn(), { managerStatus, install, cancelInstall })
  expect(await screen.findByText(idle.directory)).toBeVisible()
  expect(install).not.toHaveBeenCalled()
  await user.click(screen.getByRole('button', { name: /Install all · 13.00 GB/ }))
  expect(install).toHaveBeenCalledWith('all')
  expect(await screen.findByRole('progressbar')).toHaveValue(1e9)
  await user.click(screen.getByRole('button', { name: 'Cancel installation' }))
  expect(cancelInstall).toHaveBeenCalledOnce()
  expect(await screen.findByRole('button', { name: /Install all/ })).toBeEnabled()
})

test('database only hides folder settings and switching storage affects only new local images', async () => {
  const list = vi.fn()
  const setStorageMode = vi.fn(async mode => ({ ...customFolder, mode }))
  const { user } = await openLocal(list, { setStorageMode })
  const storage = screen.getByRole('combobox', { name: 'Image storage' })
  expect(storage).toHaveDisplayValue('Database only')
  expect(storage).toHaveAccessibleDescription(/Download a PNG from Canvas.*new local images/)
  expect(screen.queryByText('Generated images folder')).toBeNull()
  await user.selectOptions(storage, 'Database and folder')
  expect(setStorageMode).toHaveBeenLastCalledWith('both')
  expect(screen.getByText(customFolder.folder)).toBeVisible()
  await user.selectOptions(storage, 'Folder only')
  expect(setStorageMode).toHaveBeenLastCalledWith('folder')
  expect(storage).toHaveAccessibleDescription(/Moving, renaming or deleting.*chat and Canvas/)
  await user.selectOptions(storage, 'Database only')
  expect(setStorageMode).toHaveBeenLastCalledWith('database')
  expect(screen.queryByText(customFolder.folder)).toBeNull()
  expect(screen.queryByRole('button', { name: /Change folder/ })).toBeNull()
  expect(list).not.toHaveBeenCalled()
})

test('cancelling the native folder prompt or failing to save keeps the previous storage setting', async () => {
  const setStorageMode = vi.fn().mockResolvedValueOnce(database)
    .mockResolvedValueOnce({ ...database, error: 'Choose a writable folder.' })
  const { user } = await openLocal(vi.fn(), { setStorageMode })
  const storage = screen.getByRole('combobox', { name: 'Image storage' })
  await user.selectOptions(storage, 'Folder only')
  expect(storage).toHaveValue('database')
  expect(screen.queryByRole('alert')).toBeNull()
  await user.selectOptions(storage, 'Folder only')
  expect(storage).toHaveValue('database')
  expect(screen.getByRole('alert')).toHaveTextContent('Choose a writable folder.')
})

test('the image folder can be changed and reset without connecting to ComfyUI', async () => {
  const list = vi.fn()
  const chooseOutputFolder = vi.fn().mockResolvedValueOnce(defaultFolder).mockResolvedValueOnce(customFolder)
  const resetOutputFolder = vi.fn().mockResolvedValue({ ...defaultFolder, folder: 'D:/ComfyUI/output' })
  const { user, select } = await openLocal(list, {
    getOutputFolder: async () => defaultFolder, chooseOutputFolder, resetOutputFolder,
  })
  const change = screen.getByRole('button', { name: /Change folder/ })
  expect(await screen.findByText('ComfyUI output folder')).toBeVisible()
  expect(chooseOutputFolder).not.toHaveBeenCalled()
  await user.click(change)
  expect(screen.getByText('ComfyUI output folder')).toBeVisible()
  expect(screen.queryByRole('button', { name: 'Reset to default' })).toBeNull()
  await user.click(change)
  expect(screen.getByText(customFolder.folder)).toBeVisible()
  await user.click(screen.getByRole('button', { name: 'Reset to default' }))
  expect(screen.getByText('D:/ComfyUI/output')).toBeVisible()
  expect(screen.queryByRole('button', { name: 'Reset to default' })).toBeNull()
  expect(list).not.toHaveBeenCalled()
  expect(select).toHaveValue('')
})

test('the saved folder stays visible when choosing another folder fails', async () => {
  const { user } = await openLocal(vi.fn(), {
    getOutputFolder: async () => customFolder,
    chooseOutputFolder: vi.fn().mockResolvedValueOnce({ ...customFolder, error: 'Choose a writable folder.' })
      .mockRejectedValueOnce(new Error('private')),
  })
  expect(await screen.findByText(customFolder.folder)).toBeVisible()
  const change = screen.getByRole('button', { name: /Change folder/ })
  await user.click(change)
  expect(screen.getByRole('alert')).toHaveTextContent('Choose a writable folder.')
  await user.click(change)
  expect(screen.getByRole('alert')).toHaveTextContent('Could not access image storage settings')
  expect(screen.getByText(customFolder.folder)).toBeVisible()
  expect(change).toBeEnabled()
})

test('checking ComfyUI is explicit and only selecting a checkpoint enables image generation', async () => {
  const list = vi.fn().mockResolvedValue({ checkpoints: [checkpoint] })
  const { user, select, check, unmount } = await openLocal(list)
  expect(list).not.toHaveBeenCalled()
  expect(select).toBeDisabled()
  const notify = vi.fn()
  window.addEventListener('local-image-settings', notify)
  try {
    await user.click(check)
    expect(list).toHaveBeenCalledOnce()
    expect(select).toHaveValue('')
    expect(localStorage.getItem(key)).toBeNull()
    expect(notify).not.toHaveBeenCalled()
    await user.selectOptions(select, checkpoint)
    expect(localStorage.getItem(key)).toBe(checkpoint)
    expect(notify).toHaveBeenCalledOnce()
    unmount()
    const reopened = await openLocal(list)
    expect(reopened.select).toHaveValue(checkpoint)
    expect(list).toHaveBeenCalledOnce()
    await reopened.user.selectOptions(reopened.select, '')
    expect(localStorage.getItem(key)).toBeNull()
    expect(notify).toHaveBeenCalledTimes(2)
  } finally {
    window.removeEventListener('local-image-settings', notify)
  }
})

test('SDXL and SD 1.5 display native resolutions and keep the selected checkpoint filename', async () => {
  const xl = 'sd_xl_base_1.0.safetensors'
  const renamed = 'sd_xl_base_1.0-copy.safetensors'
  localStorage.setItem(key, checkpoint)
  const list = vi.fn().mockResolvedValue({ checkpoints: [checkpoint, xl, renamed] })
  const { user, select, check, unmount } = await openLocal(list)
  await user.click(check)
  expect(select).toHaveValue(checkpoint)
  expect(select).toHaveDisplayValue(/SD 1\.5 · 512 × 512/)
  expect(screen.getByRole('option', { name: /512 × 512.*sd_xl_base_1.0-copy/ })).toHaveValue(renamed)
  await user.selectOptions(select, xl)
  expect(select).toHaveDisplayValue(/SDXL Base 1\.0 · 1024 × 1024/)
  expect(localStorage.getItem(key)).toBe(xl)
  unmount()
  const reopened = await openLocal(list)
  expect(reopened.select).toHaveDisplayValue(/SDXL Base 1\.0 · 1024 × 1024/)
  await reopened.user.click(reopened.check)
  await reopened.user.selectOptions(reopened.select, checkpoint)
  expect(localStorage.getItem(key)).toBe(checkpoint)
})

test('SDXL detection ignores case and keeps the original casing in storage', async () => {
  const xl = 'SD_XL_BASE_1.0.safetensors'
  const { user, select, check } = await openLocal(vi.fn().mockResolvedValue({ checkpoints: [xl] }))
  await user.click(check)
  await user.selectOptions(select, xl)
  expect(select).toHaveDisplayValue(/SDXL Base 1\.0 · 1024 × 1024/)
  expect(localStorage.getItem(key)).toBe(xl)
})

test('connection failures and missing checkpoints never silently switch the saved selection', async () => {
  localStorage.setItem(key, checkpoint)
  const list = vi.fn().mockRejectedValueOnce(new Error('private'))
    .mockResolvedValueOnce({ error: 'ComfyUI is unavailable.' })
    .mockResolvedValueOnce({ checkpoints: [] })
    .mockResolvedValueOnce({ checkpoints: ['other.safetensors'] })
  const { user, select, check } = await openLocal(list)
  await user.click(check)
  expect(screen.getByRole('alert')).toHaveTextContent('Could not reach ComfyUI')
  await user.click(check)
  expect(screen.getByRole('alert')).toHaveTextContent('ComfyUI is unavailable.')
  await user.click(check)
  expect(screen.getByRole('status')).toHaveTextContent('Add a .safetensors file')
  await user.click(check)
  expect(screen.getByRole('status')).toHaveTextContent('saved checkpoint is unavailable')
  expect(select).toHaveValue(checkpoint)
  expect(localStorage.getItem(key)).toBe(checkpoint)
})
