import { act, render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { expect, test, vi } from 'vitest'
import type { LibraryResult, LocalModel, LocalModelLibrary, OllamaCandidate, RuntimeStatus } from '../src/bridge/localModels'
import { LocalModelLibraryCard } from '../src/settings/providers/LocalModelLibraryCard'
import { setupDesktop } from './desktop'

const model: LocalModel = {
  id: 'model-1', name: 'Llama', fileName: 'llama-8b.gguf', size: 4_900_000_000, architecture: 'llama',
  quantization: 'Q4_K_M', hasChatTemplate: true, category: 'standard', status: 'available',
}

const candidate: OllamaCandidate = {
  id: 'candidate-1', name: 'llama:8b', architecture: 'llama', quantization: 'Q4_K_M',
  size: 4_900_000_000, hasChatTemplate: true,
}

function library(models: LocalModel[] = []) {
  return {
    list: vi.fn<LocalModelLibrary['list']>().mockResolvedValue({ models }),
    runtimeStatus: vi.fn<LocalModelLibrary['runtimeStatus']>().mockResolvedValue({ phase: 'idle' }),
    load: vi.fn<LocalModelLibrary['load']>(),
    unload: vi.fn<LocalModelLibrary['unload']>(),
    discoverOllama: vi.fn<LocalModelLibrary['discoverOllama']>(),
    addOllama: vi.fn<LocalModelLibrary['addOllama']>(),
    copyToRedstein: vi.fn<LocalModelLibrary['copyToRedstein']>(),
    cancelCopy: vi.fn<LocalModelLibrary['cancelCopy']>().mockResolvedValue(undefined),
    onCopyProgress: vi.fn<LocalModelLibrary['onCopyProgress']>(() => vi.fn()),
    add: vi.fn<LocalModelLibrary['add']>(),
    update: vi.fn<LocalModelLibrary['update']>(),
    remove: vi.fn<LocalModelLibrary['remove']>(),
    relink: vi.fn<LocalModelLibrary['relink']>(),
  }
}

test('registers a GGUF by category and waits for verification even when Ollama is unavailable', async () => {
  const api = library()
  let finish!: (result: LibraryResult) => void
  api.add.mockImplementation(() => new Promise(resolve => { finish = resolve }))
  vi.stubGlobal('openAISettings', { status: async () => ({ suffix: null }) })
  vi.stubGlobal('chatGPTSignIn', { account: async () => null })
  vi.stubGlobal('localModelLibrary', api)
  const ollama = vi.fn().mockResolvedValue({ error: 'Ollama offline' })
  vi.stubGlobal('listOllamaModels', ollama)
  const { user, bridge } = setupDesktop()
  await user.click(screen.getByRole('button', { name: 'JR profile and settings' }))
  await user.click(screen.getByRole('button', { name: 'Settings' }))
  expect(api.list).not.toHaveBeenCalled()
  await user.click(screen.getByRole('button', { name: 'Local' }))
  expect(await screen.findByText('Ollama offline')).toBeVisible()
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
  expect(card.getByText('Llama')).toBeVisible()
  expect(card.getByText('Uncensored · llama · Q4_K_M · 4.9 GB · Chat template')).toBeVisible()
  expect(card.getByText(/llama-8b.gguf/)).toBeVisible()
  expect(ollama).toHaveBeenCalledTimes(1)
  expect(api.discoverOllama).not.toHaveBeenCalled()
  expect(api.load).not.toHaveBeenCalled()
  expect(bridge.askOllama).not.toHaveBeenCalled()
})

test('reviews Ollama files on demand and verifies only the chosen model with an explicit category', async () => {
  const user = userEvent.setup()
  const api = library()
  const second = { ...candidate, id: 'candidate-2', name: 'qwen:latest', architecture: 'qwen', hasChatTemplate: false }
  api.discoverOllama.mockResolvedValue({ candidates: [candidate, second] })
  let finish!: (result: LibraryResult) => void
  api.addOllama.mockImplementation(() => new Promise(resolve => { finish = resolve }))
  render(<LocalModelLibraryCard library={api} />)
  const discover = await screen.findByRole('button', { name: 'Discover Ollama models' })
  expect(api.discoverOllama).not.toHaveBeenCalled()
  await user.click(discover)
  expect(screen.getByText(/If Ollama deletes the linked file/)).toBeVisible()
  const select = screen.getByLabelText('Ollama model')
  expect(select).toHaveValue('')
  await user.selectOptions(select, candidate.id)
  expect(screen.getByText('llama · Q4_K_M · 4.9 GB · Chat template')).toBeVisible()
  await user.selectOptions(screen.getByLabelText('Category'), 'standard')
  await user.selectOptions(select, second.id)
  expect(screen.getByText('qwen · Q4_K_M · 4.9 GB · No chat template')).toBeVisible()
  const add = screen.getByRole('button', { name: 'Add to library' })
  expect(add).toBeDisabled()
  await user.selectOptions(screen.getByLabelText('Category'), 'uncensored')
  expect(api.addOllama).not.toHaveBeenCalled()
  await user.click(add)
  expect(api.addOllama.mock.calls).toEqual([[second.id, 'uncensored']])
  expect(screen.getByRole('status')).toHaveTextContent('SHA-256')
  expect(select).toBeDisabled()
  for (const button of screen.getAllByRole('button')) expect(button).toBeDisabled()
  await act(async () => finish({ models: [{ ...model, ...second, id: 'registered', category: 'uncensored',
    fileName: 'Ollama model file' }] }))
  expect(screen.getByRole('heading', { name: second.name })).toBeVisible()
  expect(screen.getByText(/Ollama model file/)).toBeVisible()
  expect(discover).toBeEnabled()
  expect(api.add).not.toHaveBeenCalled()
})

test('handles empty discovery, cancellation and stale Ollama files without losing library entries', async () => {
  const user = userEvent.setup()
  const api = library([model])
  api.discoverOllama.mockRejectedValueOnce(new Error('private')).mockResolvedValueOnce({ candidates: [] })
    .mockResolvedValue({ candidates: [candidate] })
  api.addOllama.mockResolvedValue({ error: 'File changed. Discover again.' })
  render(<LocalModelLibraryCard library={api} />)
  const discover = await screen.findByRole('button', { name: 'Discover Ollama models' })
  await user.click(discover)
  expect(screen.getByRole('alert')).not.toHaveTextContent('private')
  await user.click(discover)
  expect(screen.getByRole('status')).toHaveTextContent('No new supported Ollama model files found.')
  await user.click(screen.getByRole('button', { name: 'Close' }))
  await user.click(discover)
  await user.selectOptions(screen.getByLabelText('Ollama model'), candidate.id)
  await user.click(screen.getByRole('button', { name: 'Cancel' }))
  expect(api.addOllama).not.toHaveBeenCalled()
  await user.click(discover)
  await user.selectOptions(screen.getByLabelText('Ollama model'), candidate.id)
  await user.selectOptions(screen.getByLabelText('Category'), 'standard')
  await user.click(screen.getByRole('button', { name: 'Add to library' }))
  expect(screen.getByRole('alert')).toHaveTextContent('File changed.')
  await user.click(screen.getByRole('button', { name: 'Cancel' }))
  expect(screen.queryByRole('alert')).toBeNull()
  expect(discover).toBeEnabled()
  expect(screen.getByText('Llama')).toBeVisible()
})

const linked: LocalModel = { ...model, fileName: 'Ollama model file', storage: 'ollama' }
const button = (name: string | RegExp) => screen.getByRole('button', { name })

test('only available Ollama links offer a copy and a verified copy replaces the link in place', async () => {
  const user = userEvent.setup()
  const api = library([linked, { ...model, id: 'external', name: 'External' },
    { ...linked, id: 'missing', name: 'Missing', status: 'missing' },
    { ...linked, id: 'changed', name: 'Changed', status: 'changed' }])
  const unsubscribe = vi.fn()
  api.onCopyProgress.mockReturnValue(unsubscribe)
  let finish!: (result: LibraryResult) => void
  api.copyToRedstein.mockImplementation(() => new Promise(resolve => { finish = resolve }))
  render(<LocalModelLibraryCard library={api} />)
  await user.click(await screen.findByRole('button', { name: 'Copy to Redstein' }))
  expect(screen.getByText(/separate GGUF file/)).toHaveTextContent('4.6 GiB')
  expect(screen.getByText(/Ollama keeps its original file/)).toHaveTextContent('leaves both files on disk')
  await user.click(button('Cancel'))
  expect(api.copyToRedstein).not.toHaveBeenCalled()
  expect(api.cancelCopy).not.toHaveBeenCalled()
  await user.click(button('Copy to Redstein'))
  await user.click(button(/Choose folder/))
  const [id, requestId] = api.copyToRedstein.mock.calls[0]
  expect(id).toBe(linked.id)
  expect(requestId).toMatch(/^[a-f0-9-]{36}$/)
  const notify = api.onCopyProgress.mock.calls.at(-1)![0]
  act(() => notify({ requestId: 'stale', percent: 99 }))
  expect(screen.getByRole('progressbar')).not.toHaveAttribute('value')
  act(() => notify({ requestId, percent: 64 }))
  expect(screen.getByRole('progressbar')).toHaveAttribute('value', '64')
  expect(screen.getByRole('status')).toHaveTextContent('64%')
  expect(screen.getByText(/Leaving Local settings cancels/)).toBeVisible()
  for (const item of screen.getAllByRole('button')) {
    if (item.textContent !== 'Cancel copy') expect(item).toBeDisabled()
  }
  act(() => notify({ requestId, percent: 100 }))
  expect(button('Cancel copy')).toBeDisabled()
  await act(async () => finish({ models: [model] }))
  expect(screen.getByRole('status')).toHaveTextContent('Copy verified')
  expect(screen.queryByRole('button', { name: 'Copy to Redstein' })).toBeNull()
  expect(screen.getByText(/llama-8b.gguf/)).toBeVisible()
  expect(button('Load model')).toBeEnabled()
  expect(unsubscribe).toHaveBeenCalledTimes(2)
  expect(api.cancelCopy).not.toHaveBeenCalled()
  expect(api.load).not.toHaveBeenCalled()
})

test('copy cancellation waits for cleanup and an unmount cancels only the active request', async () => {
  const user = userEvent.setup()
  const api = library([linked])
  let finish!: (result: LibraryResult) => void
  api.copyToRedstein.mockImplementation(() => new Promise(resolve => { finish = resolve }))
  const view = render(<LocalModelLibraryCard library={api} />)
  await user.click(await screen.findByRole('button', { name: 'Copy to Redstein' }))
  await user.click(button(/Choose folder/))
  const first = api.copyToRedstein.mock.calls[0][1]
  await user.click(button('Cancel copy'))
  expect(api.cancelCopy.mock.calls).toEqual([[first]])
  expect(screen.getByRole('status')).toHaveTextContent('Cancelling')
  expect(button('Cancel copy')).toBeDisabled()
  expect(button('Add GGUF')).toBeDisabled()
  await act(async () => finish({ cancelled: true }))
  expect(screen.getByRole('status')).toHaveTextContent('Copy cancelled')
  expect(screen.getByText(/Ollama model file/)).toBeVisible()
  await user.click(button('Copy to Redstein'))
  await user.click(button(/Choose folder/))
  const second = api.copyToRedstein.mock.calls[1][1]
  expect(second).not.toBe(first)
  view.unmount()
  expect(api.cancelCopy.mock.calls).toEqual([[first], [second]])
  await act(async () => finish({ cancelled: true }))
})

test('loaded models disable copying and a failed copy leaves the original link available', async () => {
  const user = userEvent.setup()
  const api = library([linked])
  api.runtimeStatus.mockResolvedValue({ phase: 'ready', backend: 'cuda', id: linked.id })
  api.unload.mockResolvedValue({ phase: 'idle' })
  api.copyToRedstein.mockResolvedValueOnce({ error: 'Not enough disk space.' })
    .mockRejectedValueOnce(new Error('private file location'))
  render(<LocalModelLibraryCard library={api} />)
  expect(await screen.findByRole('button', { name: 'Copy to Redstein' })).toBeDisabled()
  await user.click(button('Unload'))
  await user.click(button('Copy to Redstein'))
  await user.click(button(/Choose folder/))
  expect(screen.getByRole('alert')).toHaveTextContent('Not enough disk space.')
  await user.click(button(/Choose folder/))
  expect(screen.getByRole('alert')).not.toHaveTextContent('private')
  await user.click(button('Cancel'))
  expect(button('Copy to Redstein')).toBeEnabled()
  expect(screen.getByText(/Ollama model file/)).toBeVisible()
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
  expect(screen.getByText('Home')).toBeVisible()
  await user.click(screen.getByRole('button', { name: 'Remove' }))
  expect(screen.getByText(/file will stay on disk/)).toBeVisible()
  await user.click(screen.getByRole('button', { name: 'Cancel' }))
  expect(api.remove).not.toHaveBeenCalled()
  await user.click(screen.getByRole('button', { name: 'Remove' }))
  await user.click(screen.getByRole('button', { name: 'Remove from library' }))
  expect(api.remove.mock.calls).toEqual([[model.id]])
  expect(screen.queryByText('Home')).toBeNull()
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
