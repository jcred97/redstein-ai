import { act, render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { expect, test, vi } from 'vitest'
import type { ChatManagerStatus, LocalModelCategory } from '../src/bridge/localModels'
import { AIConnections } from '../src/settings/providers/AIConnections'
import { FirstLaunchSetup } from '../src/settings/providers/FirstLaunchSetup'

const chatDone = 'redstein.chatSetupComplete'
const imageDone = 'redstein.imageSetupComplete'
const gemma = 'Gemma 4 12B IT QAT'
const qwen = 'Qwen 3.5 9B Uncensored'
const extra = 'Example 3B'
const chatTitle = 'Set up local chat models'
const imageTitle = 'Set up local image generation'
const button = (name: string) => screen.getByRole('button', { name })
const choice = (name: string) => screen.getByRole('checkbox', { name })
const dialog = (name: string) => screen.findByRole('dialog', { name })
const modelBytes = { standard: 6_975_879_296, uncensored: 5_627_044_224 }
const projectors = {
  standard: { bytes: 175_115_616, filename: 'gemma.gguf', state: 'missing' },
  uncensored: { bytes: 921_704_448, filename: 'qwen.gguf', state: 'missing' },
} as const
const idle: ChatManagerStatus = {
  directory: 'D:/Redstein/chat-models',
  choices: [
    { id: 'standard', category: 'standard', label: gemma, name: 'Redstein Standard', isDefault: true },
    { id: 'uncensored', category: 'uncensored', label: qwen, name: 'Redstein Uncensored', isDefault: true },
  ],
  registered: { standard: false, uncensored: false },
  installed: { standard: false, uncensored: false },
  projectors,
  downloadBytes: {
    standard: modelBytes.standard + projectors.standard.bytes,
    uncensored: modelBytes.uncensored + projectors.uncensored.bytes,
  },
}

function withModels(target: LocalModelCategory | 'all', verified = true) {
  const status = structuredClone(idle)
  for (const id of ['standard', 'uncensored'] as const) {
    if (target !== 'all' && target !== id) continue
    status.registered[id] = true
    status.installed[id] = verified
    status.downloadBytes[id] = verified ? 0 : projectors[id].bytes
    if (verified) status.projectors[id] = { ...projectors[id], state: 'verified' }
  }
  return status
}

function withTextModel(initial = idle) {
  const status = structuredClone(initial)
  status.choices.push({ id: 'extra', category: 'standard', label: extra, name: 'Example', isDefault: false })
  status.registered.extra = false
  status.installed.extra = false
  status.downloadBytes.extra = 1e9
  return status
}

function bridges(initial = idle) {
  const managerStatus = vi.fn().mockResolvedValue(initial)
  const install = vi.fn(async (target: string | string[]): Promise<ChatManagerStatus> => {
    const active = { target, phase: 'Downloading model', received: 1e9, total: 5e9 }
    const running = { ...initial, active }
    managerStatus.mockResolvedValue(running)
    return running
  })
  const cancelInstall = vi.fn(async () => { managerStatus.mockResolvedValue(initial) })
  const verifyProjector = vi.fn()
  vi.stubGlobal('chatModelManager', { managerStatus, install, cancelInstall, verifyProjector })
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
  return { managerStatus, install, cancelInstall, verifyProjector, imageInstall, user: userEvent.setup() }
}

test('first launch shows only chat setup, then only image setup and remembers each skip', async () => {
  const { install, imageInstall, managerStatus, user } = bridges()
  const view = render(<FirstLaunchSetup />)
  expect(await dialog(chatTitle)).toHaveTextContent(idle.directory)
  expect(managerStatus).toHaveBeenCalledWith()
  expect(screen.getByText(/includes its matching vision projector/)).toBeVisible()
  expect(screen.getAllByRole('checkbox')).toHaveLength(2)
  expect(screen.queryByRole('button', { name: /projector/i })).toBeNull()
  expect(choice(gemma)).not.toBeChecked()
  expect(screen.getByText('7.15 GB')).toBeVisible()
  expect(screen.getByText('6.55 GB')).toBeVisible()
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
  if (target === 'all') expect(screen.getByText('13.70 GB')).toBeVisible()
  expect(install).not.toHaveBeenCalled()
  await user.click(button('Install selected'))
  expect(install).toHaveBeenCalledExactlyOnceWith(target)
  expect(await screen.findByRole('progressbar')).toHaveValue(1e9)
  expect(localStorage.getItem(chatDone)).toBeNull()
  managerStatus.mockResolvedValue(withModels(target))
  await user.click(await screen.findByRole('button', { name: 'Next' }, { timeout: 2500 }))
  expect(await dialog(imageTitle)).toBeVisible()
  expect(localStorage.getItem(chatDone)).toBe('1')
  expect(imageInstall).not.toHaveBeenCalled()
})

test('first launch offers only the defaults even with more models in the catalog', async () => {
  const { install, user } = bridges(withTextModel())
  render(<FirstLaunchSetup />)
  await dialog(chatTitle)
  expect(screen.queryByRole('checkbox', { name: extra })).toBeNull()
  await user.click(choice(gemma))
  await user.click(choice(qwen))
  expect(screen.getByText('13.70 GB')).toBeVisible()
  await user.click(button('Install selected'))
  expect(install).toHaveBeenCalledExactlyOnceWith('all')
})

test('both complete defaults bypass chat setup even when another model is missing', async () => {
  const { install } = bridges(withTextModel(withModels('all')))
  render(<FirstLaunchSetup />)
  expect(await dialog(imageTitle)).toBeVisible()
  expect(localStorage.getItem(chatDone)).toBe('1')
  expect(install).not.toHaveBeenCalled()
})

test('two existing models with missing projectors can finish setup without downloading the models again', async () => {
  const { install, user, managerStatus } = bridges(withModels('all', false))
  render(<FirstLaunchSetup />)
  await dialog(chatTitle)
  expect(choice(gemma)).toHaveAccessibleDescription(/Only the vision projector is missing/)
  expect(screen.getByText('175 MB')).toBeVisible()
  expect(screen.getByText('922 MB')).toBeVisible()
  await user.click(choice(gemma))
  await user.click(choice(qwen))
  expect(screen.getByText('1.10 GB')).toBeVisible()
  await user.click(button('Install selected'))
  expect(install).toHaveBeenCalledExactlyOnceWith('all')
  managerStatus.mockResolvedValue({ ...withModels('all', false), error: 'Projector download failed.' })
  await screen.findByRole('alert', {}, { timeout: 2500 })
  expect(screen.queryByRole('button', { name: 'Next' })).toBeNull()
  expect(button('Install selected')).toBeEnabled()
  expect(localStorage.getItem(chatDone)).toBeNull()
})

test('retry after a partial install only requests the remaining model', async () => {
  const { user, managerStatus, install } = bridges()
  render(<FirstLaunchSetup />)
  await dialog(chatTitle)
  await user.click(choice(gemma))
  await user.click(choice(qwen))
  await user.click(button('Install selected'))
  managerStatus.mockResolvedValue({ ...withModels('standard'), error: 'Download failed.' })
  await screen.findByRole('alert', {}, { timeout: 2500 })
  expect(choice(gemma)).toBeDisabled()
  expect(choice(qwen)).toBeChecked()
  await user.click(button('Install selected'))
  expect(install.mock.calls).toEqual([['all'], ['uncensored']])
})

test('existing image preferences and one available chat model allow installing just the other model', async () => {
  const { install, user } = bridges(withModels('standard'))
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
    redsteinStandard: true, architecture: 'gemma4', hasChatTemplate: true, status: 'available', size: modelBytes.standard,
  }] })
  managerStatus.mockResolvedValue({ ...withModels('standard', false), error: 'Projector download failed.' })
  expect(await screen.findByRole('button', { name: 'Load model' }, { timeout: 2500 })).toBeEnabled()
  expect(load).not.toHaveBeenCalled()
  expect(imageInstall).not.toHaveBeenCalled()
  expect(choice(gemma)).toBeEnabled()
  expect(choice(gemma)).toBeChecked()
  expect(screen.getAllByText('175 MB')).toHaveLength(2)
  await user.click(button('Install selected'))
  expect(install.mock.calls).toEqual([['standard'], ['standard']])
  managerStatus.mockResolvedValue(withModels('standard'))
  await screen.findByRole('button', { name: 'Verify ' + gemma + ' projector' }, { timeout: 2500 })
  expect(choice(gemma)).toBeDisabled()
  managerStatus.mockResolvedValue(idle)
  await act(async () => { window.dispatchEvent(new Event('local-model-library-edited')) })
  expect(choice(gemma)).toBeEnabled()
  expect(choice(gemma)).not.toBeChecked()
  expect(button('Install selected')).toBeDisabled()
})

