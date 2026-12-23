import { act, render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { expect, test, vi } from 'vitest'
import type { LibraryResult, LocalModel, LocalModelLibrary } from '../src/bridge/localModels'
import { LocalModelLibraryCard } from '../src/settings/providers/LocalModelLibraryCard'
import { setupDesktop } from './desktop'

const model: LocalModel = {
  id: 'model-1', name: 'Llama', fileName: 'llama-8b.gguf', size: 4_900_000_000, architecture: 'llama',
  quantization: 'Q4_K_M', hasChatTemplate: true, category: 'standard', status: 'available',
}

function library(models: LocalModel[] = []) {
  return {
    list: vi.fn<LocalModelLibrary['list']>().mockResolvedValue({ models }),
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
  expect(bridge.askOllama).not.toHaveBeenCalled()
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
  await user.click(screen.getByRole('button', { name: 'Refresh library' }))
  expect(screen.getByText('File changed')).toBeVisible()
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
