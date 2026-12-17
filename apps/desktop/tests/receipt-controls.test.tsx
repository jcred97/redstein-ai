import { useState } from 'react'
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { expect, test, vi } from 'vitest'
import { ReceiptScannerControls } from '../src/finance/receipts/ReceiptScannerControls'

const method = () => screen.getByLabelText('Scanning method')
const model = () => screen.getByLabelText('Receipt model')
const scan = () => screen.getByRole('button', { name: 'Scan with OpenAI' })
const choose = (field: HTMLElement, value: string) => fireEvent.change(field, { target: { value } })

function setup(suffix: string | null = '1234') {
  const status = vi.fn().mockResolvedValue({ suffix })
  const list = vi.fn().mockResolvedValue({ models: ['gpt-6.3-astra', 'gpt-6-luna'] })
  const onScan = vi.fn().mockResolvedValue(true)
  let changed: () => void
  vi.stubGlobal('openAISettings', { status })
  vi.stubGlobal('listReceiptModels', list)
  vi.stubGlobal('onOpenAIModelsChanged', (callback: () => void) => {
    changed = callback
    return () => {}
  })
  function Controls({ hasImage = true, busy = false }) {
    const [method, setMethod] = useState<'loading' | 'local' | 'openai'>('loading')
    return <ReceiptScannerControls method={method} onMethod={setMethod} hasImage={hasImage} busy={busy} onScan={onScan} />
  }
  return { status, list, onScan, changed: () => act(async () => { changed() }), Controls }
}

test('configured OpenAI is the default and only explicit scans remember a successful model independently of chat', async () => {
  const { Controls, onScan } = setup()
  localStorage.setItem('openai.chatModel', 'chat-only')
  const view = render(<Controls hasImage={false} />)
  await waitFor(() => expect(model()).toHaveValue('gpt-6-luna'))
  expect(method()).toHaveValue('openai')
  expect(scan()).toBeDisabled()
  expect(scan()).toHaveAccessibleDescription(/sends this image to OpenAI.*charges/)
  expect(localStorage.getItem('finance.receiptMethod')).toBeNull()
  view.rerender(<Controls />)
  choose(model(), 'gpt-6.3-astra')
  expect(onScan).not.toHaveBeenCalled()
  onScan.mockResolvedValueOnce(false)
  await act(async () => { fireEvent.click(scan()) })
  expect(onScan).toHaveBeenCalledWith('gpt-6.3-astra')
  expect(localStorage.getItem('openai.receiptModel')).toBeNull()
  await act(async () => { fireEvent.click(scan()) })
  expect(localStorage.getItem('openai.chatModel')).toBe('chat-only')
  view.unmount()
  render(<Controls />)
  await waitFor(() => expect(model()).toHaveValue('gpt-6.3-astra'))
})

test('switching methods keeps the selected chat-style label and only refreshes on request', async () => {
  const { Controls, list } = setup()
  render(<Controls />)
  await waitFor(() => expect(model()).toHaveDisplayValue('GPT-6 Luna'))
  expect(list).toHaveBeenCalledWith(false)
  choose(model(), 'gpt-6.3-astra')
  choose(method(), 'local')
  choose(method(), 'openai')
  expect(model()).toHaveDisplayValue('GPT-6.3 Astra')
  expect(model()).toBeEnabled()
  expect(list).toHaveBeenCalledOnce()
  list.mockResolvedValue({ models: ['gpt-6.3-astra', 'gpt-6.2-sol'] })
  fireEvent.click(screen.getByRole('button', { name: 'Refresh models' }))
  expect(await screen.findByRole('option', { name: 'GPT-6.2 Sol' })).toBeInTheDocument()
  expect(list).toHaveBeenLastCalledWith(true)
  expect(model()).toHaveValue('gpt-6.3-astra')
})

test('local OCR remains available on model errors and its explicit selection survives reopening', async () => {
  const { Controls, list } = setup()
  list.mockResolvedValueOnce({ error: 'Offline' })
  const view = render(<Controls />)
  expect(await screen.findByRole('alert')).toHaveTextContent('Offline')
  expect(scan()).toBeDisabled()
  fireEvent.click(screen.getByRole('button', { name: 'Refresh models' }))
  await waitFor(() => expect(model()).toHaveValue('gpt-6-luna'))
  choose(method(), 'local')
  view.unmount()
  render(<Controls />)
  await waitFor(() => expect(method()).toHaveValue('local'))
  expect(list).toHaveBeenCalledTimes(2)
  choose(method(), 'openai')
  await waitFor(() => expect(scan()).toBeEnabled())
  expect(localStorage.getItem('finance.receiptMethod')).toBe('openai')
})

test('connecting and replacing keys refreshes the model list without silently switching models', async () => {
  const { Controls, status, list, changed } = setup(null)
  render(<Controls />)
  await waitFor(() => expect(method()).toHaveValue('local'))
  expect(list).not.toHaveBeenCalled()
  expect(localStorage.getItem('finance.receiptMethod')).toBeNull()
  status.mockResolvedValue({ suffix: '1234' })
  await changed()
  expect(model()).toHaveValue('gpt-6-luna')
  list.mockResolvedValue({ models: ['gpt-6.3-astra'] })
  status.mockResolvedValue({ suffix: '5678' })
  await changed()
  expect(list).toHaveBeenCalledTimes(2)
  expect(model()).toHaveValue('')
  expect(scan()).toBeDisabled()
  choose(model(), 'gpt-6.3-astra')
  expect(scan()).toBeEnabled()
  status.mockResolvedValue({ suffix: null })
  await changed()
  expect(method()).toHaveValue('local')
  expect(screen.queryByLabelText('Receipt model')).toBeNull()
})

test('unavailable saved model requires a new selection and busy scans lock the model', async () => {
  const { Controls } = setup()
  localStorage.setItem('openai.receiptModel', 'missing')
  const view = render(<Controls />)
  expect(await screen.findByRole('status')).toHaveTextContent('unavailable')
  expect(scan()).toBeDisabled()
  choose(model(), 'gpt-6-luna')
  view.rerender(<Controls busy />)
  expect(model()).toBeDisabled()
  expect(scan()).toBeDisabled()
  expect(method()).toBeEnabled()
})

test('a slow model list cannot override a switch to offline OCR or a later refresh', async () => {
  const { Controls, list, onScan } = setup()
  let finish!: (result: { models: string[] }) => void
  list.mockReturnValueOnce(new Promise(resolve => { finish = resolve }))
  render(<Controls />)
  await waitFor(() => expect(list).toHaveBeenCalledOnce())
  choose(method(), 'local')
  expect(screen.queryByLabelText('Receipt model')).toBeNull()
  choose(method(), 'openai')
  await waitFor(() => expect(model()).toHaveValue('gpt-6-luna'))
  await act(async () => { finish({ models: ['old-model'] }) })
  expect(model()).toHaveValue('gpt-6-luna')
  expect(onScan).not.toHaveBeenCalled()
})