async function openManager(initial: ChatManagerStatus) {
  const api = bridges(initial)
  vi.stubGlobal('openAISettings', { status: async () => ({ suffix: null }) })
  vi.stubGlobal('chatGPTSignIn', { account: async () => null })
  render(<AIConnections />)
  await api.user.click(button('Local'))
  await screen.findByText(initial.directory)
  expect(api.managerStatus).toHaveBeenCalledWith()
  return api
}

test('Settings installs just two selected models in the same category and retries only the missing one', async () => {
  const { user, managerStatus, install, verifyProjector } = await openManager(withTextModel())
  expect(screen.getAllByRole('checkbox')).toHaveLength(3)
  expect(choice(extra)).toHaveAccessibleDescription(/Text only/)
  expect(screen.queryByRole('button', { name: 'Verify ' + extra + ' projector' })).toBeNull()
  await user.click(choice(gemma))
  await user.click(choice(extra))
  expect(choice(qwen)).not.toBeChecked()
  expect(screen.getByText('8.15 GB')).toBeVisible()
  const partial = { ...withTextModel(withModels('standard')), error: 'Download failed.' }
  install.mockResolvedValueOnce(partial)
  managerStatus.mockResolvedValue(partial)
  await user.click(button('Install selected'))
  expect(install).toHaveBeenCalledExactlyOnceWith(['standard', 'extra'])
  expect(choice(gemma)).toBeDisabled()
  expect(choice(extra)).toBeChecked()
  await user.click(button('Install selected'))
  expect(install).toHaveBeenLastCalledWith('extra')
  expect(verifyProjector).not.toHaveBeenCalled()
})

