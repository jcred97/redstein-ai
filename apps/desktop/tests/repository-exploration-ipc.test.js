import { EventEmitter } from 'node:events'
import { linkSync, mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import fs from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { expect, onTestFinished, test, vi } from 'vitest'
import { registerChatHandlers } from '../electron/ipc/chat-handlers.cjs'
import { readCodingContext } from '../electron/ipc/repository-handlers.cjs'

const projectId = '00000000-0000-4000-8000-000000000001'
const requestId = '00000000-0000-4000-8000-000000000002'
const question = 'What can you say about this repo?'
const windowsTest = test.runIf(process.platform === 'win32')

function setup() {
  const root = mkdtempSync(join(tmpdir(), 'redstein-explore-'))
  onTestFinished(() => rmSync(root, { recursive: true, force: true }))
  const source = join(root, 'source')
  const other = join(root, 'other')
  mkdirSync(source)
  mkdirSync(other)
  writeFileSync(join(source, 'README.md'), 'Project overview')
  writeFileSync(join(other, 'README.md'), 'Outside selection')

  const handlers = new Map()
  const ipcMain = { handle: (name, handler) => handlers.set(name, handler) }
  const webContents = new EventEmitter()
  webContents.mainFrame = {}
  webContents.send = vi.fn()
  const window = { webContents, isDestroyed: () => false }
  const event = { senderFrame: webContents.mainFrame }
  const saved = { id: projectId, name: 'Sample', paths: [source, other] }
  const apiRequest = vi.fn().mockResolvedValue({ data: saved })
  const runCodexTurn = vi.fn()
  const chatGPTSignIn = { requestText: vi.fn() }
  registerChatHandlers({ ipcMain, window, apiRequest, runCodexTurn, chatGPTSignIn })
  const explore = (sources = [source], id = requestId, manual = []) =>
    handlers.get('coding-repository-explore')(event, projectId, id, sources, question, manual)
  const cancel = (project = projectId, id = requestId) =>
    handlers.get('coding-repository-cancel-explore')(event, project, id)
  return { source, other, saved, event, webContents, apiRequest, runCodexTurn, chatGPTSignIn, explore, cancel }
}

windowsTest('exploration reads only selected project text locally and leaves the result subject to send checks', async () => {
  const { source, other, saved, explore, apiRequest, runCodexTurn, chatGPTSignIn, webContents } = setup()
  mkdirSync(join(source, 'src'))
  writeFileSync(join(source, 'src', 'main.ts'), 'export const version = 1')
  writeFileSync(join(source, '.env'), 'SECRET=private')
  writeFileSync(join(source, 'binary.ts'), Buffer.from([0, 255]))
  symlinkSync(other, join(source, 'linked'), 'junction')
  linkSync(join(other, 'README.md'), join(source, 'index.ts'))
  const open = vi.spyOn(fs, 'open')
  onTestFinished(() => open.mockRestore())
  const { files, folders, skipped } = await explore()
  expect(webContents.send).toHaveBeenLastCalledWith('coding-repository-progress', {
    requestId, folders, skipped, selected: 2,
  })
  expect(open).toHaveBeenCalled()
  expect(files).toHaveLength(2)
  expect(files).toEqual(expect.arrayContaining([
    { source, path: 'README.md', reviewedText: 'Project overview' },
    { source, path: 'src/main.ts', reviewedText: 'export const version = 1' },
  ]))
  for (const [path, mode] of open.mock.calls) {
    expect(path).not.toBe(join(source, '.env'))
    expect(path.startsWith(other)).toBe(false)
    expect(path.startsWith(join(source, 'linked'))).toBe(false)
    expect(mode).toBe('r')
  }
  expect(apiRequest).toHaveBeenCalled()
  for (const call of apiRequest.mock.calls) {
    expect(call).toEqual([`desktop/projects/${projectId}/repository?workspace=coding`, undefined, undefined])
  }
  expect(runCodexTurn).not.toHaveBeenCalled()
  expect(chatGPTSignIn.requestText).not.toHaveBeenCalled()

  const review = () => readCodingContext(projectId, files, async () => saved, () => true)
  expect((await review()).context).not.toContain(source)
  saved.paths = [other]
  expect(await review()).toHaveProperty('error')
  saved.paths = [source, other]
  writeFileSync(join(source, 'README.md'), 'Different content')
  expect(await review()).toHaveProperty('error')
})

windowsTest('invalid callers, request IDs and unapproved sources cannot start discovery', async () => {
  const { source, other, explore, cancel, event, webContents, apiRequest, saved } = setup()
  event.senderFrame = {}
  expect(await explore()).toHaveProperty('error')
  expect(await cancel()).toHaveProperty('error')
  event.senderFrame = webContents.mainFrame
  expect(await explore([source], 'invalid')).toHaveProperty('error')
  expect(apiRequest).not.toHaveBeenCalled()
  const readdir = vi.spyOn(fs, 'readdir')
  onTestFinished(() => readdir.mockRestore())
  expect(await explore([])).toHaveProperty('error')
  saved.paths = [source]
  expect(await explore([source, other])).toHaveProperty('error')
  expect(await explore([source], requestId, [{ source, path: '../other/README.md' }])).toHaveProperty('error')
  expect(await explore([source + '\\..\\other'])).toHaveProperty('error')
  saved.id = requestId
  expect(await explore()).toHaveProperty('error')
  expect(readdir).not.toHaveBeenCalled()
})

windowsTest('navigation during a file read discards discovered text and stops progress', async () => {
  const { explore, webContents } = setup()
  const originalOpen = fs.open
  const open = vi.spyOn(fs, 'open').mockImplementationOnce(async (...args) => {
    const handle = await originalOpen(...args)
    webContents.emit('did-start-navigation', { isMainFrame: true, isSameDocument: false })
    webContents.send.mockClear()
    return handle
  })
  onTestFinished(() => open.mockRestore())
  const result = await explore()
  expect(open).toHaveBeenCalled()
  expect(result).toHaveProperty('error')
  expect(result).not.toHaveProperty('files')
  expect(webContents.send).not.toHaveBeenCalled()
})

windowsTest('cancellation belongs to the active project and request and prevents late results', async () => {
  const { explore, cancel, apiRequest, saved, webContents } = setup()
  let finish
  apiRequest.mockImplementationOnce(() => new Promise(resolve => { finish = resolve }))
  const pending = explore()
  await vi.waitFor(() => expect(finish).toBeTypeOf('function'))
  expect(await cancel(requestId)).toEqual({ cancelled: false })
  expect(await cancel(projectId, projectId)).toEqual({ cancelled: false })
  expect(await cancel()).toEqual({ cancelled: true })
  finish({ data: saved })
  expect(await pending).toHaveProperty('error')
  expect(webContents.send).not.toHaveBeenCalled()
  expect(await cancel()).toEqual({ cancelled: false })
  expect(await explore()).toHaveProperty('files')
})
