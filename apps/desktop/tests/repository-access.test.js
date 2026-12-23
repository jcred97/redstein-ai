import { mkdirSync, mkdtempSync, renameSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { expect, onTestFinished, test, vi } from 'vitest'
import { createRepositoryAccess } from '../electron/ipc/repository-access.cjs'

function setup() {
  const root = mkdtempSync(join(tmpdir(), 'redstein-access-'))
  onTestFinished(() => rmSync(root, { recursive: true, force: true }))
  const paths = ['app', 'docs', 'extra'].map(name => join(root, name))
  for (const path of paths) mkdirSync(path)
  const project = { id: 'project', paths }
  const api = { accountKey: 'a'.repeat(64), label: 'API key ending 1234' }
  const preference = { accountKey: 'user' }
  const chatGPTSignIn = {
    modelPreference: async () => preference,
    account: async () => ({ planAccess: true, email: 'test@example.com' }),
  }
  const checkedTarget = vi.fn(async target => ({ canonical: target, target }))
  let trust = null
  async function desktopRequest(route, options) {
    if (route === 'projects/project/repository/api-identity?workspace=coding') return api
    expect(route).toBe('projects/project/repository/trust?workspace=coding')
    if (options?.method === 'PUT') trust = JSON.parse(options.body)
    if (options?.method === 'DELETE') trust = null
    return { trust }
  }
  const restart = () => createRepositoryAccess({ desktopRequest, checkedTarget, chatGPTSignIn, isChatId: Boolean })
  const manager = restart()
  async function approval(connection, mode) {
    const destination = connection === 'chatgpt' ? { connection, accountKey: 'user' } : { connection }
    const { identity } = await manager.access(project, destination)
    return { destination, mode, identity, cloudConsent: false }
  }
  return { manager, project, paths, restart, approval, api, preference, checkedTarget }
}

test('trust persists within its folder and provider scope and can be revoked during a request', async () => {
  const { manager, project, paths, restart, approval } = setup()
  const selection = paths.slice(0, 2)
  const grant = { ...await approval('openai-api', 'trust'), cloudConsent: true }
  await manager.authorize(project, selection, grant)
  const restored = restart()
  expect(await restored.trust(project)).toEqual({
    trust: { connection: 'openai-api', label: 'OpenAI API · API key ending 1234', sources: selection },
  })
  for (const connection of ['ollama', 'ollama-uncensored', 'llama-cpp']) {
    await expect(restored.access(project, { connection })).rejects.toThrow()
  }
  expect((await restored.access(project, { connection: 'chatgpt', accountKey: 'user' })).trusted).toEqual([])
  const reuse = { ...grant, mode: 'trusted' }
  await expect(restored.authorize(project, paths, reuse)).rejects.toThrow()
  const check = await restored.authorize(project, [paths[1]], reuse)
  await check(project)
  await restored.revokeTrust(project)
  await expect(check(project)).rejects.toThrow()
  expect(await restart().trust(project)).toEqual({ trust: null })
})

test.each(['once', 'trust'])('%s rejects moved roots, blocked folders, stale projects and removed sources', async mode => {
  const { manager, project, paths, approval, checkedTarget } = setup()
  const grant = { ...await approval('openai-api', mode), cloudConsent: true }
  const [source] = paths
  checkedTarget.mockResolvedValueOnce(null)
  await expect(manager.authorize(project, [source], grant)).rejects.toThrow()
  const check = await manager.authorize(project, [source], grant)
  await expect(check({ ...project, id: 'other' })).rejects.toThrow()
  await expect(check({ ...project, paths: [] })).rejects.toThrow()
  renameSync(source, source + '-old')
  mkdirSync(source)
  await expect(check(project)).rejects.toThrow()
  expect((await manager.access(project, grant.destination)).trusted).toEqual([])
  if (mode === 'once') expect(await manager.trust(project)).toEqual({ trust: null })
  else expect((await manager.trust(project)).trust.label).toContain('inactive')
})

test.each(['openai-api', 'chatgpt'])('%s requires separate consent and rejects account changes', async connection => {
  const { manager, project, paths, approval, api, preference, checkedTarget } = setup()
  const grant = await approval(connection, 'trust')
  const display = await manager.access(project, grant.destination)
  expect(JSON.stringify(display)).not.toContain(api.accountKey)
  expect(display.label).toContain(connection === 'chatgpt' ? 'test@example.com' : '1234')
  for (const mode of ['once', 'trust', 'trusted']) {
    await expect(manager.authorize(project, paths, { ...grant, mode })).rejects.toThrow()
  }
  expect(checkedTarget).not.toHaveBeenCalled()
  const check = await manager.authorize(project, paths, { ...grant, cloudConsent: true })
  await manager.authorize(project, paths, { ...grant, mode: 'trusted' })
  api.accountKey = 'b'.repeat(64)
  preference.accountKey = 'another'
  await expect(check(project)).rejects.toThrow()
  await expect(manager.authorize(project, paths, { ...grant, cloudConsent: true })).rejects.toThrow()
  expect((await manager.trust(project)).trust.label).toContain('inactive')
  await manager.revokeTrust(project)
})

test('cancellation during folder verification prevents a persisted grant', async () => {
  const { manager, project, paths, approval, checkedTarget } = setup()
  const grant = { ...await approval('openai-api', 'trust'), cloudConsent: true }
  await expect(manager.authorize(project, paths, grant, () => !checkedTarget.mock.calls.length)).rejects.toThrow()
  expect(await manager.trust(project)).toEqual({ trust: null })
})
