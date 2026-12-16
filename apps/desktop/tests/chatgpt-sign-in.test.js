import { mkdtempSync, rmSync } from 'node:fs'
import { get } from 'node:http'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { expect, onTestFinished, test, vi } from 'vitest'
import { createChatGPTSignIn } from '../chatgpt-sign-in.cjs'

function setupSignIn(timeoutMs) {
  const directory = mkdtempSync(join(tmpdir(), 'redstein-sign-in-'))
  const openExternal = vi.fn(async () => {})
  const instances = []
  function launch() {
    const signIn = createChatGPTSignIn({ directory, openExternal, timeoutMs })
    instances.push(signIn)
    return signIn
  }
  onTestFinished(() => {
    for (const instance of instances) instance.cancel()
    rmSync(directory, { recursive: true, force: true })
  })
  async function begin(signIn) {
    const count = openExternal.mock.calls.length
    const result = signIn.start()
    await vi.waitFor(() => expect(openExternal).toHaveBeenCalledTimes(count + 1))
    const url = new URL(openExternal.mock.calls[count][0])
    return { result, url, params: url.searchParams }
  }
  return { signIn: launch(), launch, begin, openExternal }
}

function callback(params, values) {
  const url = new URL(params.get('redirect_uri'))
  expect(url.protocol).toBe('http:')
  expect(url.hostname).toBe('127.0.0.1')
  expect(url.pathname).toBe('/auth/callback')
  expect(url.port).toMatch(/^\d+$/)
  url.search = new URLSearchParams({ state: params.get('state'), ...values }).toString()
  return new Promise((resolve, reject) => {
    get(url.href, { agent: false }, response => {
      response.resume()
      response.on('end', () => resolve(response.statusCode))
    }).on('error', reject)
  })
}

test('sign-in keeps the installation ID across restarts and rotates OAuth values', async () => {
  const { signIn, begin, launch, openExternal } = setupSignIn()
  const { result, url, params } = await begin(signIn)
  expect(url.origin + url.pathname).toBe('https://auth.openai.com/api/accounts/authorize')
  expect(params.get('response_type')).toBe('code')
  expect(params.get('client_id')).toBe('dynamic_agent_client')
  expect(params.get('agent_name_hint')).toMatch(/^Redstein/)
  expect(params.get('ext_agent_host_id')).toMatch(/^urn:uuid:[\da-f-]{36}$/i)
  expect(params.get('resource')).toBe('https://api.openai.com/v1')
  expect(params.get('scope').split(' ').sort()).toEqual([
    'chatgpt.tokens.use.direct', 'email', 'offline_access', 'openid', 'profile', 'resource.invoke',
  ])
  expect(params.get('code_challenge_method')).toBe('S256')
  expect(params.get('code_challenge')).toMatch(/^[\w-]{43}$/)
  expect(params.has('code_verifier')).toBe(false)
  expect(params.has('client_secret')).toBe(false)
  await expect(signIn.start()).resolves.toEqual({ status: 'busy' })
  expect(openExternal).toHaveBeenCalledTimes(1)
  signIn.cancel()
  await expect(result).resolves.toEqual({ status: 'cancelled' })
  await expect(callback(params, { error: 'access_denied' })).rejects.toThrow()

  const restarted = launch()
  const next = await begin(restarted)
  expect(next.params.get('ext_agent_host_id')).toBe(params.get('ext_agent_host_id'))
  for (const name of ['state', 'nonce', 'code_challenge']) {
    expect(params.get(name)).toBeTruthy()
    expect(next.params.get(name)).toBeTruthy()
    expect(next.params.get(name)).not.toBe(params.get(name))
  }
  restarted.cancel()
  await expect(next.result).resolves.toEqual({ status: 'cancelled' })
})

test('cancelling during installation setup opens only the retried browser request', async () => {
  const { signIn, begin, openExternal } = setupSignIn()
  const first = signIn.start()
  signIn.cancel()
  await expect(first).resolves.toEqual({ status: 'cancelled' })
  const retry = await begin(signIn)
  await callback(retry.params, { error: 'access_denied' })
  await expect(retry.result).resolves.toEqual({ status: 'denied' })
  expect(openExternal).toHaveBeenCalledTimes(1)
})

test('a mismatched state cannot end the attempt and denial permits a fresh retry', async () => {
  const { signIn, begin } = setupSignIn()
  const first = await begin(signIn)
  expect(await callback(first.params, { state: 'wrong', error: 'access_denied' })).toBe(400)
  await callback(first.params, { error: 'access_denied' })
  await expect(first.result).resolves.toEqual({ status: 'denied' })

  const retry = await begin(signIn)
  const request = vi.fn()
  vi.stubGlobal('fetch', request)
  const approval = { client_id: 'issued-client', code: 'synthetic-code' }
  expect(await callback(retry.params, { ...approval, state: first.params.get('state') })).toBe(400)
  await callback(retry.params, approval)
  await expect(retry.result).resolves.toEqual({ status: 'returned' })
  expect(request).not.toHaveBeenCalled()
})

test('a failed browser launch and a timeout both release the pending attempt', async () => {
  const { signIn, openExternal } = setupSignIn(150)
  openExternal.mockRejectedValueOnce(new Error('Cannot open browser'))
  await expect(signIn.start()).resolves.toEqual({ status: 'error' })
  await expect(signIn.start()).resolves.toEqual({ status: 'timeout' })
  await expect(signIn.start()).resolves.toEqual({ status: 'timeout' })
  expect(openExternal).toHaveBeenCalledTimes(3)
})
