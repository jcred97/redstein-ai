import { act, render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { expect, test, vi } from 'vitest'
import type { LibraryResult, LocalModel, LocalModelLibrary, RuntimeStatus } from '../src/bridge/localModels'
import { LocalModelLibraryCard } from '../src/settings/providers/LocalModelLibraryCard'
import { setupDesktop } from './desktop'

const model: LocalModel = {
  id: 'model-1', name: 'Llama', fileName: 'llama-8b.gguf', size: 4_900_000_000, architecture: 'llama',
  quantization: 'Q4_K_M', hasChatTemplate: true, category: 'standard', status: 'available',
}

function library(models: LocalModel[] = []) {
  return {
    list: vi.fn<LocalModelLibrary['list']>().mockResolvedValue({ models }),
    runtimeStatus: vi.fn<LocalModelLibrary['runtimeStatus']>().mockResolvedValue({ phase: 'idle' }),
    load: vi.fn<LocalModelLibrary['load']>(),
    unload: vi.fn<LocalModelLibrary['unload']>(),
    add: vi.fn<LocalModelLibrary['add']>(),
    update: vi.fn<LocalModelLibrary['update']>(),
    remove: vi.fn<LocalModelLibrary['remove']>(),
    relink: vi.fn<LocalModelLibrary['relink']>(),
  }
}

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
  expect(card.getByText('Llama Uncensored')).toBeVisible()
  expect(card.getByText('Uncensored · llama · Q4_K_M · 4.9 GB · Chat template')).toBeVisible()
  expect(card.getByText(/llama-8b.gguf/)).toBeVisible()
  expect(api.load).not.toHaveBeenCalled()
})

test('library headings match the chat picker while Edit keeps the saved name', async () => {
  const user = userEvent.setup()
  const fullName = 'Qwen 3.5 35B A3B Uncensored HauhauCS Aggressive'
  const api = library([
    { ...model, name: 'Redstein Standard', redsteinStandard: true },
    { ...model, id: 'qwen', name: 'Redstein Uncensored', category: 'uncensored', redsteinUncensored: true },
    { ...model, id: 'qwen35b', name: fullName, category: 'uncensored' },
    { ...model, id: 'nova', name: 'Nova', category: 'uncensored', fileName: 'Nova-Abliterated-Q4.gguf' },
  ])
  render(<LocalModelLibraryCard library={api} />)
  for (const name of ['Llama 3.1 8B', 'Qwen 3.5 9B Uncensored', 'Nova Abliterated']) {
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

test('requires explicit backend selection, explains memory failure and allows a manual CPU retry', async () => {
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
  const row = within(await screen.findByRole('region', { name: 'Llama' }))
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