test('registering an additional Uncensored text model refreshes the library without a projector', async ({ onTestFinished }) => {
  const initial = withTextModel()
  initial.choices[2].category = 'uncensored'
  const { user, managerStatus, install } = await openManager(initial)
  expect(choice(extra)).toHaveAccessibleDescription('Example · Uncensored Text only')
  const changed = vi.fn()
  window.addEventListener('local-model-library-changed', changed)
  onTestFinished(() => window.removeEventListener('local-model-library-changed', changed))
  const done = structuredClone(initial)
  done.registered.extra = true
  done.installed.extra = true
  done.downloadBytes.extra = 0
  install.mockResolvedValueOnce(done)
  managerStatus.mockResolvedValue(done)
  await user.click(choice(extra))
  await user.click(button('Install selected'))
  expect(install).toHaveBeenCalledExactlyOnceWith('extra')
  expect(changed).toHaveBeenCalledOnce()
  expect(choice(extra)).toBeDisabled()
  expect(choice(extra)).toHaveAccessibleDescription(/Text only/)
  expect(screen.queryByRole('button', { name: /projector/i })).toBeNull()
})

test.each([
  ['standard', gemma, '175 MB'],
  ['uncensored', qwen, '922 MB'],
] as const)('Settings finishes %s setup with one model choice and supports cancellation and retry', async (id, name, size) => {
  const initial = withModels(id, false)
  const { user, managerStatus, install, verifyProjector, cancelInstall, imageInstall } = await openManager(initial)
  expect(screen.getAllByRole('checkbox')).toHaveLength(2)
  expect(screen.queryByRole('button', { name: /projector/i })).toBeNull()
  expect(choice(name)).toHaveAccessibleDescription(/Only the vision projector is missing/)
  expect(screen.getByText(size)).toBeVisible()
  expect(install).not.toHaveBeenCalled()
  expect(verifyProjector).not.toHaveBeenCalled()
  const active = { target: id, phase: 'Downloading vision projector', received: 30e6, total: projectors[id].bytes }
  install.mockResolvedValueOnce({ ...initial, active })
  managerStatus.mockResolvedValue({ ...initial, active })
  await user.click(choice(name))
  await user.click(button('Install selected'))
  expect(install).toHaveBeenCalledExactlyOnceWith(id)
  expect(await screen.findByRole('progressbar', { name: 'Installation progress' })).toHaveValue(30e6)
  expect(screen.getByText('30 MB / ' + size)).toBeVisible()
  await user.click(button('Image tools'))
  await user.click(button('Chat models'))
  await user.click(await screen.findByRole('button', { name: 'Cancel installation' }))
  expect(cancelInstall).toHaveBeenCalledOnce()
  await user.click(await screen.findByRole('checkbox', { name }))
  const done = withModels(id)
  managerStatus.mockResolvedValue(done)
  install.mockResolvedValueOnce(done)
  await user.click(button('Install selected'))
  expect(install.mock.calls).toEqual([[id], [id]])
  expect(choice(name)).toBeDisabled()
  expect(choice(name)).toBeChecked()
  const verify = button('Verify ' + name + ' projector')
  expect(verify).toHaveAccessibleDescription(/Vision projector verified/)
  const checking = { ...done, active: { target: id, projector: 'verify', phase: 'Verifying projector', received: 0, total: 0 } }
  verifyProjector.mockResolvedValue(checking)
  managerStatus.mockResolvedValue(checking)
  await user.click(verify)
  expect(verifyProjector).toHaveBeenCalledExactlyOnceWith(id)
  expect(await screen.findByRole('progressbar', { name: 'Verification progress' })).toBeVisible()
  expect(screen.getByText(idle.directory + '\\vision')).toBeVisible()
  await user.click(button('Cancel verification'))
  expect(cancelInstall).toHaveBeenCalledTimes(2)
  expect(install).toHaveBeenCalledTimes(2)
  expect(imageInstall).not.toHaveBeenCalled()
})

