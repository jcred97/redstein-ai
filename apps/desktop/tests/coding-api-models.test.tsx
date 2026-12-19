import { act, fireEvent, render, screen } from '@testing-library/react'
import { expect, test, vi } from 'vitest'
import { CodingApiProvider, useCodingApiModels } from '../src/chat/models/useCodingApiModels'

function Picker() {
  const { list, loading, error, loadModels } = useCodingApiModels()
  return <>
    <span>{loading ? 'Loading' : error || list?.models.join(', ')}</span>
    <button onClick={() => void loadModels(true)}>Refresh</button>
  </>
}

function setup() {
  const listeners = new Set<() => void>()
  vi.stubGlobal('onOpenAIModelsChanged', (callback: () => void) => {
    listeners.add(callback)
    return () => listeners.delete(callback)
  })
  const status = vi.fn().mockResolvedValue({ suffix: 'test' })
  const list = vi.fn().mockResolvedValue({ models: ['First'] })
  vi.stubGlobal('openAISettings', { status })
  vi.stubGlobal('listOpenAIModels', list)
  return { list, status, changed: () => act(async () => { listeners.forEach(listener => listener()) }) }
}

test('API models load at startup before a picker opens and survive remounts until refreshed', async () => {
  const { list } = setup()
  const view = render(<CodingApiProvider>{null}</CodingApiProvider>)
  await act(async () => {})
  expect(list).toHaveBeenCalledExactlyOnceWith(false)
  for (const id of ['draft', 'other']) {
    view.rerender(<CodingApiProvider><Picker key={id} /></CodingApiProvider>)
    expect(screen.getByText('First')).toBeVisible()
  }
  expect(list).toHaveBeenCalledOnce()
  list.mockResolvedValue({ models: ['Second'] })
  fireEvent.click(screen.getByText('Refresh'))
  expect(await screen.findByText('Second')).toBeVisible()
  expect(list).toHaveBeenLastCalledWith(true)
})

test('disconnection clears the old API list and ignores late results after a new key is saved', async () => {
  const { list, status, changed } = setup()
  let finish!: () => void
  list.mockImplementationOnce(() => new Promise(resolve => {
    finish = () => resolve({ models: ['Old'] })
  }))
  render(<CodingApiProvider><Picker /></CodingApiProvider>)
  await act(async () => {})
  status.mockResolvedValue({ suffix: null })
  await changed()
  expect(screen.getByText(/Connect your OpenAI API key/)).toBeVisible()
  expect(list).toHaveBeenCalledOnce()
  status.mockResolvedValue({ suffix: 'next' })
  await changed()
  await act(async () => finish())
  expect(screen.getByText('First')).toBeVisible()
  expect(list).toHaveBeenCalledTimes(2)
  status.mockResolvedValue({ suffix: null })
  await changed()
  expect(screen.queryByText('First')).toBeNull()
})

test('API errors persist across picker opens until a manual retry', async () => {
  const { list } = setup()
  list.mockResolvedValueOnce({ error: 'Offline' })
  const view = render(<CodingApiProvider><Picker /></CodingApiProvider>)
  await screen.findByText('Offline')
  view.rerender(<CodingApiProvider><Picker key="another" /></CodingApiProvider>)
  expect(screen.getByText('Offline')).toBeVisible()
  expect(list).toHaveBeenCalledOnce()
  fireEvent.click(screen.getByText('Refresh'))
  expect(await screen.findByText('First')).toBeVisible()
})
