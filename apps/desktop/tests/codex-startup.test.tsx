import { StrictMode, type ReactNode } from 'react'
import { act, renderHook, waitFor } from '@testing-library/react'
import { expect, test, vi } from 'vitest'
import { CodingCodexProvider, useCodexModels } from '../src/chat/models/useCodexModels'
import type { CodexCatalogResult } from '../src/bridge/providers'

const rows = [{ id: 'one', model: 'code', displayName: 'Code' }]

function setup() {
  const read = vi.fn<Window['codexModelPreference']['read']>().mockResolvedValue({ accountKey: 'a', model: null })
  const list = vi.fn<Window['listCodexModels']>().mockResolvedValue({ status: 'success', models: rows })
  let changed!: (result?: CodexCatalogResult) => void
  vi.stubGlobal('onCodexModelsChanged', (listener: typeof changed) => { changed = listener })
  vi.stubGlobal('codexModelPreference', { read })
  vi.stubGlobal('listCodexModels', list)
  const notify = vi.fn()
  const hook = renderHook((disabled: boolean) => useCodexModels(disabled, notify), {
    initialProps: true,
    wrapper: ({ children }: { children: ReactNode }) =>
      <StrictMode><CodingCodexProvider>{children}</CodingCodexProvider></StrictMode>,
  })
  return { ...hook, read, list, notify, changed }
}

test('Codex warms once even in StrictMode and uses the saved choice without reopening the catalog', async () => {
  const { result, read, list, rerender, notify } = setup()
  await waitFor(() => expect(result.current.models?.[0].slug).toBe('code'))
  expect(notify).not.toHaveBeenCalled()
  rerender(false)
  act(() => result.current.remember('a', 'code'))
  rerender(true)
  rerender(false)
  expect(notify).toHaveBeenLastCalledWith('a', 'code', result.current.models)
  expect(read).toHaveBeenCalledOnce()
  expect(list).toHaveBeenCalledExactlyOnceWith(false)
  expect(result.current.loading).toBe(false)
})

test('Settings reads the account cache after success and leaves failures for manual retry', async () => {
  const { result, read, list, changed, rerender } = setup()
  read.mockResolvedValue({ accountKey: 'a', model: 'code', models: rows })
  await waitFor(() => expect(result.current.models).toHaveLength(1))
  act(() => changed({ status: 'timeout' }))
  rerender(false)
  expect(result.current.error).toMatch(/timed out/)
  expect(result.current.models).toBeUndefined()
  act(() => changed({ status: 'success', models: rows }))
  await waitFor(() => expect(result.current.models).toHaveLength(1))
  expect(list).not.toHaveBeenCalled()
  await act(async () => result.current.refresh())
  expect(list).toHaveBeenCalledExactlyOnceWith(true)
})

test('busy refreshes from the picker or Settings preserve the current account and models', async () => {
  const { result, list, changed, read } = setup()
  await waitFor(() => expect(result.current.models).toHaveLength(1))
  const models = result.current.models
  list.mockResolvedValueOnce({ status: 'busy' })
  await act(async () => result.current.refresh())
  expect(result.current.error).toMatch(/busy/)
  expect(result.current.models).toBe(models)
  act(() => changed({ status: 'busy' }))
  expect(result.current.models).toBe(models)
  expect(result.current.preference?.accountKey).toBe('a')
  expect(result.current.loading).toBe(false)
  read.mockResolvedValueOnce({ accountKey: 'b', model: null })
  list.mockResolvedValueOnce({ status: 'busy' })
  await act(async () => result.current.refresh())
  expect(result.current.models).toBeUndefined()
  expect(result.current.preference).toBeUndefined()
})

test('disconnect discards an in-flight startup catalog and sign-in loads the replacement account', async () => {
  const { result, list, read, changed } = setup()
  let finish!: (result: CodexCatalogResult) => void
  list.mockImplementationOnce(() => new Promise(resolve => { finish = resolve }))
  await waitFor(() => expect(list).toHaveBeenCalledOnce())
  read.mockResolvedValue({ error: 'disconnected' })
  await act(async () => changed())
  await act(async () => finish({ status: 'success', models: rows }))
  expect(result.current.error).toMatch(/Sign in/)
  expect(result.current.models).toBeUndefined()
  read.mockResolvedValue({ accountKey: 'b', model: null })
  await act(async () => changed())
  expect(result.current.preference?.accountKey).toBe('b')
  expect(list).toHaveBeenCalledTimes(2)
})