test.each(['wizard', 'settings'])('a conflicting projector can be rechecked and repaired in %s', async page => {
  const initial = withModels('uncensored', false)
  initial.directory = 'D:\\Redstein\\chat-models'
  initial.projectors.uncensored = { ...projectors.uncensored, state: 'invalid' }
  const { user, managerStatus, install, verifyProjector } = page === 'wizard' ? bridges(initial) : await openManager(initial)
  if (page === 'wizard') {
    render(<FirstLaunchSetup />)
    await dialog(chatTitle)
  }
  const verify = button('Verify ' + qwen + ' projector')
  expect(verify).toHaveAccessibleDescription(/failed verification/)
  expect(screen.getByRole('alert')).toHaveTextContent('D:\\Redstein\\chat-models\\vision\\qwen.gguf')
  expect(choice(qwen)).toBeDisabled()
  expect(choice(gemma)).toBeEnabled()
  const moved = { ...withModels('uncensored', false), error: 'Select the model and choose Install selected to finish setup.' }
  verifyProjector.mockResolvedValue(moved)
  managerStatus.mockResolvedValue(moved)
  await user.click(verify)
  expect(verifyProjector).toHaveBeenCalledExactlyOnceWith('uncensored')
  expect(choice(qwen)).toBeEnabled()
  expect(screen.getByRole('alert')).toHaveTextContent('Install selected')
  expect(install).not.toHaveBeenCalled()
  await user.click(choice(qwen))
  await user.click(button('Install selected'))
  expect(install).toHaveBeenCalledExactlyOnceWith('uncensored')
})
