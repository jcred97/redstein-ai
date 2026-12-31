import { act, fireEvent, render, screen } from '@testing-library/react'
import { expect, test, vi } from 'vitest'
import { CodingApiProvider, useCodingApiModels } from '../src/chat/models/useCodingApiModels'
import { setupDesktop } from './desktop'

function Picker() {
  const { list, loading, error, loadModels } = useCodingApiModels()
  return <>
    <span>{loading ? 'Loading' : error || list?.models.join(', ')}</span>
    <button onClick={() => void loadModels(true)}>Refresh</button>
  </>
}

function setupConnection() {
  const listeners = new Set<() => void>()
  vi.stubGlobal('onOpenAIModelsChanged', (callback: () => void) => {
    listeners.add(callback)
    return () => listeners.delete(callback)
  })
  const status = vi.fn().mockResolvedValue({ suffix: 'test' })
  vi.stubGlobal('openAISettings', { status })
  return { status, changed: () => act(async () => { listeners.forEach(listener => listener()) }) }
}

function setup() {
  const list = vi.fn().mockResolvedValue({ models: ['First'] })
  vi.stubGlobal('listOpenAIModels', list)
  return { list, ...setupConnection() }
}

function button(name: string | RegExp) {
  return screen.getByRole('button', { name })
}

test('disconnect clears both API pickers even when an earlier refresh finishes late', async () => {
  const { status, changed } = setupConnection()
  const { user, bridge, codingProjects } = setupDesktop()
  codingProjects.set('app', 'Desktop')
  await user.click(button('Coding'))
  await user.click(button('Desktop'))
  await user.click(button('Select model'))
  await user.click(button('API'))
  await user.click(button('GPT-6.2 Astra'))
  await user.type(screen.getByRole('textbox', { name: 'Coding message' }), 'Draft')
  expect(button('Send message')).toBeEnabled()
  await user.click(button('Ask Redstein'))
  await user.click(await screen.findByRole('button', { name: /current model GPT-6.2 Sol/ }))
  let finish!: () => void
  bridge.listOpenAIModels.mockImplementationOnce(() => new Promise(resolve => {
    finish = () => resolve({ models: ['gpt-6-luna'], reasoning_efforts: {} })
  }))
  await user.click(button('Refresh'))
  status.mockResolvedValue({ suffix: null })
  await changed()
  await act(async () => finish())
  expect(screen.getByText(/Connect your OpenAI API key/)).toBeVisible()
  expect(screen.queryByRole('button', { name: /GPT-6/ })).toBeNull()
  await user.click(button('Coding'))
  expect(button('Send message')).toBeDisabled()
  expect(screen.getByRole('textbox', { name: 'Coding message' })).toHaveValue('Draft')
  await user.click(button('Select model'))
  expect(screen.getByText(/Connect your OpenAI API key/)).toBeVisible()
  expect(screen.queryByRole('button', { name: /GPT-6/ })).toBeNull()
  expect(bridge.listOpenAIModels.mock.calls).toEqual([[false], [true]])
})

test('Coding can retry a failed Ask refresh and update Ask without another lookup', async () => {
  const { user, bridge, codingProjects } = setupDesktop()
  codingProjects.set('app', 'Desktop')
  await user.click(await screen.findByRole('button', { name: /current model GPT-6.2 Sol/ }))
  bridge.listOpenAIModels
    .mockResolvedValueOnce({ error: 'Catalog offline' })
    .mockResolvedValueOnce({ models: ['gpt-6-mini'], reasoning_efforts: {} })
  await user.click(button('Refresh'))
  expect(await screen.findByText('Catalog offline')).toBeVisible()
  await user.click(button('Coding'))
  await user.click(button('Desktop'))
  await user.click(button('Select model'))
  await user.click(button('API'))
  expect(screen.getByText('Catalog offline')).toBeVisible()
  expect(bridge.listOpenAIModels).toHaveBeenCalledTimes(2)
  await user.click(button('Retry'))
  expect(await screen.findByRole('button', { name: 'GPT-6 Mini' })).toBeEnabled()
  await user.click(button('Ask Redstein'))
  await user.click(button('Select model'))
  await user.click(button('API'))
  expect(button('GPT-6 Mini')).toBeEnabled()
  expect(bridge.listOpenAIModels.mock.calls).toEqual([[false], [true], [true]])
})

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
