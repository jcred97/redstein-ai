import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { runInNewContext } from 'node:vm'
import { expect, onTestFinished, test, vi } from 'vitest'
import { registerProfileHandlers } from '../electron/ipc/profile-handlers.cjs'

const profile = {
  fullName: 'Alex Smith', preferredName: 'Alex', birthday: '', occupation: '',
  country: '', timeZone: '', language: '', about: '',
}

function setup() {
  const directory = mkdtempSync(join(tmpdir(), 'redstein-profile-'))
  onTestFinished(() => rmSync(directory, { recursive: true, force: true }))
  const apiRequest = vi.fn(async () => ({ data: profile }))
  function open() {
    const handlers = new Map()
    const ipcMain = { handle: (name, handler) => handlers.set(name, handler) }
    const webContents = { mainFrame: {} }
    const window = { webContents, isDestroyed: () => false }
    const loadProfile = registerProfileHandlers({ ipcMain, window, directory, apiRequest })
    const event = { sender: webContents, senderFrame: webContents.mainFrame }
    const ipcRenderer = { invoke: async (name, ...args) => handlers.get(name)(event, ...args) }
    const bridge = {}
    const contextBridge = { exposeInMainWorld: (name, value) => { bridge[name] = value } }
    runInNewContext(readFileSync('electron/preload.cjs', 'utf8'), { require: () => ({ ipcRenderer, contextBridge }) })
    return { localProfile: bridge.localProfile, loadProfile, event }
  }
  return { directory, open, apiRequest }
}

test('profile requests reuse the local ID across launches and keep it out of the renderer', async () => {
  const { open, apiRequest } = setup()
  expect(await open().localProfile.save(profile)).toEqual({ profile })
  expect(await open().localProfile.load()).toEqual({ profile })
  const id = apiRequest.mock.calls[0][1].headers['X-Redstein-Profile']
  expect(id).toMatch(/^[a-f0-9-]{36}$/)
  expect(apiRequest).toHaveBeenNthCalledWith(1, 'desktop/profile', {
    method: 'PUT', headers: { 'Content-Type': 'application/json', 'X-Redstein-Profile': id },
    body: JSON.stringify(profile),
  })
  expect(apiRequest).toHaveBeenNthCalledWith(2, 'desktop/profile', {
    method: 'GET', headers: { 'X-Redstein-Profile': id },
  })
  const other = setup()
  await other.open().localProfile.load()
  expect(other.apiRequest.mock.calls[0][1].headers['X-Redstein-Profile']).not.toBe(id)
})

test('Electron reads the latest saved profile through the same queue and ID as Settings', async () => {
  const { open, apiRequest } = setup()
  const { localProfile, loadProfile } = open()
  expect(await loadProfile()).toEqual({ profile })
  const updated = { ...profile, preferredName: 'Sam' }
  const deferred = Promise.withResolvers()
  apiRequest.mockReturnValueOnce(deferred.promise)
  const save = localProfile.save(updated)
  const load = loadProfile()
  await vi.waitFor(() => expect(apiRequest).toHaveBeenCalledTimes(2))
  apiRequest.mockResolvedValueOnce({ data: updated })
  deferred.resolve({ data: updated })
  expect(await save).toEqual({ profile: updated })
  expect(await load).toEqual({ profile: updated })
  const id = apiRequest.mock.calls[1][1].headers['X-Redstein-Profile']
  expect(apiRequest).toHaveBeenNthCalledWith(3, 'desktop/profile', {
    method: 'GET', headers: { 'X-Redstein-Profile': id },
  })
})

test('Electron rejects invalid profile data and recovers without disclosing backend errors', async () => {
  const { open, apiRequest } = setup()
  const { loadProfile } = open()
  const error = { error: 'Could not load your local profile. Try again.' }
  apiRequest.mockResolvedValueOnce({ data: { ...profile, profileId: 'private' } })
  expect(await loadProfile()).toEqual(error)
  apiRequest.mockRejectedValueOnce(new Error('private backend details'))
  expect(await loadProfile()).toEqual(error)
  expect(await loadProfile()).toEqual({ profile })
})

test('a reopened form waits for the pending save and can load after a failed save', async () => {
  const { open, apiRequest } = setup()
  const { localProfile } = open()
  const deferred = Promise.withResolvers()
  apiRequest.mockReturnValueOnce(deferred.promise)
  const save = localProfile.save(profile)
  const load = localProfile.load()
  await vi.waitFor(() => expect(apiRequest).toHaveBeenCalledTimes(1))
  deferred.resolve({ error: 'private backend details' })
  expect(await save).toEqual({ error: 'Could not save your local profile. Try again.' })
  expect(await load).toEqual({ profile })
})

test('rejects other frames, other windows and profile ID overrides before calling the API', async () => {
  const { open, apiRequest } = setup()
  const { localProfile, event } = open()
  expect(await localProfile.save({ ...profile, profileId: 'other' })).toHaveProperty('error')
  expect(await localProfile.save({ ...profile, about: 'a'.repeat(4001) })).toHaveProperty('error')
  event.senderFrame = {}
  await expect(localProfile.load()).rejects.toThrow('Invalid profile caller')
  event.senderFrame = event.sender.mainFrame
  event.sender = {}
  await expect(localProfile.save(profile)).rejects.toThrow('Invalid profile caller')
  expect(apiRequest).not.toHaveBeenCalled()
})

test('a damaged ID is preserved and blocks profile access', async () => {
  const { directory, open, apiRequest } = setup()
  const file = join(directory, 'desktop-profile-id')
  writeFileSync(file, 'invalid')
  expect(await open().localProfile.load()).toHaveProperty('error')
  expect(readFileSync(file, 'utf8')).toBe('invalid')
  expect(apiRequest).not.toHaveBeenCalled()
})
