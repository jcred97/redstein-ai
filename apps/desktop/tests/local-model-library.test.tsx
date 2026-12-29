import { act, render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { expect, test, vi } from 'vitest'
import type { LibraryResult, LocalModel, LocalModelLibrary, RuntimeStatus } from '../src/bridge/localModels'
import { LocalModelLibraryCard } from '../src/settings/providers/LocalModelLibraryCard'
import { setupDesktop } from './desktop'

const model: LocalModel = {
  id: 'model-1', name: 'Qwen', fileName: 'qwen-8b.gguf', size: 4_900_000_000, architecture: 'qwen3',
  quantization: 'Q4_K_M', hasChatTemplate: true, category: 'standard', status: 'available',
}

function library(models: LocalModel[] = []) {
  return {
    list: vi.fn<LocalModelLibrary['list']>().mockResolvedValue({ models }),
    runtimeStatus: vi.fn<LocalModelLibrary['runtimeStatus']>().mockResolvedValue({ phase: 'idle' }),
    setIdleMinutes: vi.fn<LocalModelLibrary['setIdleMinutes']>(),
    load: vi.fn<LocalModelLibrary['load']>(),
    unload: vi.fn<LocalModelLibrary['unload']>(),
    add: vi.fn<LocalModelLibrary['add']>(),
    update: vi.fn<LocalModelLibrary['update']>(),
    remove: vi.fn<LocalModelLibrary['remove']>(),
    relink: vi.fn<LocalModelLibrary['relink']>(),
  }
}

test('sets an idle timeout without loading a model and keeps the prior setting on failure', async () => {
  const user = userEvent.setup()
  const api = library()
  api.runtimeStatus.mockResolvedValue({ phase: 'idle', idleMinutes: 15 })
  api.setIdleMinutes.mockResolvedValueOnce({ phase: 'idle', idleMinutes: 5 })
    .mockResolvedValueOnce({ phase: 'idle', idleMinutes: 5, error: 'Could not save the idle timeout.' })
    .mockResolvedValueOnce({ phase: 'idle', idleMinutes: 0 })
  render(<LocalModelLibraryCard library={api} />)
  const timeout = await screen.findByRole('combobox', { name: 'Unload idle model after' })
  expect(timeout).toHaveValue('15')
  expect(within(timeout).getAllByRole('option').map(option => option.textContent))
    .toEqual(['5 minutes', '15 minutes', '30 minutes', '60 minutes', 'Never'])
  await user.selectOptions(timeout, '5')
  expect(timeout).toHaveValue('5')
  await user.selectOptions(timeout, '30')
  expect(screen.getByRole('alert')).toHaveTextContent('Could not save the idle timeout.')
  expect(timeout).toHaveValue('5')
  await user.selectOptions(timeout, '0')
  expect(timeout).toHaveValue('0')
  expect(screen.queryByRole('alert')).toBeNull()
  expect(api.setIdleMinutes.mock.calls).toEqual([[5], [30], [0]])
  expect(api.load).not.toHaveBeenCalled()
  expect(api.unload).not.toHaveBeenCalled()
})

test('shows the context window only for the ready model and clears it when unloading starts', async () => {
  const user = userEvent.setup()
  const api = library([model, { ...model, id: 'other', name: 'Other' }])
  api.runtimeStatus.mockResolvedValue({ phase: 'ready', id: model.id, backend: 'cuda', contextSize: 16384 })
  let stop!: (result: RuntimeStatus) => void
  api.unload.mockImplementation(() => new Promise(resolve => { stop = resolve }))
  render(<LocalModelLibraryCard library={api} />)
  const row = within(await screen.findByRole('region', { name: 'Qwen' }))
  expect(row.getByText('Context window · 16,384 tokens')).toBeVisible()
  expect(within(screen.getByRole('region', { name: 'Other' })).queryByText(/Context window/)).toBeNull()
  await user.click(row.getByRole('button', { name: 'Unload' }))
  expect(row.getByRole('status')).toHaveTextContent('Unloading')
  expect(screen.queryByText(/Context window/)).toBeNull()
  await act(async () => stop({ phase: 'idle' }))
  expect(screen.queryByText(/Context window/)).toBeNull()
})

test('shows the runtime countdown, pauses during replies and clears it on idle unload', async () => {
  vi.useFakeTimers()
  try {
    const api = library([model])
    const ready = { phase: 'ready', id: model.id, backend: 'cpu', idleMinutes: 5 } as const
    api.runtimeStatus.mockResolvedValue({ ...ready, idleDeadline: Date.now() + 300_000 })
    await act(async () => { render(<LocalModelLibraryCard library={api} />) })
    expect(screen.getByRole('timer')).toHaveTextContent('Unloads in 5:00')
    const tick = () => act(async () => { await vi.advanceTimersByTimeAsync(1000) })
    await tick()
    expect(screen.getByRole('timer')).toHaveTextContent('Unloads in 4:59')
    api.runtimeStatus.mockResolvedValueOnce({ ...ready, busy: true })
    await tick()
    expect(screen.queryByRole('timer')).toBeNull()
    expect(screen.getByRole('button', { name: 'Unload' })).toBeDisabled()
    api.runtimeStatus.mockResolvedValueOnce({ ...ready, idleDeadline: Date.now() + 301_000 })
    await tick()
    expect(screen.getByRole('timer')).toHaveTextContent('Unloads in 5:00')
    api.runtimeStatus.mockResolvedValueOnce({ phase: 'idle', idleMinutes: 5 })
    await tick()
    expect(screen.queryByRole('timer')).toBeNull()
    expect(screen.getByRole('button', { name: 'Load model' })).toBeEnabled()
    expect(api.unload).not.toHaveBeenCalled()
  } finally {
    vi.useRealTimers()
  }
})

test('registers a GGUF by category and waits for verification', async () => {
  const api = library()
  let finish!: (result: LibraryResult) => void
  api.add.mockImplementation(() => new Promise(resolve => { finish = resolve }))
  vi.stubGlobal('openAISettings', { status: async () => ({ suffix: null }) })
  vi.stubGlobal('chatGPTSignIn', { account: async () => null })
  vi.stubGlobal('localModelLibrary', api)
  const { user } = setupDesktop()
  await user.click(screen.getByRole('button', { name: 'JR profile and settings' }))
  await user.click(screen.getByRole('button', { name: 'Settings' }))
  expect(api.list).not.toHaveBeenCalled()
  await user.click(screen.getByRole('button', { name: 'Local' }))
  await screen.findByRole('button', { name: 'Refresh library' })
  expect(screen.queryByText(/Ollama/)).toBeNull()
  const card = within(screen.getByRole('region', { name: 'Local model library' }))
  await user.click(card.getByRole('button', { name: 'Add GGUF' }))
  const choose = card.getByRole('button', { name: /Choose GGUF file/ })
  expect(choose).toBeDisabled()
  await user.selectOptions(card.getByLabelText('Category'), 'uncensored')
  expect(api.add).not.toHaveBeenCalled()
  await user.click(choose)
  expect(api.add.mock.calls).toEqual([['uncensored']])
  expect(card.getByRole('status')).toHaveTextContent('SHA-256')
  for (const button of card.getAllByRole('button')) expect(button).toBeDisabled()
  await act(async () => finish({ models: [{ ...model, category: 'uncensored' }] }))
  expect(card.getByText('Qwen Uncensored')).toBeVisible()
  expect(card.getByText('Uncensored · qwen3 · Q4_K_M · 4.9 GB · Chat template')).toBeVisible()
  expect(card.getByText(/qwen-8b.gguf/)).toBeVisible()
  expect(api.load).not.toHaveBeenCalled()
})

test('library headings match the chat picker while Edit keeps the saved name', async () => {
  const user = userEvent.setup()
  const fullName = 'Qwen 3.5 35B A3B Uncensored HauhauCS Aggressive'
  const api = library([
    { ...model, name: 'Redstein Standard', redsteinStandard: true, fileName: 'gemma-4-12b-it-qat-q4_0.gguf',
      displayName: 'Gemma 4 12B', architecture: 'gemma4', quantization: 'Q4_0', size: 6_975_879_296 },
    { ...model, id: 'qwen', name: 'Redstein Uncensored', displayName: 'Qwen 3.5 9B Uncensored',
      category: 'uncensored', redsteinUncensored: true },
    { ...model, id: 'qwen35b', name: fullName, category: 'uncensored' },
    { ...model, id: 'nova', name: 'Nova', category: 'uncensored', fileName: 'Nova-Abliterated-Q4.gguf' },
  ])
  render(<LocalModelLibraryCard library={api} />)
  for (const name of ['Gemma 4 12B', 'Qwen 3.5 9B Uncensored', 'Nova Abliterated']) {
    const row = within(await screen.findByRole('region', { name }))
    expect(row.getByRole('heading', { name })).toBeVisible()
  }
  const qwen = within(screen.getByRole('region', { name: 'Qwen 3.5 9B Uncensored' }))
  await user.click(qwen.getByRole('button', { name: 'Edit' }))
  expect(qwen.getByLabelText('Display name')).toHaveValue('Redstein Uncensored')
  await user.click(qwen.getByRole('button', { name: 'Cancel' }))
  const largeQwen = within(screen.getByRole('region', { name: 'Qwen 3.5 35B A3B Uncensored' }))
  await user.click(largeQwen.getByRole('button', { name: 'Edit' }))
  expect(largeQwen.getByLabelText('Display name')).toHaveValue(fullName)
  expect(api.update).not.toHaveBeenCalled()
})

test('editing preserves the draft after a failed save and removal needs confirmation', async () => {
  const user = userEvent.setup()
  const api = library([model])
  api.update.mockRejectedValueOnce(new Error('private')).mockResolvedValueOnce({
    models: [{ ...model, name: 'Home', category: 'uncensored' }],
  })
  api.remove.mockResolvedValue({ models: [] })
  render(<LocalModelLibraryCard library={api} />)
  await user.click(await screen.findByRole('button', { name: 'Edit' }))
  const name = screen.getByLabelText('Display name')
  await user.clear(name)
  const save = screen.getByRole('button', { name: 'Save' })
  expect(save).toBeDisabled()
  await user.type(name, ' Home ')
  await user.selectOptions(screen.getByLabelText('Category'), 'uncensored')
  await user.click(save)
  expect(await screen.findByRole('alert')).not.toHaveTextContent('private')
  expect(name).toHaveValue(' Home ')
  await user.click(save)
  expect(api.update).toHaveBeenLastCalledWith(model.id, 'Home', 'uncensored')
  expect(screen.getByText('Home Uncensored')).toBeVisible()
  await user.click(screen.getByRole('button', { name: 'Remove' }))
  expect(screen.getByText(/file will stay on disk/)).toBeVisible()
  await user.click(screen.getByRole('button', { name: 'Cancel' }))
  expect(api.remove).not.toHaveBeenCalled()
  await user.click(screen.getByRole('button', { name: 'Remove' }))
  await user.click(screen.getByRole('button', { name: 'Remove from library' }))
  expect(api.remove.mock.calls).toEqual([[model.id]])
  expect(screen.queryByText('Home Uncensored')).toBeNull()
})

test('refresh detects file changes and relinking preserves the entry on cancellation or mismatch', async () => {
  const user = userEvent.setup()
  const api = library([{ ...model, status: 'changed' }])
  api.list.mockResolvedValueOnce({ models: [{ ...model, status: 'missing' }] })
  api.relink.mockResolvedValueOnce({ cancelled: true }).mockResolvedValueOnce({ error: 'Files differ.' })
    .mockResolvedValueOnce({ models: [model] })
  render(<LocalModelLibraryCard library={api} />)
  expect(await screen.findByText('File missing')).toBeVisible()
  expect(screen.queryByRole('button', { name: 'Load model' })).toBeNull()
  await user.click(screen.getByRole('button', { name: 'Refresh library' }))
  expect(screen.getByText('File changed')).toBeVisible()
  expect(screen.queryByRole('button', { name: 'Load model' })).toBeNull()
  await user.click(screen.getByRole('button', { name: 'Relink' }))
  const choose = screen.getByRole('button', { name: /Choose matching file/ })
  await user.click(choose)
  expect(screen.queryByRole('alert')).toBeNull()
  await user.click(choose)
  expect(screen.getByRole('alert')).toHaveTextContent('Files differ.')
  expect(screen.getByText('File changed')).toBeVisible()
  await user.click(choose)
  expect(api.relink).toHaveBeenLastCalledWith(model.id)
  expect(screen.getByText('File available')).toBeVisible()
  expect(screen.queryByRole('alert')).toBeNull()
})

test.each([
  ['standard', 'cpu', 'CPU'],
  ['uncensored', 'cuda', 'NVIDIA CUDA'],
] as const)('vision is opt-in for each manual %s load and only confirmed by the running server', async (category, backend, label) => {
  const user = userEvent.setup()
  const api = library([{ ...model, category, visionSupported: true }])
  api.load.mockResolvedValueOnce({ phase: 'idle', id: model.id, error: 'The vision projector is missing. Finish setup in Local settings.' })
    .mockResolvedValueOnce({ phase: 'ready', id: model.id, backend, vision: true, contextSize: 4096 })
    .mockResolvedValueOnce({ phase: 'ready', id: model.id, backend })
  api.unload.mockResolvedValue({ phase: 'idle' })
  render(<LocalModelLibraryCard library={api} />)
  const button = (name: string) => screen.getByRole('button', { name })
  const option = () => screen.getByRole('checkbox', { name: 'Load with vision' })
  await user.click(await screen.findByRole('button', { name: 'Load model' }))
  expect(option()).not.toBeChecked()
  expect(option()).toHaveAccessibleDescription(/included in the model download/)
  await user.click(option())
  expect(api.load).not.toHaveBeenCalled()
  await user.click(button('Load on ' + label))
  expect(screen.getByRole('alert')).toHaveTextContent(/projector is missing/i)
  expect(api.load).toHaveBeenCalledExactlyOnceWith(model.id, backend, true)
  await user.click(button('Retry load'))
  expect(option()).not.toBeChecked()
  await user.click(option())
  await user.click(button('Load on ' + label))
  expect(screen.getByRole('status')).toHaveTextContent('Vision is active.')
  expect(screen.getByText('Context window · 4,096 tokens')).toBeVisible()
  await user.click(button('Unload'))
  await user.click(button('Load model'))
  expect(option()).not.toBeChecked()
  await user.click(button('Load on ' + label))
  expect(api.load).toHaveBeenLastCalledWith(model.id, backend)
  expect(screen.getByRole('status')).not.toHaveTextContent(/vision/i)
})

test('automatic loading waits for placement and shows the confirmed split until unloading starts', async () => {
  const user = userEvent.setup()
  const api = library([{ ...model, category: 'uncensored', redsteinUncensored: true, visionSupported: true }])
  const gib = 2 ** 30
  let finish!: (result: RuntimeStatus) => void
  let stop!: (result: RuntimeStatus) => void
  api.load.mockImplementationOnce(() => new Promise(resolve => { finish = resolve }))
  api.unload.mockImplementationOnce(() => new Promise(resolve => { stop = resolve }))
  render(<LocalModelLibraryCard library={api} />)
  await user.click(await screen.findByRole('button', { name: 'Load model' }))
  await user.click(screen.getByRole('checkbox', { name: 'Load with vision' }))
  await user.click(screen.getByRole('button', { name: 'Load automatically' }))
  expect(api.load).toHaveBeenCalledExactlyOnceWith(model.id, 'auto', true)
  expect(screen.getByRole('status')).toHaveTextContent('Checking available memory')
  expect(screen.getByRole('status')).not.toHaveTextContent(/CPU|CUDA/)
  expect(screen.queryByText(/Automatic split/)).toBeNull()
  await act(async () => finish({
    phase: 'ready', id: model.id, backend: 'cuda', vision: true, contextSize: 4096,
    split: { gpuLayers: 18, totalLayers: 33 },
    memory: { freeRam: 9 * gib, requiredRam: 8 * gib, freeVram: 8 * gib, requiredVram: 7 * gib },
  }))
  expect(screen.getByRole('status')).toHaveTextContent('Loaded on CPU + NVIDIA CUDA. Local chat check passed. Vision is active.')
  expect(screen.getByText('Automatic split · GPU layers 18 · CPU layers 15')).toBeVisible()
  expect(screen.getByText('Context window · 4,096 tokens')).toBeVisible()
  expect(screen.getByText(/RAM at load time/)).toHaveTextContent('9.0 GiB free · 8.0 GiB estimated need')
  expect(screen.getByText(/VRAM at load time/)).toHaveTextContent('8.0 GiB free · 7.0 GiB estimated need')
  await user.click(screen.getByRole('button', { name: 'Unload' }))
  expect(screen.queryByText(/Automatic split/)).toBeNull()
  await act(async () => stop({ phase: 'idle' }))
  expect(screen.queryByText(/Automatic split/)).toBeNull()
})

test('automatic loading without vision keeps the ordinary CUDA label when the full model fits', async () => {
  const user = userEvent.setup()
  const api = library([model])
  api.load.mockResolvedValueOnce({ phase: 'ready', id: model.id, backend: 'cuda' })
  render(<LocalModelLibraryCard library={api} />)
  await user.click(await screen.findByRole('button', { name: 'Load model' }))
  await user.click(screen.getByRole('button', { name: 'Load automatically' }))
  expect(api.load).toHaveBeenCalledExactlyOnceWith(model.id, 'auto')
  expect(screen.getByRole('status')).toHaveTextContent('Loaded on NVIDIA CUDA. Local chat check passed.')
  expect(screen.queryByText(/Automatic split/)).toBeNull()
})

test('explicit CUDA selection explains memory failure and allows a manual CPU retry', async () => {
  const user = userEvent.setup()
  const api = library([model])
  const gib = 2 ** 30
  api.load.mockResolvedValueOnce({
    phase: 'idle', id: model.id, backend: 'cuda', error: 'Not enough VRAM. Try CPU.',
    memory: { freeRam: 12 * gib, requiredRam: 8 * gib, freeVram: 3 * gib, requiredVram: 6 * gib },
  }).mockResolvedValueOnce({ phase: 'ready', id: model.id, backend: 'cpu' })
  api.unload.mockResolvedValue({ phase: 'idle' })
  render(<LocalModelLibraryCard library={api} />)
  await user.click(await screen.findByRole('button', { name: 'Load model' }))
  expect(screen.getByText(/short local chat test with a sample prompt/)).toBeVisible()
  expect(screen.queryByRole('checkbox', { name: 'Load with vision' })).toBeNull()
  await user.click(screen.getByRole('button', { name: 'Cancel' }))
  expect(api.load).not.toHaveBeenCalled()
  await user.click(screen.getByRole('button', { name: 'Load model' }))
  await user.click(screen.getByRole('button', { name: 'Load on NVIDIA CUDA' }))
  expect(api.load.mock.calls).toEqual([[model.id, 'cuda']])
  expect(screen.getByRole('alert')).toHaveTextContent('Not enough VRAM')
  expect(screen.getByText(/RAM at load time/)).toHaveTextContent('12.0 GiB free · 8.0 GiB estimated need')
  expect(screen.getByText(/VRAM at load time/)).toHaveTextContent('3.0 GiB free · 6.0 GiB estimated need')
  await user.click(screen.getByRole('button', { name: 'Retry load' }))
  await user.click(screen.getByRole('button', { name: 'Load on CPU' }))
  expect(api.load.mock.calls).toEqual([[model.id, 'cuda'], [model.id, 'cpu']])
  expect(screen.getByRole('status')).toHaveTextContent('Loaded on CPU. Local chat check passed.')
  expect(screen.queryByText(/Context window/)).toBeNull()
  expect(screen.queryByRole('alert')).toBeNull()
  expect(screen.getByRole('button', { name: 'Remove' })).toBeDisabled()
  await user.click(screen.getByRole('button', { name: 'Unload' }))
  expect(api.unload).toHaveBeenCalledOnce()
  expect(screen.getByRole('button', { name: 'Load model' })).toBeEnabled()
})

test('cancels startup, waits for cleanup and ignores late load results', async () => {
  const user = userEvent.setup()
  const api = library([model, { ...model, id: 'other', name: 'Other' }])
  let finish!: (result: RuntimeStatus) => void
  let stop!: (result: RuntimeStatus) => void
  api.load.mockImplementation(() => new Promise(resolve => { finish = resolve }))
  api.unload.mockImplementation(() => new Promise(resolve => { stop = resolve }))
  render(<LocalModelLibraryCard library={api} />)
  const row = within(await screen.findByRole('region', { name: 'Qwen' }))
  await user.click(row.getByRole('button', { name: 'Load model' }))
  await user.click(row.getByRole('button', { name: 'Load on CPU' }))
  expect(row.getByRole('status')).toHaveTextContent(/loading on CPU/)
  for (const button of screen.getAllByRole('button', { name: 'Load model' })) expect(button).toBeDisabled()
  await user.click(row.getByRole('button', { name: 'Cancel load' }))
  expect(row.getByRole('status')).toHaveTextContent('Unloading')
  expect(screen.getByRole('button', { name: 'Add GGUF' })).toBeDisabled()
  await act(async () => stop({ phase: 'idle' }))
  await act(async () => finish({ phase: 'ready', id: model.id, backend: 'cpu' }))
  expect(screen.queryByRole('button', { name: 'Unload' })).toBeNull()
  expect(row.getByRole('button', { name: 'Load model' })).toBeEnabled()
})

test('recovers a loaded model on remount and reports unexpected exit without restarting', async () => {
  const api = library([model])
  api.runtimeStatus.mockResolvedValueOnce({ phase: 'ready', id: model.id, backend: 'cuda' })
    .mockResolvedValueOnce({ phase: 'idle', id: model.id, error: 'The model stopped unexpectedly.' })
  render(<LocalModelLibraryCard library={api} />)
  expect(await screen.findByText(/Loaded on NVIDIA CUDA/)).toBeVisible()
  expect(await screen.findByRole('alert', {}, { timeout: 3000 })).toHaveTextContent('stopped unexpectedly')
  expect(screen.getByRole('button', { name: 'Retry load' })).toBeEnabled()
  expect(api.load).not.toHaveBeenCalled()
})
