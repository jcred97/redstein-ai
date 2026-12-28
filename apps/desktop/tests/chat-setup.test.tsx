import { act, render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { expect, test, vi } from 'vitest'
import type { ChatManagerStatus } from '../src/bridge/localModels'
import { AIConnections } from '../src/settings/providers/AIConnections'
import { FirstLaunchSetup } from '../src/settings/providers/FirstLaunchSetup'

const chatDone = 'redstein.chatSetupComplete'
const imageDone = 'redstein.imageSetupComplete'
const gemma = 'Gemma 4 12B IT QAT'
const qwen = 'Qwen 3.5 9B Uncensored'
const chatTitle = 'Set up local chat models'
const imageTitle = 'Set up local image generation'
const button = (name: string) => screen.getByRole('button', { name })
const choice = (name: string) => screen.getByRole('checkbox', { name })
const dialog = (name: string) => screen.findByRole('dialog', { name })
const idle: ChatManagerStatus = {
  directory: 'D:/Redstein/chat-models',
  installed: { standard: false, uncensored: false },
  downloadBytes: { standard: 6_975_879_296, uncensored: 5_627_044_224 },
}
const projectors = {
  standard: { bytes: 175_115_616, filename: 'gemma.gguf', state: 'missing' },
  uncensored: { bytes: 921_704_448, filename: 'qwen.gguf', state: 'missing' },
} as const

function bridges(initial = idle) {
  const managerStatus = vi.fn().mockResolvedValue(initial)
  const install = vi.fn(async target => {
    const active = { target, phase: 'Downloading model', received: 1e9, total: 5e9 }
    const running = { ...initial, active }
    managerStatus.mockResolvedValue(running)
    return running
  })
  const cancelInstall = vi.fn(async () => { managerStatus.mockResolvedValue(initial) })
  const installProjector = vi.fn()
  const verifyProjector = vi.fn()
  vi.stubGlobal('chatModelManager', { managerStatus, install, cancelInstall, installProjector, verifyProjector })
  const imageInstall = vi.fn()
  vi.stubGlobal('localImages', {
    managerStatus: async () => ({
      directory: 'D:/Redstein/image-models',
      installed: { comfy: false, sdxl: false, sd15: false },
      downloadBytes: { comfy: 2e9, sdxl: 7e9, sd15: 4e9 },
    }),
    getOutputFolder: async () => ({ mode: 'database', folder: '', custom: false }),
    install: imageInstall,
  })
  return { managerStatus, install, cancelInstall, installProjector, verifyProjector, imageInstall, user: userEvent.setup() }
}

test('first launch shows only chat setup, then only image setup and remembers each skip', async () => {
  const { install, imageInstall, managerStatus, user } = bridges({ ...idle, projectors })
  const view = render(<FirstLaunchSetup />)
  expect(await dialog(chatTitle)).toHaveTextContent(idle.directory)
  expect(managerStatus).toHaveBeenCalledWith()
  expect(screen.queryByText('Vision projectors')).toBeNull()
  expect(choice(gemma)).not.toBeChecked()
  expect(screen.getByText('6.98 GB')).toBeVisible()
  expect(choice(qwen)).not.toBeChecked()
  expect(button('Install selected')).toBeDisabled()
  expect(screen.queryByText('SDXL Base 1.0')).toBeNull()
  await user.click(button('Skip for now'))
  expect(await dialog(imageTitle)).toBeVisible()
  expect(screen.getAllByRole('dialog')).toHaveLength(1)
  expect(screen.queryByText(qwen)).toBeNull()
  expect(localStorage.getItem(chatDone)).toBe('1')
  expect(localStorage.getItem(imageDone)).toBeNull()
  await user.click(button('Skip for now'))
  expect(localStorage.getItem(imageDone)).toBe('1')
  view.unmount()
  await act(async () => { render(<FirstLaunchSetup />) })
  expect(screen.queryByRole('dialog')).toBeNull()
  expect(install).not.toHaveBeenCalled()
  expect(imageInstall).not.toHaveBeenCalled()
})

test.each([
  ['standard', [gemma]],
  ['uncensored', [qwen]],
  ['all', [gemma, qwen]],
] as const)('installs only %s and continues to a separate image step', async (target, labels) => {
  const { managerStatus, install, imageInstall, user } = bridges()
  render(<FirstLaunchSetup />)
  await dialog(chatTitle)
  for (const name of labels) await user.click(choice(name))
  if (target === 'all') expect(screen.getByText('12.60 GB')).toBeVisible()
  expect(install).not.toHaveBeenCalled()
  await user.click(button('Install selected'))
  expect(install).toHaveBeenCalledExactlyOnceWith(target)
  expect(await screen.findByRole('progressbar')).toHaveValue(1e9)
  expect(localStorage.getItem(chatDone)).toBeNull()
  managerStatus.mockResolvedValue({
    ...idle, installed: { standard: target !== 'uncensored', uncensored: target !== 'standard' },
  })
  await user.click(await screen.findByRole('button', { name: 'Next' }, { timeout: 2500 }))
  expect(await dialog(imageTitle)).toBeVisible()
  expect(localStorage.getItem(chatDone)).toBe('1')
  expect(imageInstall).not.toHaveBeenCalled()
})

test('both registered chat models bypass chat setup without dismissing image setup', async () => {
  const { install } = bridges({ ...idle, installed: { standard: true, uncensored: true } })
  render(<FirstLaunchSetup />)
  expect(await dialog(imageTitle)).toBeVisible()
  expect(localStorage.getItem(chatDone)).toBe('1')
  expect(install).not.toHaveBeenCalled()
})

test('retry after a partial install only requests the remaining model', async () => {
  const { user, managerStatus, install } = bridges()
  render(<FirstLaunchSetup />)
  await dialog(chatTitle)
  await user.click(choice(gemma))
  await user.click(choice(qwen))
  await user.click(button('Install selected'))
  managerStatus.mockResolvedValue({
    ...idle, installed: { standard: true, uncensored: false }, error: 'Download failed.',
  })
  await screen.findByRole('alert', {}, { timeout: 2500 })
  expect(choice(gemma)).toBeDisabled()
  expect(choice(qwen)).toBeChecked()
  await user.click(button('Install selected'))
  expect(install.mock.calls).toEqual([['all'], ['uncensored']])
})

test('existing image preferences and one available chat model allow installing just the other model', async () => {
  const { install, user } = bridges({ ...idle, installed: { standard: true, uncensored: false } })
  localStorage.setItem(imageDone, '1')
  localStorage.setItem('redstein.localImageCheckpoint', 'custom.safetensors')
  render(<FirstLaunchSetup />)
  await dialog(chatTitle)
  expect(choice(gemma)).toBeDisabled()
  await user.click(choice(qwen))
  await user.click(button('Install selected'))
  expect(install).toHaveBeenCalledExactlyOnceWith('uncensored')
  await user.click(await screen.findByRole('button', { name: 'Cancel installation' }))
  await user.click(await screen.findByRole('button', { name: 'Skip for now' }))
  expect(screen.queryByRole('dialog')).toBeNull()
  expect(localStorage.getItem('redstein.localImageCheckpoint')).toBe('custom.safetensors')
})

test('failed verification can be retried and cancellation leaves setup available on restart', async () => {
  const { user, managerStatus, cancelInstall, install } = bridges()
  const view = render(<FirstLaunchSetup />)
  await dialog(chatTitle)
  await user.click(choice(gemma))
  await user.click(button('Install selected'))
  managerStatus.mockResolvedValue({ ...idle, error: 'File verification failed.' })
  expect(await screen.findByRole('alert', {}, { timeout: 2500 })).toHaveTextContent('File verification failed.')
  await user.click(button('Install selected'))
  expect(install).toHaveBeenCalledTimes(2)
  await user.click(await screen.findByRole('button', { name: 'Cancel installation' }))
  expect(cancelInstall).toHaveBeenCalledOnce()
  expect(localStorage.getItem(chatDone)).toBeNull()
  expect(localStorage.getItem(imageDone)).toBeNull()
  view.unmount()
  render(<FirstLaunchSetup />)
  expect(await dialog(chatTitle)).toBeVisible()
})

test('Local settings separates chat from image tools and refreshes the library after installing', async () => {
  const { install, managerStatus, imageInstall, user } = bridges()
  vi.stubGlobal('openAISettings', { status: async () => ({ suffix: null }) })
  vi.stubGlobal('chatGPTSignIn', { account: async () => null })
  const list = vi.fn().mockResolvedValue({ models: [] })
  const load = vi.fn()
  vi.stubGlobal('localModelLibrary', { list, load, runtimeStatus: async () => ({ phase: 'idle' }) })
  render(<AIConnections />)
  await user.click(button('Local'))
  expect(await screen.findByText(idle.directory)).toBeVisible()
  expect(button('Add GGUF')).toBeVisible()
  expect(screen.queryByRole('heading', { name: 'Image model manager' })).toBeNull()
  await user.click(button('Image tools'))
  expect(await screen.findByText('Image model manager')).toBeVisible()
  expect(screen.queryByRole('heading', { name: 'Chat model manager' })).toBeNull()
  expect(screen.queryByRole('button', { name: 'Add GGUF' })).toBeNull()
  await user.click(button('Chat models'))
  await screen.findByText(idle.directory)
  expect(install).not.toHaveBeenCalled()
  await user.click(choice(gemma))
  await user.click(button('Install selected'))
  expect(install).toHaveBeenCalledExactlyOnceWith('standard')
  list.mockResolvedValue({ models: [{
    id: 'gemma', name: 'Redstein Standard', fileName: 'gemma-4-12b-it-qat-q4_0.gguf', category: 'standard',
    redsteinStandard: true, architecture: 'gemma4', hasChatTemplate: true, status: 'available', size: idle.downloadBytes.standard,
  }] })
  managerStatus.mockResolvedValue({ ...idle, installed: { standard: true, uncensored: false } })
  expect(await screen.findByRole('button', { name: 'Load model' }, { timeout: 2500 })).toBeEnabled()
  expect(load).not.toHaveBeenCalled()
  expect(imageInstall).not.toHaveBeenCalled()
  expect(choice(gemma)).toBeDisabled()
  managerStatus.mockResolvedValue(idle)
  await act(async () => { window.dispatchEvent(new Event('local-model-library-edited')) })
  expect(choice(gemma)).toBeEnabled()
  expect(choice(gemma)).not.toBeChecked()
  expect(button('Install selected')).toBeDisabled()
})

async function openProjectors(initial: ChatManagerStatus) {
  const api = bridges(initial)
  vi.stubGlobal('openAISettings', { status: async () => ({ suffix: null }) })
  vi.stubGlobal('chatGPTSignIn', { account: async () => null })
  render(<AIConnections />)
  await api.user.click(button('Local'))
  await screen.findByRole('heading', { name: 'Vision projectors' })
  expect(api.managerStatus).toHaveBeenCalledWith(true)
  return api
}

test.each([
  ['standard', gemma, '175 MB'],
  ['uncensored', qwen, '922 MB'],
] as const)('manages the optional %s projector separately from model and image downloads', async (id, name, size) => {
  const initial = { ...idle, installed: { ...idle.installed, [id]: true }, projectors }
  const { user, managerStatus, install, installProjector, verifyProjector, cancelInstall, imageInstall } = await openProjectors(initial)
  const label = 'Install ' + name + ' projector'
  const other = button('Install ' + (name === gemma ? qwen : gemma) + ' projector')
  expect(other).toBeDisabled()
  expect(other).toHaveAccessibleDescription(/Install the matching chat model first/)
  expect(button(label)).toHaveAccessibleDescription('Not installed · ' + size)
  expect(screen.getByText(/Image attachments are not available yet/)).toBeVisible()
  expect(installProjector).not.toHaveBeenCalled()
  expect(verifyProjector).not.toHaveBeenCalled()
  const active = { target: id, projector: 'install', phase: 'Downloading projector', received: 30e6, total: projectors[id].bytes }
  installProjector.mockResolvedValue({ ...initial, active })
  managerStatus.mockResolvedValue({ ...initial, active })
  await user.click(button(label))
  expect(installProjector).toHaveBeenCalledExactlyOnceWith(id)
  expect(await screen.findByRole('progressbar')).toHaveValue(30e6)
  expect(screen.getByText('30 MB / ' + size)).toBeVisible()
  expect(screen.getByText(idle.directory + '\\vision')).toBeVisible()
  expect(choice(name === gemma ? qwen : gemma)).toBeDisabled()
  await user.click(button('Image tools'))
  expect(screen.queryByText('Vision projectors')).toBeNull()
  await user.click(button('Chat models'))
  await user.click(await screen.findByRole('button', { name: 'Cancel installation' }))
  expect(cancelInstall).toHaveBeenCalledOnce()
  expect(await screen.findByRole('button', { name: label })).toBeEnabled()
  managerStatus.mockResolvedValue({ ...initial, projectors: { ...projectors, [id]: { ...projectors[id], state: 'verified' } } })
  await user.click(button(label))
  const verify = await screen.findByRole('button', { name: 'Verify ' + name + ' projector' })
  expect(verify).toHaveAccessibleDescription('Verified · ' + size)
  expect(installProjector).toHaveBeenCalledTimes(2)
  const checking = { ...initial, active: { target: id, projector: 'verify', phase: 'Verifying projector', received: 0, total: 0 } }
  verifyProjector.mockResolvedValue(checking)
  managerStatus.mockResolvedValue(checking)
  await user.click(verify)
  expect(verifyProjector).toHaveBeenCalledExactlyOnceWith(id)
  expect(await screen.findByRole('progressbar', { name: 'Verification progress' })).toBeVisible()
  await user.click(button('Cancel verification'))
  expect(cancelInstall).toHaveBeenCalledTimes(2)
  expect(install).not.toHaveBeenCalled()
  expect(imageInstall).not.toHaveBeenCalled()
})

test('a conflicting projector can be checked locally again after moving the file', async () => {
  const initial = { ...idle, directory: 'D:\\Redstein\\chat-models', installed: { standard: false, uncensored: true } }
  const bad = { ...projectors.uncensored, state: 'invalid' as const }
  const { user, managerStatus, installProjector, verifyProjector } = await openProjectors({
    ...initial, projectors: { ...projectors, uncensored: bad },
  })
  const verify = button('Verify ' + qwen + ' projector')
  expect(verify).toHaveAccessibleDescription(/Verification failed/)
  expect(screen.getByRole('alert')).toHaveTextContent('D:\\Redstein\\chat-models\\vision\\qwen.gguf')
  const moved = { ...initial, projectors }
  verifyProjector.mockResolvedValue(moved)
  managerStatus.mockResolvedValue(moved)
  await user.click(verify)
  expect(verifyProjector).toHaveBeenCalledExactlyOnceWith('uncensored')
  expect(await screen.findByRole('button', { name: 'Install ' + qwen + ' projector' })).toBeEnabled()
  expect(screen.queryByRole('alert')).toBeNull()
  expect(installProjector).not.toHaveBeenCalled()
})
