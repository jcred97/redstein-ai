import { png } from './image-fixture.js'
import { EventEmitter } from 'node:events'
import { linkSync, mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import fsPromises from 'node:fs/promises'
import http from 'node:http'
import { createRequire } from 'node:module'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { runInNewContext } from 'node:vm'
import { expect, onTestFinished, test, vi } from 'vitest'
import { createChatGPTSignIn } from '../electron/auth/chatgpt-sign-in.cjs'
import { supportsRepositoryTools } from '../electron/agents/codex-agent.cjs'
import { registerChatHandlers } from '../electron/ipc/chat-handlers.cjs'
import { registerProviderHandlers } from '../electron/ipc/provider-handlers.cjs'
import { createModelCatalog } from '../electron/codex/models.cjs'
import { createTextTurn } from '../electron/codex/turn.cjs'
import { createApiClient } from '../electron/ipc/api-client.cjs'

const preload = readFileSync('electron/preload.cjs', 'utf8')
const chat = '00000000-0000-4000-8000-000000000001'
const turn = '00000000-0000-4000-8000-000000000002'
const projectId = '00000000-0000-4000-8000-000000000003'
const fileId = '00000000-0000-4000-8000-000000000004'
const documentId = '00000000-0000-4000-8000-000000000005'
const projectFile = { name: 'plan.txt', mime: 'text/plain', data: 'SGk=' }
const model = 'gpt-6-luna'
const models = { models: [model], reasoning_efforts: { [model]: ['medium'] } }
const receipt = 'data:image/png;base64,iVBORw0KGgo='

function setupBridge(apiRequest = vi.fn(), chatGPTSignIn = {
  start: vi.fn(), cancel: vi.fn(), account: vi.fn(), disconnect: vi.fn(), listModels: vi.fn(),
  modelPreference: vi.fn(), requestText: vi.fn(),
}, supportsRepositoryTools, directory, safeStorage) {
  const handlers = new Map()
  const ipcMain = { handle: (name, handler) => handlers.set(name, handler) }
  const ipcRenderer = new EventEmitter()
  const webContents = new EventEmitter()
  webContents.mainFrame = {}
  webContents.send = (name, ...args) => ipcRenderer.emit(name, {}, ...args)
  const window = { webContents, isDestroyed: () => false }
  const shell = { openExternal: vi.fn() }
  const routeRequest = vi.fn(async route => ({
    data: { exists: false, localOnly: false, ...(route.includes('?workspace=coding') && { projectId }) },
  }))
  function chatRequest(route, ...args) {
    return route.split('?')[0].endsWith('/route') ? routeRequest(route, ...args) : apiRequest(route, ...args)
  }

  const detectCodexCli = vi.fn()
  const testCodexConnection = vi.fn()
  const testCodexPlan = vi.fn()
  const listCodexModels = vi.fn()
  const sendCodexTurn = vi.fn()
  const { runCodexTurn, apiChatSignal } = registerProviderHandlers({
    ipcMain, window, shell, apiRequest: chatRequest, chatGPTSignIn, detectCodexCli, testCodexConnection, testCodexPlan, listCodexModels, sendCodexTurn,
  })

  const dialog = { showOpenDialog: vi.fn() }
  const runtime = { chat: vi.fn(), status: vi.fn(() => ({ phase: 'idle' })) }
  const nativeImage = { createFromBuffer: vi.fn(() => ({ isEmpty: () => false, getSize: () => ({ width: 2, height: 2 }) })) }
  registerChatHandlers({ ipcMain, window, dialog, shell, runtime, directory, safeStorage, apiRequest: chatRequest, chatGPTSignIn, runCodexTurn,
    supportsRepositoryTools, nativeImage, apiChatSignal })
  const bridge = {}
  const contextBridge = { exposeInMainWorld: (name, value) => { bridge[name] = value } }
  const event = { senderFrame: webContents.mainFrame }
  ipcRenderer.invoke = async (name, ...args) => handlers.get(name)(event, ...args)
  runInNewContext(preload, { require: () => ({ ipcRenderer, contextBridge }) })
  return { bridge, handlers, event, webContents, window, dialog, runtime, nativeImage, apiRequest, routeRequest, shell, chatGPTSignIn,
    detectCodexCli, testCodexConnection, testCodexPlan, listCodexModels, sendCodexTurn }
}

const repositoryRoute = 'desktop/projects/' + projectId + '/repository?workspace=coding'
const settings = { id: projectId, name: 'Library', paths: ['C:\\Current'] }

test('new Coding projects save only their own native picks in one ordered request', async () => {
  const { bridge: { codingRepository: repository }, dialog, apiRequest } = setupBridge()
  const logo = 'emoji:rocket'
  const paths = ['D:\\Library', 'C:\\Work']
  const project = { id: projectId, name: 'Library', logo }
  for (const path of [...paths].reverse()) {
    dialog.showOpenDialog.mockResolvedValueOnce({ canceled: false, filePaths: [path] })
    expect(await repository.chooseNew(chat)).toEqual({ path })
  }
  expect(await repository.create(turn, 'Library', paths, logo)).toHaveProperty('error')
  expect(await repository.save(chat, 'Library', paths, logo)).toHaveProperty('error')
  expect(await repository.create(chat, 'Library', paths, 'invalid')).toHaveProperty('error')
  for (const invalid of [[], ['C:\\Other'], [paths[0], paths[0]]]) {
    expect(await repository.create(chat, 'Library', invalid, logo)).toHaveProperty('error')
  }
  expect(apiRequest).not.toHaveBeenCalled()
  apiRequest.mockResolvedValueOnce({ data: { ...project, paths } })
  expect(await repository.create(chat, ' Library ', paths, logo)).toEqual(project)
  expect(await repository.create(chat, 'Library', paths, logo)).toHaveProperty('error')
  expect(apiRequest).toHaveBeenCalledExactlyOnceWith('desktop/projects?workspace=coding', {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ name: 'Library', logo, paths }),
  }, undefined)
})

test('draft folder selections survive a name conflict but expire on discard, navigation or renderer exit', async () => {
  const { bridge: { codingRepository: repository }, dialog, apiRequest, webContents } = setupBridge()
  const path = 'D:\\Library'
  const create = () => repository.create(chat, 'Library', [path], 'icon:heart:blue')
  let finish
  dialog.showOpenDialog.mockImplementationOnce(() => new Promise(resolve => { finish = resolve }))
    .mockResolvedValueOnce({ canceled: true, filePaths: [] })
    .mockResolvedValue({ canceled: false, filePaths: [path] })
  const pending = repository.chooseNew(chat)
  expect(await repository.chooseNew(chat)).toHaveProperty('error')
  expect(await repository.discardNew(chat)).toEqual({ discarded: true })
  expect(await repository.chooseNew(chat)).toEqual({ cancelled: true })
  finish({ canceled: false, filePaths: [path] })
  expect(await pending).toHaveProperty('error')
  expect(await create()).toHaveProperty('error')
  expect(apiRequest).not.toHaveBeenCalled()
  await repository.chooseNew(chat)
  const conflict = { error: 'A project with that name already exists.' }
  apiRequest.mockResolvedValueOnce(conflict).mockResolvedValueOnce({ data: { id: 'invalid' } })
  expect(await create()).toEqual(conflict)
  expect(await create()).toHaveProperty('error')
  expect(apiRequest).toHaveBeenCalledTimes(2)
  for (const event of ['did-start-navigation', 'render-process-gone']) {
    await repository.chooseNew(chat)
    webContents.emit(event, { isMainFrame: true, isSameDocument: false })
    expect(await create()).toHaveProperty('error')
  }
  expect(apiRequest).toHaveBeenCalledTimes(2)
})

test('source discovery stays separate from settings edits and requires a verified Coding project', async () => {
  const { bridge, apiRequest, dialog } = setupBridge()
  const repository = bridge.codingRepository
  apiRequest.mockResolvedValue({ data: settings })
  await repository.read(projectId)
  dialog.showOpenDialog.mockResolvedValue({ canceled: false, filePaths: ['C:\\Pending'] })
  await repository.choose(projectId)
  expect(await repository.sources(projectId)).toEqual({ paths: settings.paths })
  expect(await repository.list(projectId, 'C:\\Pending', '')).toEqual({ error: 'Choose a saved source folder.' })
  apiRequest.mockResolvedValueOnce({ data: { ...settings, id: chat } })
  expect(await repository.sources(projectId)).toHaveProperty('error')
  apiRequest.mockResolvedValueOnce({ data: { ...settings, paths: ['C:\\Pending'] } })
  expect(await repository.save(projectId, settings.name, ['C:\\Pending'])).toHaveProperty('paths')
})

test.runIf(process.platform === 'win32')('Files lists one saved directory at a time without following junctions or invoking AI', async () => {
  const root = mkdtempSync(join(tmpdir(), 'redstein-files-'))
  onTestFinished(() => rmSync(root, { recursive: true, force: true }))
  const source = join(root, 'source')
  const other = join(root, 'other')
  mkdirSync(join(source, 'src', 'app'), { recursive: true })
  mkdirSync(other)
  symlinkSync(other, join(source, 'link'), 'junction')
  writeFileSync(join(source, 'src', 'app', 'main.ts'), 'private contents')
  writeFileSync(join(source, 'a.txt'), 'local only')
  const { bridge, apiRequest, routeRequest, sendCodexTurn, chatGPTSignIn } = setupBridge()
  const repository = bridge.codingRepository
  apiRequest.mockResolvedValue({ data: { ...settings, paths: [source, other] } })
  expect(await repository.list(projectId, source, '')).toEqual({ entries: [
    { name: 'src', kind: 'directory' }, { name: 'a.txt', kind: 'file' },
  ] })
  expect(await repository.list(projectId, source, 'src/app')).toEqual({ entries: [{ name: 'main.ts', kind: 'file' }] })
  expect(await repository.list(projectId, other, '')).toEqual({ entries: [] })
  const link = join(source, 'link')
  apiRequest.mockResolvedValueOnce({ data: { ...settings, paths: [link] } })
  expect(await repository.list(projectId, link, '')).toHaveProperty('error')
  for (const relative of ['../other', '..\\other', 'src//app', '/src', 'C:/', 'src/..', 'src:stream', 'link',
    'a.txt', 'missing', 'NUL', '.', null]) {
    const result = await repository.list(projectId, source, relative)
    expect(result.error).toBeTruthy()
    expect(result.error).not.toContain(source)
  }
  apiRequest.mockResolvedValueOnce({ data: { ...settings, paths: [other] } })
  expect(await repository.list(projectId, source, '')).toHaveProperty('error')
  for (const call of apiRequest.mock.calls) expect(call).toEqual([repositoryRoute, undefined, undefined])
  expect(routeRequest).not.toHaveBeenCalled()
  expect(sendCodexTurn).not.toHaveBeenCalled()
  expect(chatGPTSignIn.requestText).not.toHaveBeenCalled()
})

test.runIf(process.platform === 'win32')('Files previews bounded UTF-8 text locally without modifying it', async () => {
  const source = mkdtempSync(join(tmpdir(), 'redstein-preview-'))
  onTestFinished(() => rmSync(source, { recursive: true, force: true }))
  mkdirSync(join(source, 'src'))
  const file = join(source, 'src', 'sample.txt')
  const { bridge, apiRequest, routeRequest, sendCodexTurn, chatGPTSignIn } = setupBridge()
  apiRequest.mockResolvedValue({ data: { ...settings, paths: [source] } })
  const preview = () => bridge.codingRepository.preview(projectId, source, 'src/sample.txt')
  const limit = 'é'.repeat(128 * 1024)
  for (const text of ['', '<script>hello</script>\r\n日本語', limit]) {
    writeFileSync(file, text)
    expect(await preview()).toEqual({ text })
    expect(readFileSync(file, 'utf8')).toBe(text)
  }
  writeFileSync(file, limit + 'x')
  expect(await preview()).toEqual({ error: expect.stringContaining('256 KiB') })
  for (const binary of [Buffer.from([0xc3, 0x28]), Buffer.from('text\0data')]) {
    writeFileSync(file, binary)
    expect(await preview()).toEqual({ error: expect.stringContaining('UTF-8') })
  }
  for (const call of apiRequest.mock.calls) expect(call).toEqual([repositoryRoute, undefined, undefined])
  expect(routeRequest).not.toHaveBeenCalled()
  expect(sendCodexTurn).not.toHaveBeenCalled()
  expect(chatGPTSignIn.requestText).not.toHaveBeenCalled()
})

test.runIf(process.platform === 'win32')('Files rechecks the project and rejects preview paths outside its source', async () => {
  const root = mkdtempSync(join(tmpdir(), 'redstein-preview-'))
  onTestFinished(() => rmSync(root, { recursive: true, force: true }))
  const source = join(root, 'source')
  const other = join(root, 'other')
  mkdirSync(join(source, 'folder'), { recursive: true })
  mkdirSync(other)
  writeFileSync(join(source, 'sample.txt'), 'local')
  writeFileSync(join(other, 'private.txt'), 'private')
  symlinkSync(other, join(source, 'junction'), 'junction')
  linkSync(join(other, 'private.txt'), join(source, 'linked.txt'))
  const { bridge, apiRequest } = setupBridge()
  apiRequest.mockResolvedValue({ data: { ...settings, paths: [source] } })
  const preview = path => bridge.codingRepository.preview(projectId, source, path)
  expect(await preview('sample.txt')).toEqual({ text: 'local' })
  apiRequest.mockResolvedValueOnce({ data: { ...settings, paths: [other] } })
  expect(await preview('sample.txt')).toHaveProperty('error')
  apiRequest.mockResolvedValueOnce({ data: { ...settings, id: chat, paths: [source] } })
  expect(await preview('sample.txt')).toHaveProperty('error')
  for (const path of ['', 'folder', null, ['sample.txt'], '../other/private.txt', '..\\other\\private.txt',
    join(other, 'private.txt'), 'junction/private.txt', 'linked.txt', 'sample.txt:stream', 'NUL', 'missing']) {
    const result = await preview(path)
    expect(result).toEqual({ error: expect.any(String) })
    expect(result.error).not.toContain(root)
  }
})

test('Coding project menu updates only the requested setting and archives through the Coding route', async () => {
  const { bridge, apiRequest, dialog } = setupBridge()
  const project = { id: projectId, name: 'Library', pinned: false, section: null }
  for (const change of [{ pinned: true }, { section: ' Client ' }, { pinned: false }, { section: null }]) {
    const update = typeof change.section === 'string' ? { section: 'Client' } : change
    Object.assign(project, update)
    apiRequest.mockResolvedValueOnce({ data: { ...project, paths: settings.paths } })
    expect(await bridge.codingRepository.organize(projectId, change)).toEqual(project)
    expect(apiRequest).toHaveBeenLastCalledWith('desktop/projects/' + projectId + '/organization?workspace=coding', {
      method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(update),
    }, undefined)
  }
  apiRequest.mockResolvedValueOnce({ data: { archivedIds: [chat], private: true } })
  expect(await bridge.codingRepository.archiveChats(projectId)).toEqual({ archivedIds: [chat] })
  expect(apiRequest).toHaveBeenLastCalledWith('desktop/projects/' + projectId + '/archive-chats?workspace=coding',
    { method: 'POST' }, undefined)
  expect(apiRequest).toHaveBeenCalledTimes(5)
  expect(dialog.showOpenDialog).not.toHaveBeenCalled()
})

test('Coding menu blocks invalid updates and malformed or mismatched results', async () => {
  const { bridge, apiRequest, event, webContents } = setupBridge()
  const repository = bridge.codingRepository
  for (const change of [null, {}, [], { pinned: 1 }, { pinned: true, section: null }, { section: 1 },
    { section: '   ' }, { section: 'x'.repeat(81) }, { section: 'Work', workspace: 'chat' }]) {
    expect(await repository.organize(projectId, change)).toHaveProperty('error')
  }
  event.senderFrame = {}
  expect(await repository.organize(projectId, { pinned: true })).toHaveProperty('error')
  event.senderFrame = webContents.mainFrame
  expect(apiRequest).not.toHaveBeenCalled()
  const project = { id: projectId, name: 'Library', pinned: true, section: null }
  for (const data of [{ ...project, id: chat }, { ...project, pinned: 0 }, { ...project, section: [] }, null]) {
    apiRequest.mockResolvedValueOnce({ data })
    expect(await repository.organize(projectId, { pinned: true })).toHaveProperty('error')
  }
  apiRequest.mockResolvedValueOnce({ data: { archivedIds: [chat, 'invalid'] } })
  expect(await repository.archiveChats(projectId)).toHaveProperty('error')
})

test('Coding settings stage only native picks and save the ordered folders with the name', async () => {
  const { bridge, window, dialog, apiRequest, sendCodexTurn, routeRequest } = setupBridge()
  const repository = bridge.codingRepository
  const path = 'D:\\Local projects\\Library'
  const updated = { id: projectId, name: 'Client', paths: [path, ...settings.paths] }
  apiRequest.mockResolvedValueOnce({ data: { ...settings, private: true } })
    .mockResolvedValueOnce({ error: 'A project with that name already exists.' })
    .mockResolvedValueOnce({ data: updated })
  dialog.showOpenDialog.mockResolvedValue({ canceled: false, filePaths: [path] })
  expect(await repository.read(projectId)).toEqual(settings)
  expect(await repository.choose(projectId, 'C:\\Other')).toEqual({ path })
  expect(dialog.showOpenDialog).toHaveBeenCalledExactlyOnceWith(window, {
    title: 'Add source folder', properties: ['openDirectory'],
  })
  expect(await repository.save(projectId, '', [])).toHaveProperty('error')
  expect(await repository.save(projectId, 'Client', ['C:\\Other'])).toHaveProperty('error')
  expect(await repository.save(projectId, 'Client', [path, path])).toHaveProperty('error')
  expect(apiRequest).toHaveBeenCalledExactlyOnceWith(repositoryRoute, undefined, undefined)
  expect(await repository.save(projectId, 'Library', updated.paths)).toEqual({ error: 'A project with that name already exists.' })
  expect(await repository.save(projectId, ' Client ', updated.paths)).toEqual(updated)
  expect(apiRequest).toHaveBeenLastCalledWith(repositoryRoute, {
    method: 'PUT', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ name: 'Client', paths: updated.paths }),
  }, undefined)
  expect(await repository.save(projectId, 'Client', [])).toHaveProperty('error')
  expect(apiRequest).toHaveBeenCalledTimes(3)
  expect(sendCodexTurn).not.toHaveBeenCalled()
  expect(routeRequest).not.toHaveBeenCalled()
})

test.each(['icon:heart:purple', 'emoji:rocket', null])('Coding settings save logo %s', async logo => {
  const { bridge, apiRequest } = setupBridge()
  const initial = { ...settings, logo: 'icon:globe:red' }
  const updated = logo ? { ...settings, logo } : settings
  apiRequest.mockResolvedValueOnce({ data: initial }).mockResolvedValueOnce({ data: updated })
  expect(await bridge.codingRepository.read(projectId)).toEqual(initial)
  const { name, paths } = settings
  expect(await bridge.codingRepository.save(projectId, name, paths, logo)).toEqual(updated)
  expect(apiRequest).toHaveBeenLastCalledWith(repositoryRoute, {
    method: 'PUT', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ name, paths, logo }),
  }, undefined)
})

test('Coding settings reject malformed project logos in either direction', async () => {
  const { bridge, apiRequest } = setupBridge()
  apiRequest.mockResolvedValueOnce({ data: { ...settings, logo: 'invalid' } }).mockResolvedValueOnce({ data: settings })
  expect(await bridge.codingRepository.read(projectId)).toHaveProperty('error')
  await bridge.codingRepository.read(projectId)
  for (const logo of ['', 1, {}, 'icon:folder:cyan', 'emoji:' + 'a'.repeat(33), 'https://example.com']) {
    expect(await bridge.codingRepository.save(projectId, settings.name, settings.paths, logo)).toHaveProperty('error')
  }
  expect(apiRequest).toHaveBeenCalledTimes(2)
})

test('repository controls reject foreign callers, malformed ids and unverified projects', async () => {
  const { bridge, dialog, event, webContents, apiRequest } = setupBridge()
  const { onExploreProgress, ...requests } = bridge.codingRepository
  expect(onExploreProgress).toBeTypeOf('function')
  for (const call of Object.values(requests)) {
    event.senderFrame = {}
    expect(await call(projectId)).toHaveProperty('error')
    event.senderFrame = webContents.mainFrame
    expect(await call('../chat')).toHaveProperty('error')
  }
  expect(apiRequest).not.toHaveBeenCalled()
  for (const result of [{ error: 'private' }, { data: { ...settings, id: chat } }, { data: { ...settings, paths: ['private'] } }]) {
    apiRequest.mockResolvedValueOnce(result)
    const failure = await bridge.codingRepository.read(projectId)
    expect(failure.error).not.toContain('private')
    expect(await bridge.codingRepository.choose(projectId)).toHaveProperty('error')
  }
  expect(dialog.showOpenDialog).not.toHaveBeenCalled()
})

test('cancelled, invalid and interrupted folder selections preserve the existing folders', async () => {
  const { bridge, dialog, apiRequest, event } = setupBridge()
  const repository = bridge.codingRepository
  apiRequest.mockResolvedValue({ data: settings })
  await repository.read(projectId)
  dialog.showOpenDialog.mockResolvedValueOnce({ canceled: true, filePaths: [] })
  const selecting = repository.choose(projectId)
  expect(await repository.remove(projectId)).toHaveProperty('error')
  expect(await selecting).toEqual({ cancelled: true })
  for (const path of ['C:\\', 'C:\\..\\repo', '..', '\\\\server\\repo', 'C:\\NUL', 'C:\\repo.', 'C:\\repo:stream',
    'C:\\CONIN$', 'C:\\conout$.txt\\repo']) {
    dialog.showOpenDialog.mockResolvedValueOnce({ canceled: false, filePaths: [path] })
    expect(await repository.choose(projectId)).toHaveProperty('error')
  }
  dialog.showOpenDialog.mockImplementationOnce(async () => {
    event.senderFrame = {}
    return { canceled: false, filePaths: ['D:\\Later'] }
  })
  expect(await repository.choose(projectId)).toHaveProperty('error')
  expect(apiRequest).toHaveBeenCalledOnce()
})

test('discard and navigation revoke pending folders even when the same project reopens', async () => {
  const { bridge, dialog, apiRequest, webContents } = setupBridge()
  const repository = bridge.codingRepository
  apiRequest.mockResolvedValue({ data: settings })
  await repository.read(projectId)
  let finish
  dialog.showOpenDialog.mockImplementationOnce(() => new Promise(resolve => { finish = resolve }))
  const choosing = repository.choose(projectId)
  expect(await repository.discard(projectId)).toEqual({ discarded: true })
  await repository.read(projectId)
  finish({ canceled: false, filePaths: ['D:\\Later'] })
  expect(await choosing).toHaveProperty('error')
  expect(await repository.save(projectId, 'Client', ['D:\\Later'])).toHaveProperty('error')
  webContents.emit('did-start-navigation', { isMainFrame: true, isSameDocument: false })
  expect(await repository.save(projectId, 'Client', [])).toHaveProperty('error')
  expect(apiRequest).toHaveBeenCalledTimes(2)
})

test('an unsaved native pick belongs only to its project until discard', async () => {
  const { bridge, dialog, apiRequest } = setupBridge()
  const repository = bridge.codingRepository
  const path = 'D:\\Other'
  apiRequest.mockResolvedValueOnce({ data: settings })
    .mockResolvedValueOnce({ data: { ...settings, id: chat } })
    .mockResolvedValueOnce({ data: settings })
  await repository.read(projectId)
  dialog.showOpenDialog.mockResolvedValue({ canceled: false, filePaths: [path] })
  await repository.choose(projectId)
  await repository.read(chat)
  expect(await repository.save(chat, 'Other', [path])).toHaveProperty('error')
  await repository.discard(projectId)
  await repository.read(projectId)
  expect(await repository.save(projectId, 'Client', [path])).toHaveProperty('error')
  expect(apiRequest).toHaveBeenCalledTimes(3)
})

test('remove targets only the verified Coding project and reports project-in-use conflicts', async () => {
  const { bridge, apiRequest } = setupBridge()
  const message = 'Move or delete all chats, including archived chats, before deleting this project.'
  apiRequest.mockResolvedValueOnce({ data: settings }).mockResolvedValueOnce({ error: message })
    .mockResolvedValueOnce({ data: { deleted: true } })
  const repository = bridge.codingRepository
  await repository.read(projectId)
  expect(await repository.remove(chat)).toHaveProperty('error')
  expect(await repository.remove(projectId)).toEqual({ error: message })
  expect(await repository.remove(projectId)).toEqual({ deleted: true })
  expect(apiRequest).toHaveBeenLastCalledWith('desktop/projects/' + projectId + '?workspace=coding', { method: 'DELETE' }, undefined)
  expect(await repository.remove(projectId)).toHaveProperty('error')
  expect(apiRequest).toHaveBeenCalledTimes(3)
})

const askInstructions = readFileSync('../../shared/ask-instructions.txt', 'utf8').trim()
const legacyInput = { chatId: chat, accountKey: turn, model, prompt: 'Explain recursion' }
const codexInput = { ...legacyInput, workspace: 'coding', projectId }

test('Codex accepts only main-frame text in an unsaved cloud-eligible chat', async () => {
  const withCodexAccess = vi.fn()
  const { bridge, event, webContents, routeRequest, apiRequest } = setupBridge(vi.fn(), { withCodexAccess })
  event.senderFrame = {}
  expect(await bridge.sendCodexMessage(documentId, codexInput)).toEqual({ status: 'failed' })
  event.senderFrame = webContents.mainFrame
  expect(await bridge.sendCodexMessage('bad-id', codexInput)).toEqual({ status: 'invalid' })
  for (const change of [{ chatId: '../' }, { accountKey: '' }, { model: 1 }, { prompt: ' ' }, { prompt: 'x'.repeat(64001) }]) {
    expect(await bridge.sendCodexMessage(documentId, { ...codexInput, ...change })).toEqual({ status: 'invalid' })
  }
  expect(routeRequest).not.toHaveBeenCalled()
  for (const data of [{ exists: false, localOnly: true }, { exists: true, localOnly: false }, {}, null]) {
    routeRequest.mockResolvedValueOnce({ data: { ...data, projectId } })
    expect(await bridge.sendCodexMessage(documentId, codexInput)).toEqual({ status: 'blocked' })
  }
  expect(withCodexAccess).not.toHaveBeenCalled()
  expect(apiRequest).not.toHaveBeenCalled()
})

test('Codex uses only the trusted identity, selected model, plan session and prompt', async () => {
  const plan = { accessToken: 'synthetic', signal: new AbortController().signal }
  const withCodexAccess = vi.fn(run => run(plan))
  const { bridge, sendCodexTurn, routeRequest, apiRequest, listCodexModels } = setupBridge(vi.fn(), { withCodexAccess })
  listCodexModels.mockResolvedValueOnce({ status: 'success', models: [] })
  sendCodexTurn.mockResolvedValueOnce({ status: 'success', text: 'Answer', threadId: projectId, outputTokens: 12, private: true })
  const result = bridge.sendCodexMessage(documentId, { ...codexInput, effort: 'high', speed: 'fast', instructions: 'override', token: 'fake', cwd: 'private' })
  expect(await bridge.listCodexModels()).toEqual({ status: 'success', models: [] })
  expect(await result).toStrictEqual({ status: 'success', text: 'Answer', outputTokens: 12 })
  expect(routeRequest).toHaveBeenCalledExactlyOnceWith(`desktop/chats/${chat}/route?workspace=coding&project_id=${projectId}`, { signal: expect.any(AbortSignal) })
  expect(withCodexAccess).toHaveBeenCalledWith(expect.any(Function), {
    turn: { accountKey: turn, model, effort: 'high', speed: 'fast' }, loadModels: expect.any(Function),
  })
  expect(sendCodexTurn).toHaveBeenCalledExactlyOnceWith({ ...plan, signal: expect.any(AbortSignal) }, {
    onDelta: expect.any(Function),
    onFinishing: expect.any(Function),
    verbosity: 'low',
    model, prompt: codexInput.prompt, effort: 'high', speed: 'fast',
    instructions: expect.stringContaining(readFileSync('../../shared/redstein-identity.txt', 'utf8').trim()),
  })
  expect(sendCodexTurn.mock.calls[0][1].instructions).toContain('short summary')
  expect(sendCodexTurn.mock.calls[0][1].instructions).not.toContain(askInstructions)
  sendCodexTurn.mockResolvedValueOnce({ status: 'success', text: ' ' })
  expect(await bridge.sendCodexMessage(documentId, codexInput)).toEqual({ status: 'invalid' })
  sendCodexTurn.mockRejectedValueOnce(new Error('private'))
  expect(await bridge.sendCodexMessage(documentId, codexInput)).toEqual({ status: 'failed' })
  expect(apiRequest).not.toHaveBeenCalled()
})

const savedCodex = {
  provider: 'openai', connection: 'chatgpt', mode: 'codex', model, accountKey: turn,
  localOnly: false, codexThreadId: projectId,
  exchanges: [{ id: fileId, connection: 'chatgpt', model, question: 'First', reply: 'Answer' }],
}

const apiCodex = { chatId: chat, projectId, workspace: 'coding', model, connection: 'openai-api', prompt: 'Hello' }
const grantRoute = 'desktop/codex-api/turns'
const releaseGrant = { method: 'DELETE', headers: { Authorization: 'Bearer synthetic-grant' } }

function contextProject(supportsRepositoryTools) {
  const root = mkdtempSync(join(tmpdir(), 'redstein-send-'))
  onTestFinished(() => rmSync(root, { recursive: true, force: true }))
  const source = join(root, 'app')
  mkdirSync(join(source, 'src'), { recursive: true })
  writeFileSync(join(source, 'src', 'selected.ts'), 'const selectedValue = 42')
  writeFileSync(join(source, 'private.txt'), 'unselected content')
  writeFileSync(join(root, 'outside.txt'), 'outside content')
  const apiRequest = vi.fn(async route => {
    if (route === repositoryRoute) return { data: { ...settings, paths: [source] } }
    if (route === grantRoute) return { data: { token: 'synthetic-grant' } }
    return { data: { title: 'Saved' } }
  })
  const withCodexAccess = vi.fn(run => run({ signal: new AbortController().signal }))
  return { ...setupBridge(apiRequest, { withCodexAccess }, supportsRepositoryTools), root, source,
    contextFiles: [{ source, path: 'src/selected.ts', reviewedText: 'const selectedValue = 42' }] }
}

function checkSelectedPrompt(prompt, question, root) {
  expect(prompt).toContain(question)
  expect(prompt).toContain('src/selected.ts')
  expect(prompt).toContain('const selectedValue = 42')
  expect(prompt).not.toContain(root.split('\\').at(-1))
  expect(prompt).not.toContain('unselected content')
}

test.each(['openai-api', 'ollama', 'ollama-uncensored'])(
  '%s offers review before authorizing or saving trust', async connection => {
    const { bridge, apiRequest, sendCodexTurn } = setupBridge(vi.fn(), undefined, supportsRepositoryTools)
    const result = await bridge.codingRepository.explore(projectId, turn, settings.paths, codexInput.prompt, [], {
      mode: 'trust', cloudConsent: true, identity: 'fixture', destination: { connection }, chatId: chat,
    })
    expect(result).toEqual({ error: 'Repository tools are unavailable for this connection. Choose Review files to continue.' })
    expect(apiRequest).not.toHaveBeenCalled()
    expect(sendCodexTurn).not.toHaveBeenCalled()
  })

test.runIf(process.platform === 'win32')('Codex via ChatGPT receives only the question and the empty second source number', async () => {
  const { bridge, root, source, chatGPTSignIn, apiRequest, sendCodexTurn } = contextProject(supportsRepositoryTools)
  const empty = join(root, 'empty')
  mkdirSync(empty)
  const destination = { connection: 'chatgpt', accountKey: turn }
  chatGPTSignIn.account = async () => ({ planAccess: true })
  chatGPTSignIn.modelPreference = async () => ({ accountKey: turn })
  apiRequest.mockImplementation(async route => route === repositoryRoute
    ? { data: { ...settings, paths: [source, empty] } } : { data: { trust: null } })
  const repository = bridge.codingRepository
  const { identity } = await repository.access(projectId, destination)
  expect(await repository.explore(projectId, turn, [empty], codexInput.prompt, [], {
    mode: 'trust', cloudConsent: false, identity, destination, chatId: chat,
  })).toHaveProperty('error')
  expect(apiRequest.mock.calls.some(([, options]) => options?.method === 'PUT')).toBe(false)
  const grant = await repository.explore(projectId, turn, [empty], codexInput.prompt, [], {
    mode: 'once', cloudConsent: true, identity, destination, chatId: chat,
  })
  expect(grant).toEqual({ accessId: expect.any(String) })
  let listing
  sendCodexTurn.mockImplementationOnce(async (_, input) => {
    listing = await input.executeTool('list_directory', { source: 2, path: '' })
    return { status: 'success', text: 'OK', threadId: chat }
  })
  const forged = { repositoryTools: [{ name: 'write_file' }], dynamicTools: [{ name: 'exec_command' }] }
  expect(await bridge.sendCodexMessage(documentId, { ...codexInput, ...grant, ...forged })).toHaveProperty('status', 'success')
  const input = sendCodexTurn.mock.lastCall[1]
  expect(input.prompt).toBe(codexInput.prompt + '\n\nApproved repository source numbers: 2')
  expect(listing).toEqual({ entries: [], limited: false })
  expect(input.executeTool).toBeTypeOf('function')
  expect(await input.allowed()).toBe(false)
  expect(input.toolActive()).toBe(false)
  expect(input.toolDeadline).toEqual(expect.any(Number))
  expect(input).not.toHaveProperty('accessId')
  const params = createTextTurn(input, 'openai_chatgpt_plan').start.params
  expect(params.dynamicTools.map(tool => tool.name)).toEqual(['list_directory', 'read_file', 'search_code'])
  expect(JSON.stringify(params)).not.toContain(grant.accessId)
  expect(JSON.stringify(params)).not.toContain(JSON.stringify(root).slice(1, -1))

  apiRequest.mockResolvedValueOnce({ data: { title: 'Saved' } })
  const save = () => bridge.desktopChats.save(chat, documentId, codexInput.prompt, 'OK', model, [], projectId,
    { ...destination, mode: 'codex', workspace: 'coding' })
  expect(await save()).toEqual({ title: 'Saved' })
  expect(await save()).toHaveProperty('error')
  const writes = apiRequest.mock.calls.filter(([, options]) => options?.method === 'PUT')
  expect(writes).toHaveLength(1)
  expect(JSON.parse(writes[0][1].body)).toMatchObject({ question: codexInput.prompt, reply: 'OK', codexThreadId: chat })
  expect(writes[0][1].body).not.toContain(grant.accessId)
  apiRequest.mockResolvedValueOnce({ data: {
    ...savedCodex, projectId, codexThreadId: chat,
    exchanges: [{ id: documentId, model, connection: 'chatgpt', question: codexInput.prompt, reply: 'OK' }],
  } })
  sendCodexTurn.mockResolvedValueOnce({ status: 'success', text: 'OK', threadId: fileId })
  expect(await bridge.sendCodexMessage(fileId, {
    ...codexInput, ...forged, executeTool: true, previousTurnId: documentId, prompt: 'Continue',
  }))
    .toHaveProperty('status', 'success')
  const next = sendCodexTurn.mock.lastCall[1]
  expect(next.history).toEqual([{ role: 'user', content: codexInput.prompt }, { role: 'assistant', content: 'OK' }])
  expect(next).not.toHaveProperty('executeTool')
  expect(createTextTurn(next, 'openai_chatgpt_plan').start.params.dynamicTools).toEqual([])
})

test('Ask Redstein rejects repository grants before routing a request', async () => {
  const { bridge, routeRequest } = setupBridge()
  const input = { ...legacyInput, accessId: fileId }
  expect(await bridge.sendCodexMessage(documentId, input)).toHaveProperty('status', 'invalid')
  expect(await bridge.askChatGPT(documentId, input)).toHaveProperty('error')
  expect(routeRequest).not.toHaveBeenCalled()
})

async function accessProject() {
  const project = contextProject(connection => connection === 'openai-api')
  const { bridge, apiRequest, source } = project
  const repository = bridge.codingRepository
  const original = apiRequest.getMockImplementation()
  let trust = null
  const api = { accountKey: 'a'.repeat(64), label: 'API key ending 1234' }
  apiRequest.mockImplementation(async (route, options) => {
    if (route.endsWith('/repository/api-identity?workspace=coding')) return { data: api }
    if (route.endsWith('/repository/trust?workspace=coding')) {
      if (options?.method === 'PUT') trust = JSON.parse(options.body)
      if (options?.method === 'DELETE') trust = null
      return { data: { trust } }
    }
    return original(route, options)
  })
  const destination = { connection: 'openai-api' }
  const { identity } = await repository.access(projectId, destination)
  const explore = (mode, cloudConsent = true) => repository.explore(projectId, turn, [source], apiCodex.prompt, [], {
    mode, cloudConsent, identity, destination, chatId: chat,
  })
  const send = (grant, changes) => bridge.sendCodexMessage(documentId, { ...apiCodex, ...grant, ...changes })
  return { ...project, repository, explore, send, api, destination }
}

test.runIf(process.platform === 'win32')('Allow once binds the question, chat and destination to one send', async () => {
  const { explore, send, repository, sendCodexTurn, contextFiles } = await accessProject()
  expect(await explore('once', false)).toHaveProperty('error')
  expect(await explore('trusted')).toHaveProperty('error')
  const grant = await explore('once')
  expect(grant).toEqual({ accessId: expect.any(String) })
  expect(await repository.trust(projectId)).toEqual({ trust: null })
  expect(await send(grant, { chatId: fileId })).toHaveProperty('status', 'context-error')
  expect(await send(grant, { prompt: 'Another question' })).toHaveProperty('status', 'context-error')
  expect(await send(grant)).toHaveProperty('status', 'context-error')
  expect(await send(await explore('once'), { contextFiles })).toHaveProperty('status', 'context-error')
  expect(sendCodexTurn).not.toHaveBeenCalled()
  const retry = await explore('once')
  sendCodexTurn.mockResolvedValueOnce({ status: 'success', text: 'OK', threadId: chat })
  expect(await send(retry)).toHaveProperty('status', 'success')
  expect(sendCodexTurn.mock.lastCall[1].prompt).toBe(apiCodex.prompt + '\n\nApproved repository source numbers: 1')
  expect(await send(retry)).toHaveProperty('status', 'context-error')
  expect(sendCodexTurn).toHaveBeenCalledTimes(1)
})

test.runIf(process.platform === 'win32')('a simulated Coding provider can use tools only during the approved turn', async () => {
  const { explore, send, sendCodexTurn, source } = await accessProject()
  const grant = await explore('once')
  const args = { source: 1, path: '' }
  let execute
  const results = []
  sendCodexTurn.mockImplementationOnce(async (_, input) => {
    execute = input.executeTool
    results.push(await execute('list_directory', args))
    const search = await execute('search_code', { ...args, query: 'selectedValue' })
    results.push(search)
    const { path, line } = search.matches[0]
    results.push(await execute('read_file', { source: 1, path, startLine: line, endLine: line }))
    return { status: 'success', text: 'OK', threadId: chat }
  })
  expect(await send(grant)).toHaveProperty('status', 'success')
  expect(sendCodexTurn.mock.lastCall[1]).not.toHaveProperty('repositoryTools')
  expect(results[0].entries).toContainEqual({ kind: 'directory', name: 'src' })
  expect(results[1].matches).toMatchObject([{ path: 'src/selected.ts', line: 1 }])
  expect(results[2].text).toBe('const selectedValue = 42')
  expect(await execute('list_directory', args)).toHaveProperty('error')
  const manual = [{ source, path: 'src/selected.ts', reviewedText: results[2].text }]
  sendCodexTurn.mockResolvedValueOnce({ status: 'success', text: 'OK', threadId: chat })
  expect(await send({ contextFiles: manual })).toHaveProperty('status', 'success')
  expect(sendCodexTurn.mock.lastCall[1]).not.toHaveProperty('executeTool')
})

test.runIf(process.platform === 'win32')('the tool checks the API identity again before returning file text', async () => {
  const { explore, send, sendCodexTurn, api } = await accessProject()
  const grant = await explore('once')
  const openFile = fsPromises.open
  const open = vi.spyOn(fsPromises, 'open')
  onTestFinished(() => open.mockRestore())
  let result
  sendCodexTurn.mockImplementationOnce(async (_, input) => {
    open.mockImplementationOnce(async (...args) => {
      api.accountKey = 'b'.repeat(64)
      return openFile(...args)
    })
    result = await input.executeTool('read_file', { source: 1, path: 'src/selected.ts' })
    return { status: 'failed' }
  })
  await send(grant)
  expect(api.accountKey).toBe('b'.repeat(64))
  expect(result).toEqual({ error: expect.any(String) })
})

test.runIf(process.platform === 'win32')('trust binds folders and the API identity while reads use the latest file', async () => {
  const { source, repository, explore, send, api, destination, sendCodexTurn } = await accessProject()
  const first = await explore('trust')
  expect((await repository.access(projectId, destination)).trusted).toEqual([source])
  expect(await repository.revokeTrust(projectId)).toEqual({ trust: null })
  expect(await send(first)).toHaveProperty('status', 'context-error')
  expect(await explore('trusted', false)).toHaveProperty('error')
  const second = await explore('trust')
  writeFileSync(join(source, 'src', 'selected.ts'), 'changed')
  let read
  sendCodexTurn.mockImplementationOnce(async (_, input) => {
    read = await input.executeTool('read_file', { source: 1, path: 'src/selected.ts' })
    return { status: 'success', text: 'OK', threadId: chat }
  })
  expect(await send(second)).toHaveProperty('status', 'success')
  expect(read.text).toBe('changed')
  const third = await explore('trusted', false)
  expect(third.accessId).toEqual(expect.any(String))
  api.accountKey = 'b'.repeat(64)
  expect(await send(third)).toHaveProperty('status', 'context-error')
  expect(sendCodexTurn).toHaveBeenCalledTimes(1)
})

test.runIf(process.platform === 'win32')('revoking while API access is being prepared blocks delivery', async () => {
  const { repository, explore, send, apiRequest, sendCodexTurn } = await accessProject()
  const grant = await explore('trust')
  const original = apiRequest.getMockImplementation()
  apiRequest.mockImplementation(async (route, options) => {
    if (route === grantRoute && options.method === 'POST') await repository.revokeTrust(projectId)
    return original(route, options)
  })
  expect(await send(grant)).toHaveProperty('status', 'context-error')
  expect(sendCodexTurn).not.toHaveBeenCalled()
  expect(apiRequest).toHaveBeenCalledWith(grantRoute, releaseGrant)
})

test.runIf(process.platform === 'win32')('exploration reports counts locally and sends only the reviewed subset', async () => {
  const { bridge, root, source, apiRequest, sendCodexTurn } = contextProject()
  writeFileSync(join(source, 'README.md'), 'A sample project')
  const repository = bridge.codingRepository
  const progress = vi.fn()
  const unsubscribe = repository.onExploreProgress(progress)
  const question = 'What can you say about this repo?'
  const result = await repository.explore(projectId, turn, [source], question, [])
  expect(result.files).toHaveLength(2)
  expect(progress).toHaveBeenLastCalledWith({
    requestId: turn, folders: result.folders, selected: 2, skipped: result.skipped,
  })
  unsubscribe()
  progress.mockClear()
  await repository.explore(projectId, fileId, [source], question, [])
  expect(progress).not.toHaveBeenCalled()
  expect(sendCodexTurn).not.toHaveBeenCalled()
  expect(apiRequest.mock.calls.every(([route]) => route === repositoryRoute)).toBe(true)

  const contextFiles = result.files.filter(file => file.path === 'src/selected.ts')
  sendCodexTurn.mockResolvedValueOnce({ status: 'success', text: 'OK', threadId: chat })
  await bridge.sendCodexMessage(documentId, { ...apiCodex, prompt: question, contextFiles })
  const { prompt } = sendCodexTurn.mock.lastCall[1]
  checkSelectedPrompt(prompt, question, root)
  expect(prompt).not.toContain('A sample project')
  expect(prompt).toContain('Cite relevant paths')
})

test.runIf(process.platform === 'win32').each(['chatgpt', 'openai-api'])(
  'Coding sends selected files to %s only for the current turn', async connection => {
    const { bridge, apiRequest, sendCodexTurn, root, contextFiles } = contextProject()
    const updates = vi.fn()
    bridge.onRedsteinUpdate(updates)
    const input = connection === 'chatgpt' ? codexInput : apiCodex
    sendCodexTurn.mockResolvedValueOnce({ status: 'success', text: 'OK', threadId: chat })
      .mockResolvedValueOnce({ status: 'success', text: 'Next', threadId: projectId })
    expect(await bridge.sendCodexMessage(documentId, { ...input, contextFiles })).toEqual({ status: 'success', text: 'OK' })
    expect(updates.mock.calls).toEqual([
      [documentId, { status: 'verifying' }], [documentId, { status: 'reading' }], [documentId, { status: 'requesting' }],
    ])
    checkSelectedPrompt(sendCodexTurn.mock.lastCall[1].prompt, input.prompt, root)
    expect(sendCodexTurn.mock.lastCall[1]).not.toHaveProperty('repositoryTools')
    expect(sendCodexTurn.mock.lastCall[1]).not.toHaveProperty('executeTool')
    const options = { connection, mode: 'codex', workspace: 'coding', accountKey: input.accountKey }
    expect(await bridge.desktopChats.save(chat, documentId, input.prompt, 'OK', model, [], projectId, options))
      .toEqual({ title: 'Saved' })
    const saved = JSON.parse(apiRequest.mock.lastCall[1].body)
    expect(saved).toMatchObject({ question: input.prompt, attachments: [] })
    expect(JSON.stringify(apiRequest.mock.calls)).not.toContain('selectedValue')
    apiRequest.mockResolvedValueOnce({ data: {
      ...savedCodex, projectId, connection, accountKey: input.accountKey, codexThreadId: chat,
      exchanges: [{ id: documentId, model, connection, question: saved.question, reply: saved.reply }],
    } })
    expect(await bridge.sendCodexMessage(fileId, { ...input, previousTurnId: documentId, prompt: 'Continue' }))
      .toHaveProperty('status', 'success')
    expect(sendCodexTurn.mock.lastCall[1]).toMatchObject({ prompt: 'Continue', history: [
      { role: 'user', content: input.prompt }, { role: 'assistant', content: 'OK' },
    ] })
    expect(apiRequest.mock.calls.filter(([route]) => route === repositoryRoute)).toHaveLength(1)
  })

test.runIf(process.platform === 'win32')('Coding opens only the reviewed file for reading and leaves files intact', async () => {
  const { bridge, sendCodexTurn, root, source, contextFiles } = contextProject()
  const selected = join(source, 'src', 'selected.ts')
  const files = [selected, join(source, 'private.txt'), join(root, 'outside.txt')]
  const before = files.map(path => readFileSync(path))
  const open = vi.spyOn(fsPromises, 'open')
  onTestFinished(() => open.mockRestore())
  sendCodexTurn.mockResolvedValue({ status: 'success', text: 'Done', threadId: chat })
  expect(await bridge.sendCodexMessage(documentId, { ...codexInput, contextFiles })).toHaveProperty('status', 'success')
  expect(open).toHaveBeenCalledExactlyOnceWith(selected, 'r')
  expect(files.map(path => readFileSync(path))).toEqual(before)
})

test.runIf(process.platform === 'win32')('Coding rechecks revoked sources and refuses links even with matching text', async () => {
  const { bridge, root, source, apiRequest, sendCodexTurn, contextFiles } = contextProject()
  const { path, reviewedText } = contextFiles[0]
  expect(await bridge.codingRepository.preview(projectId, source, path)).toEqual({ text: reviewedText })
  apiRequest.mockResolvedValueOnce({ data: { ...settings, paths: [] } })
  const open = vi.spyOn(fsPromises, 'open')
  onTestFinished(() => open.mockRestore())
  expect(await bridge.sendCodexMessage(documentId, { ...apiCodex, contextFiles })).toHaveProperty('status', 'context-error')
  const other = join(root, 'other')
  mkdirSync(other)
  writeFileSync(join(other, 'copy.ts'), reviewedText)
  symlinkSync(other, join(source, 'junction'), 'junction')
  linkSync(join(other, 'copy.ts'), join(source, 'linked.ts'))
  for (const name of ['junction/copy.ts', 'linked.ts']) {
    const linked = [{ source, path: name, reviewedText }]
    expect(await bridge.sendCodexMessage(documentId, { ...apiCodex, contextFiles: linked })).toHaveProperty('status', 'context-error')
  }
  expect(open).not.toHaveBeenCalled()
  expect(apiRequest.mock.calls.every(([route]) => route === repositoryRoute)).toBe(true)
  expect(sendCodexTurn).not.toHaveBeenCalled()
})

test.runIf(process.platform === 'win32').each(['stop', 'navigation'])(
  'Coding cancels file reads on %s during source verification', async action => {
    const { bridge, apiRequest, sendCodexTurn, source, contextFiles, webContents } = contextProject()
    const open = vi.spyOn(fsPromises, 'open')
    onTestFinished(() => open.mockRestore())
    const lookup = Promise.withResolvers()
    const updates = vi.fn()
    bridge.onRedsteinUpdate(updates)
    apiRequest.mockReturnValueOnce(lookup.promise)
    const pending = bridge.sendCodexMessage(documentId, { ...apiCodex, contextFiles })
    await vi.waitFor(() => expect(apiRequest.mock.calls[0]?.[0]).toBe(repositoryRoute))
    const stopping = action === 'stop' ? bridge.stopRedstein(documentId) : undefined
    if (action === 'navigation') webContents.mainFrame = {}
    lookup.resolve({ data: { ...settings, paths: [source] } })
    await stopping
    expect(await pending).not.toHaveProperty('status', 'success')
    expect(updates.mock.calls).toEqual([[documentId, { status: 'verifying' }], [documentId, { status: 'reading' }]])
    expect(apiRequest).toHaveBeenCalledOnce()
    expect(open).not.toHaveBeenCalled()
    expect(sendCodexTurn).not.toHaveBeenCalled()
  })

test.runIf(process.platform === 'win32')('Coding rejects an invalid file set before any inference or API grant', async () => {
  const { bridge, apiRequest, sendCodexTurn, root, source, contextFiles } = contextProject()
  writeFileSync(join(source, 'binary'), Buffer.from([0, 1]))
  writeFileSync(join(source, 'large'), 'x'.repeat(48000))
  const fetch = vi.fn()
  vi.stubGlobal('fetch', fetch)
  for (const bad of [
    { source: root, path: 'outside.txt', reviewedText: 'outside content' },
    { source, path: '../outside.txt', reviewedText: 'outside content' }, contextFiles[0],
    { source, path: 'missing', reviewedText: '' }, { source, path: 'binary', reviewedText: '' },
    { source, path: 'large', reviewedText: 'x'.repeat(48000) }, { source, path: 'private.txt' },
  ]) {
    const files = [...contextFiles, bad]
    expect(await bridge.sendCodexMessage(documentId, { ...apiCodex, contextFiles: files }))
      .toHaveProperty('status', 'context-error')
    expect(await bridge.askLlama(turn, { chatId: chat, workspace: 'coding', projectId,
      connection: 'llama-cpp', model: fileId, prompt: 'Review', contextFiles: files })).toHaveProperty('error')
  }
  const tooMany = Array.from({ length: 11 }, (_, index) => {
    const path = index + '.txt'
    writeFileSync(join(source, path), 'small')
    return { source, path, reviewedText: 'small' }
  })
  expect(await bridge.sendCodexMessage(documentId, { ...apiCodex, contextFiles: tooMany })).toHaveProperty('status', 'context-error')
  expect(await bridge.sendCodexMessage(documentId, { ...apiCodex, contextFiles, prompt: 'x'.repeat(64000) }))
    .toHaveProperty('status', 'context-limit')
  writeFileSync(join(source, 'src', 'selected.ts'), 'changed after review')
  expect(await bridge.sendCodexMessage(documentId, { ...apiCodex, contextFiles }))
    .toMatchObject({ status: 'context-error', error: expect.stringContaining('changed') })
  expect(apiRequest.mock.calls.every(([route]) => route === repositoryRoute)).toBe(true)
  expect(fetch).not.toHaveBeenCalled()
  expect(sendCodexTurn).not.toHaveBeenCalled()
})

test('Ask Redstein cannot submit Coding context references', async () => {
  const { bridge, apiRequest, sendCodexTurn } = setupBridge()
  const contextFiles = [{ source: settings.paths[0], path: 'private.txt', reviewedText: 'local only' }]
  expect(await bridge.sendCodexMessage(documentId, { ...legacyInput, previousTurnId: fileId, contextFiles }))
    .toHaveProperty('status', 'invalid')
  expect(await bridge.askLlama(turn, { chatId: chat, connection: 'llama-cpp', model: fileId, prompt: 'Q', contextFiles }))
    .toHaveProperty('error')
  expect(apiRequest).not.toHaveBeenCalled()
  expect(sendCodexTurn).not.toHaveBeenCalled()
})

test('Coding validates API speed before issuing a grant and passes the same speed to Codex', async () => {
  const { bridge, apiRequest, sendCodexTurn } = setupBridge()
  const send = speed => bridge.sendCodexMessage(documentId, { ...apiCodex, speed })
  expect(await send('fast')).toEqual({ status: 'invalid' })
  apiRequest.mockResolvedValueOnce({ data: { ...models, speed_tiers: { [model]: ['fast', 'other'], hidden: ['fast'] } } })
  expect(await bridge.listOpenAIModels()).toEqual({ ...models, speed_tiers: { [model]: ['fast'] } })
  expect(await send('ultrafast')).toEqual({ status: 'invalid' })
  expect(await send('other')).toEqual({ status: 'invalid' })
  expect(sendCodexTurn).not.toHaveBeenCalled()
  apiRequest.mockResolvedValueOnce({ data: { token: 'synthetic-grant' } }).mockResolvedValueOnce({ data: {} })
  sendCodexTurn.mockResolvedValueOnce({ status: 'success', text: 'OK', threadId: chat })
  expect(await send('fast')).toEqual({ status: 'success', text: 'OK' })
  expect(JSON.parse(apiRequest.mock.calls.at(-2)[1].body).speed).toBe('fast')
  expect(sendCodexTurn.mock.lastCall[1].speed).toBe('fast')
})

test.each([
  ['failed', { cancelled: true, speedRejected: true }, 'speed-unavailable'],
  ['failed', { cancelled: true }, 'failed'],
  ['failed', { cancelled: true, speedRejected: 'true' }, 'failed'],
  ['interrupted', { cancelled: true, speedRejected: true }, 'interrupted'],
])('Coding maps a %s API turn with grant cleanup %j to %s', async (status, cleanup, expected) => {
  const { bridge, apiRequest, sendCodexTurn } = setupBridge()
  apiRequest.mockResolvedValueOnce({ data: { ...models, speed_tiers: { [model]: ['fast'] } } })
  await bridge.listOpenAIModels()
  apiRequest.mockResolvedValueOnce({ data: { token: 'synthetic-grant' } })
    .mockResolvedValueOnce({ data: { ...cleanup, message: 'private' } })
  sendCodexTurn.mockResolvedValueOnce({ status, message: 'private' })
  const result = await bridge.sendCodexMessage(documentId, { ...apiCodex, speed: 'fast' })
  expect(result).toStrictEqual({ status: expected })
  expect(sendCodexTurn).toHaveBeenCalledOnce()
  expect(apiRequest.mock.lastCall).toEqual([grantRoute, releaseGrant])
})

test('Coding checks API effort against the cached model, scopes the grant and verifies the saved effort', async () => {
  const { bridge, apiRequest, sendCodexTurn } = setupBridge()
  const send = effort => bridge.sendCodexMessage(documentId, { ...apiCodex, effort })
  expect(await send('high')).toEqual({ status: 'invalid' })
  apiRequest.mockResolvedValueOnce({ data: { models: [model], reasoning_efforts: { [model]: ['high'] } } })
  await bridge.listOpenAIModels()
  expect(await send('low')).toEqual({ status: 'invalid' })
  expect(await send('invalid')).toEqual({ status: 'invalid' })
  expect(sendCodexTurn).not.toHaveBeenCalled()
  apiRequest.mockResolvedValueOnce({ data: { token: 'synthetic-grant' } }).mockResolvedValueOnce({ data: {} })
  sendCodexTurn.mockResolvedValueOnce({ status: 'success', text: 'OK', threadId: chat })
  expect(await send('high')).toEqual({ status: 'success', text: 'OK' })
  expect(JSON.parse(apiRequest.mock.calls.at(-2)[1].body).effort).toBe('high')
  expect(sendCodexTurn.mock.lastCall[1].effort).toBe('high')
  const save = effort => bridge.desktopChats.save(chat, documentId, 'Hello', 'OK', model, [], projectId,
    { workspace: 'coding', mode: 'codex', connection: 'openai-api', effort })
  expect(await save('low')).toHaveProperty('error')
  apiRequest.mockResolvedValueOnce({ data: { title: 'Hello' } })
  expect(await save('high')).toEqual({ title: 'Hello' })
  expect(JSON.parse(apiRequest.mock.lastCall[1].body).effort).toBe('high')
})

test.each([undefined, fileId])('Codex API grants one isolated turn and verifies its scoped save after %s', async previousTurnId => {
  const withCodexAccess = vi.fn()
  const { bridge, apiRequest, sendCodexTurn } = setupBridge(vi.fn(), { withCodexAccess })
  const connection = 'openai-api'
  if (previousTurnId) apiRequest.mockResolvedValueOnce({ data: {
    ...savedCodex, projectId, connection, accountKey: null, exchanges: [{ ...savedCodex.exchanges[0], connection }],
  } })
  apiRequest.mockResolvedValueOnce({ data: { token: 'synthetic-grant' } }).mockResolvedValueOnce({ data: {} })
  sendCodexTurn.mockResolvedValueOnce({ status: 'success', text: 'OK', threadId: chat, outputTokens: 22, token: 'ignored' })
  expect(await bridge.sendCodexMessage(documentId, { ...apiCodex, previousTurnId, token: 'ignored' }))
    .toStrictEqual({ status: 'success', text: 'OK', outputTokens: 22 })
  expect(apiRequest.mock.calls.at(-2)).toEqual([grantRoute, {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ chatId: chat, projectId, model, previousTurnId }),
  }])
  expect(apiRequest.mock.lastCall).toEqual([grantRoute, releaseGrant])
  expect(withCodexAccess).not.toHaveBeenCalled()
  expect(sendCodexTurn).toHaveBeenCalledExactlyOnceWith({
    connection, accessToken: 'synthetic-grant', signal: expect.any(AbortSignal),
  }, expect.objectContaining({ model, prompt: 'Hello', instructions: expect.stringContaining('Codex via OpenAI API') }))
  if (previousTurnId) expect(sendCodexTurn.mock.calls[0][1].history).toEqual([
    { role: 'user', content: 'First' }, { role: 'assistant', content: 'Answer' },
  ])
  const save = value => bridge.desktopChats.save(chat, documentId, 'Hello', 'OK', model, [], projectId,
    { workspace: 'coding', mode: 'codex', connection: value, previousTurnId })
  expect(await save('chatgpt')).toHaveProperty('error')
  apiRequest.mockResolvedValueOnce({ data: { title: 'Hello' } })
  expect(await save(connection)).toEqual({ title: 'Hello' })
  expect(apiRequest.mock.lastCall[0]).toBe(`desktop/chats/${chat}/turns/${documentId}/codex-api?workspace=coding`)
  expect(JSON.parse(apiRequest.mock.lastCall[1].body)).toEqual({
    provider: 'openai', mode: 'codex', connection, projectId, model, question: 'Hello', reply: 'OK', attachments: [],
    codexThreadId: chat, previousTurnId, previousCodexThreadId: previousTurnId && projectId,
  })
})

test.each(['chatgpt', 'openai-api'])('Coding keeps verified %s history across model switches', async connection => {
  const withCodexAccess = vi.fn(run => run({ signal: new AbortController().signal }))
  const { bridge, apiRequest, sendCodexTurn } = setupBridge(vi.fn(), { withCodexAccess })
  const api = connection === 'openai-api'
  const input = { ...(api ? apiCodex : codexInput), previousTurnId: fileId }
  const first = { ...savedCodex.exchanges[0], connection, id: chat }
  const last = { ...first, id: fileId, model: 'previous', question: 'Second', reply: 'Next' }
  const saved = { ...savedCodex, projectId, connection, model: last.model, accountKey: api ? null : turn }
  for (const invalid of [{ ...first, model: ' ' }, { ...first, connection: 'ollama' }]) {
    apiRequest.mockResolvedValueOnce({ data: { ...saved, exchanges: [invalid, last] } })
    expect(await bridge.sendCodexMessage(documentId, input)).toEqual({ status: 'conflict' })
  }
  apiRequest.mockResolvedValueOnce({ data: { ...saved, model, exchanges: [first, last] } })
  expect(await bridge.sendCodexMessage(documentId, input)).toEqual({ status: 'conflict' })
  expect(sendCodexTurn).not.toHaveBeenCalled()
  apiRequest.mockResolvedValueOnce({ data: { ...saved, exchanges: [first, last] } })
  if (api) apiRequest.mockResolvedValueOnce({ data: { token: 'synthetic-grant' } }).mockResolvedValueOnce({ data: {} })
  sendCodexTurn.mockResolvedValueOnce({ status: 'success', text: 'OK', threadId: chat })
  expect(await bridge.sendCodexMessage(documentId, input)).toHaveProperty('status', 'success')
  expect(sendCodexTurn.mock.lastCall[1]).toMatchObject({ model, history: [
    { role: 'user', content: 'First' }, { role: 'assistant', content: 'Answer' },
    { role: 'user', content: 'Second' }, { role: 'assistant', content: 'Next' },
  ] })
})

test('Codex API rejects mixed history and invalid grants, releasing the grant even on engine failure', async () => {
  const { bridge, apiRequest, sendCodexTurn, routeRequest } = setupBridge()
  const send = change => bridge.sendCodexMessage(documentId, { ...apiCodex, ...change })
  for (const change of [{ accountKey: turn }, { workspace: undefined }, { connection: 'other' }]) {
    expect(await send(change)).toEqual({ status: 'invalid' })
  }
  expect(routeRequest).not.toHaveBeenCalled()
  apiRequest.mockResolvedValueOnce({ data: { ...savedCodex, projectId } })
  expect(await send({ previousTurnId: fileId })).toEqual({ status: 'conflict' })
  expect(apiRequest).toHaveBeenCalledTimes(1)
  apiRequest.mockResolvedValueOnce({ error: 'No key' })
  expect(await send()).toEqual({ status: 'api-unavailable' })
  expect(sendCodexTurn).not.toHaveBeenCalled()
  apiRequest.mockResolvedValueOnce({ data: { token: 'synthetic-grant' } }).mockResolvedValueOnce({ data: {} })
  sendCodexTurn.mockRejectedValueOnce(new Error('private'))
  expect(await send()).toEqual({ status: 'failed' })
  expect(apiRequest.mock.lastCall).toEqual([grantRoute, releaseGrant])
})

test('Codex requires a verified Coding project before inference', async () => {
  const withCodexAccess = vi.fn()
  const { bridge, routeRequest, apiRequest } = setupBridge(vi.fn(), { withCodexAccess })
  for (const input of [legacyInput, { ...codexInput, projectId: undefined }, { ...codexInput, projectId: '../' }]) {
    expect(await bridge.sendCodexMessage(documentId, input)).toEqual({ status: 'project-required' })
  }
  expect(await bridge.sendCodexMessage(documentId, { ...codexInput, workspace: 'other' })).toEqual({ status: 'invalid' })
  expect(routeRequest).not.toHaveBeenCalled()
  for (const result of [{ error: 'Not found' }, { data: { exists: false, localOnly: false } }]) {
    routeRequest.mockResolvedValueOnce(result)
    expect(await bridge.sendCodexMessage(documentId, codexInput)).toEqual({ status: 'project-required' })
  }
  apiRequest.mockResolvedValueOnce({ data: { ...savedCodex, projectId: chat } })
  expect(await bridge.sendCodexMessage(documentId, { ...codexInput, previousTurnId: fileId }))
    .toEqual({ status: 'project-required' })
  expect(apiRequest).toHaveBeenCalledExactlyOnceWith(`desktop/chats/${chat}?workspace=coding`, { signal: expect.any(AbortSignal) })
  expect(withCodexAccess).not.toHaveBeenCalled()
})

test.each([undefined, fileId])('Coding binds the project through save with previous turn %s', async previousTurnId => {
  const withCodexAccess = vi.fn(run => run({ signal: new AbortController().signal }))
  const { bridge, apiRequest, sendCodexTurn } = setupBridge(vi.fn(), { withCodexAccess })
  if (previousTurnId) apiRequest.mockResolvedValueOnce({ data: { ...savedCodex, projectId } })
  sendCodexTurn.mockResolvedValueOnce({ status: 'success', text: 'Answer', threadId: chat })
  expect(await bridge.sendCodexMessage(documentId, { ...codexInput, previousTurnId })).toHaveProperty('status', 'success')
  apiRequest.mockClear()
  const save = (id, workspace) => bridge.desktopChats.save(chat, documentId, codexInput.prompt, 'Answer', model, [], id,
    { connection: 'chatgpt', mode: 'codex', accountKey: turn, previousTurnId, workspace })
  expect(await save(projectId, undefined)).toHaveProperty('error')
  expect(await save(undefined, 'coding')).toHaveProperty('error')
  expect(await save(fileId, 'coding')).toHaveProperty('error')
  expect(apiRequest).not.toHaveBeenCalled()
  apiRequest.mockResolvedValueOnce({ data: { mode: 'codex' } })
  expect(await save(projectId, 'coding')).toEqual({ mode: 'codex' })
  expect(apiRequest.mock.lastCall[0]).toBe(`desktop/chats/${chat}/turns/${documentId}/chatgpt?workspace=coding`)
  expect(JSON.parse(apiRequest.mock.lastCall[1].body)).toMatchObject({ projectId, mode: 'codex', codexThreadId: chat })
})

test('Codex restores only verified exchanges and keeps thread IDs in the main process through save retry', async () => {
  const api = vi.fn().mockResolvedValue({ data: savedCodex })
  const withCodexAccess = vi.fn(run => run({ signal: new AbortController().signal }))
  const { bridge, sendCodexTurn } = setupBridge(api, { withCodexAccess })
  const loaded = await bridge.desktopChats.load(chat)
  expect(loaded).not.toHaveProperty('codexThreadId')
  expect(loaded.mode).toBe('codex')
  const threadId = '01934c01-4140-7000-8000-000000000001'
  sendCodexTurn.mockResolvedValueOnce({ status: 'success', text: 'Second', threadId })
  const input = { ...legacyInput, previousTurnId: fileId, history: ['private'], threadId: chat }
  const updates = vi.fn()
  bridge.onRedsteinUpdate(updates)
  expect(await bridge.sendCodexMessage(documentId, input)).toStrictEqual({ status: 'success', text: 'Second' })
  expect(updates).not.toHaveBeenCalled()
  expect(api).toHaveBeenLastCalledWith(`desktop/chats/${chat}`, { signal: expect.any(AbortSignal) })
  expect(sendCodexTurn.mock.calls[0][1]).toMatchObject({
    verbosity: 'low', instructions: expect.stringContaining(askInstructions),
    threadId: projectId, history: [{ role: 'user', content: 'First' }, { role: 'assistant', content: 'Answer' }],
  })
  const options = { connection: 'chatgpt', mode: 'codex', accountKey: turn, previousTurnId: fileId, codexThreadId: chat }
  const save = reply => bridge.desktopChats.save(chat, documentId, input.prompt, reply, model, [], undefined, options)
  expect(await save('Changed')).toHaveProperty('error')
  expect(api).toHaveBeenCalledTimes(2)
  api.mockResolvedValueOnce({ error: 'offline' }).mockResolvedValueOnce({ data: { mode: 'codex' } })
  expect(await save('Second')).toEqual({ error: 'offline' })
  expect(await save('Second')).toEqual({ mode: 'codex' })
  expect(api.mock.lastCall[0]).toBe(`desktop/chats/${chat}/turns/${documentId}/chatgpt`)
  expect(JSON.parse(api.mock.lastCall[1].body)).toMatchObject({
    ...options, codexThreadId: threadId, previousCodexThreadId: projectId, question: input.prompt, reply: 'Second',
  })
  expect(sendCodexTurn).toHaveBeenCalledOnce()
})

test('Codex refuses mismatched, oversized and incomplete history before inference', async () => {
  const api = vi.fn()
  const withCodexAccess = vi.fn()
  const { bridge, sendCodexTurn } = setupBridge(api, { withCodexAccess })
  const input = { ...legacyInput, previousTurnId: fileId }
  const original = savedCodex.exchanges[0]
  for (const change of [
    { localOnly: true }, { mode: 'chat' }, { connection: 'ollama' }, { model: 'other' },
    { codexThreadId: 'invalid' }, { exchanges: [] }, { exchanges: [original, original] },
    { exchanges: [{ ...original, id: turn }] }, { exchanges: [{ ...original, reply: '' }] },
    { exchanges: [{ ...original, attachments: [{}] }] },
  ]) {
    api.mockResolvedValueOnce({ data: { ...savedCodex, ...change } })
    expect(await bridge.sendCodexMessage(documentId, input)).toEqual({ status: 'conflict' })
  }
  api.mockResolvedValueOnce({ data: { ...savedCodex, accountKey: chat } })
  expect(await bridge.sendCodexMessage(documentId, input)).toEqual({ status: 'unauthorized' })
  api.mockResolvedValueOnce({ data: { ...savedCodex, exchanges: [{ ...original, reply: 'a'.repeat(64000) }] } })
  expect(await bridge.sendCodexMessage(documentId, input)).toEqual({ status: 'context-limit' })
  expect(withCodexAccess).not.toHaveBeenCalled()
  expect(sendCodexTurn).not.toHaveBeenCalled()
})

function codingStart(id) {
  return [[id, { status: 'verifying' }], [id, { status: 'requesting' }]]
}

test('Coding streams text and finishing status only to the active request before releasing the chat lock', async () => {
  const session = new AbortController()
  const withCodexAccess = vi.fn(run => run({ signal: session.signal }))
  const { bridge, sendCodexTurn } = setupBridge(vi.fn(), { withCodexAccess })
  const updates = vi.fn()
  const unsubscribe = bridge.onRedsteinUpdate(updates)
  let finish
  sendCodexTurn.mockImplementationOnce(() => new Promise(resolve => { finish = resolve }))
  const pending = bridge.sendCodexMessage(documentId, codexInput)
  await vi.waitFor(() => expect(sendCodexTurn).toHaveBeenCalledOnce())
  const { onDelta, onFinishing } = sendCodexTurn.mock.calls[0][1]
  onDelta('One')
  onDelta({ private: true })
  onDelta(' two')
  onFinishing()
  expect(updates.mock.calls).toEqual([
    ...codingStart(documentId), [documentId, { delta: 'One' }], [documentId, { delta: ' two' }], [documentId, { status: 'finishing' }],
  ])
  expect(await bridge.askChatGPT(documentId, { ...codexInput, chatId: fileId })).toHaveProperty('error')
  expect(await bridge.desktopChats.lockLocal(chat)).toHaveProperty('error')
  finish({ status: 'success', text: 'One two', threadId: projectId })
  expect(await pending).toEqual({ status: 'success', text: 'One two' })
  onDelta('late')
  onFinishing()
  sendCodexTurn.mockImplementationOnce(async (_, input) => {
    session.abort()
    input.onDelta('disconnected')
    input.onFinishing()
    return { status: 'unauthorized' }
  })
  expect(await bridge.sendCodexMessage(fileId, codexInput)).toEqual({ status: 'unauthorized' })
  expect(updates).toHaveBeenCalledTimes(7)
  expect(updates.mock.calls.slice(-2)).toEqual(codingStart(fileId))
  unsubscribe()
})

test('Stop waits for Codex cleanup and isolates the next message from late output', async () => {
  const session = new AbortController()
  const withCodexAccess = vi.fn(run => run({ signal: session.signal }))
  const { bridge, sendCodexTurn, event, webContents } = setupBridge(vi.fn(), { withCodexAccess })
  const updates = vi.fn()
  bridge.onRedsteinUpdate(updates)
  let finish
  sendCodexTurn.mockImplementationOnce(() => new Promise(resolve => { finish = resolve }))
  const first = bridge.sendCodexMessage(documentId, codexInput)
  await vi.waitFor(() => expect(sendCodexTurn).toHaveBeenCalledOnce())
  const [{ signal }, { onDelta }] = sendCodexTurn.mock.calls[0]
  onDelta('partial')
  event.senderFrame = {}
  await bridge.stopRedstein(documentId)
  event.senderFrame = webContents.mainFrame
  await bridge.stopRedstein(fileId)
  expect(signal.aborted).toBe(false)

  const stopped = vi.fn()
  const stopping = bridge.stopRedstein(documentId).then(stopped)
  expect(signal.aborted).toBe(true)
  expect(session.signal.aborted).toBe(false)
  onDelta('late')
  expect(await bridge.desktopChats.lockLocal(chat)).toHaveProperty('error')
  expect(stopped).not.toHaveBeenCalled()
  finish({ status: 'success', text: 'stale answer' })
  await stopping
  expect(stopped).toHaveBeenCalledWith(undefined)
  sendCodexTurn.mockImplementationOnce(async (_, next) => {
    onDelta('still late')
    next.onDelta('fresh')
    return { status: 'success', text: 'fresh', threadId: projectId }
  })
  expect(await bridge.sendCodexMessage(fileId, codexInput)).toEqual({ status: 'success', text: 'fresh' })
  expect(await first).toEqual({ status: 'failed' })
  expect(updates.mock.calls).toEqual([
    ...codingStart(documentId), [documentId, { delta: 'partial' }], ...codingStart(fileId), [fileId, { delta: 'fresh' }],
  ])
})

test('stopping while ChatGPT checks the account prevents the Codex launch', async () => {
  let authorize
  const withCodexAccess = vi.fn(run => new Promise(resolve => { authorize = resolve })
    .then(() => run({ signal: new AbortController().signal })))
  const { bridge, sendCodexTurn } = setupBridge(vi.fn(), { withCodexAccess })
  const pending = bridge.sendCodexMessage(documentId, codexInput)
  await vi.waitFor(() => expect(withCodexAccess).toHaveBeenCalledOnce())
  const stopping = bridge.stopRedstein(documentId)
  authorize()
  await stopping
  expect(await pending).toEqual({ status: 'failed' })
  expect(sendCodexTurn).not.toHaveBeenCalled()
})

test('a manual first send after reconnection can refresh the cleared Codex catalog', async () => {
  const plan = { signal: new AbortController().signal }
  const withCodexAccess = vi.fn(async (run, access) => {
    const catalog = await access.loadModels(plan)
    return catalog.models.some(item => item.model === access.turn.model) ? run(plan) : { status: 'invalid' }
  })
  const { bridge, sendCodexTurn, listCodexModels } = setupBridge(vi.fn(), { withCodexAccess })
  listCodexModels.mockResolvedValue({ status: 'success', models: [{ model }] })
  sendCodexTurn.mockResolvedValueOnce({ status: 'success', text: 'Fresh', threadId: projectId })
  expect(await bridge.sendCodexMessage(documentId, codexInput)).toEqual({ status: 'success', text: 'Fresh' })
  expect(listCodexModels).toHaveBeenCalledOnce()
  expect(sendCodexTurn).toHaveBeenCalledOnce()
})

test('disconnect during a route lookup prevents a late Codex launch', async () => {
  const withCodexAccess = vi.fn()
  const disconnect = vi.fn(async () => ({ status: 'disconnected' }))
  const { bridge, routeRequest, sendCodexTurn } = setupBridge(vi.fn(), { withCodexAccess, disconnect })
  const route = Promise.withResolvers()
  routeRequest.mockReturnValueOnce(route.promise)
  const pending = bridge.sendCodexMessage(documentId, codexInput)
  const disconnected = bridge.chatGPTSignIn.disconnect()
  expect(routeRequest.mock.calls[0][1].signal.aborted).toBe(true)
  route.resolve({ data: { exists: false, localOnly: false } })
  expect(await disconnected).toStrictEqual({ status: 'disconnected' })
  expect(await pending).toStrictEqual({ status: 'unauthorized' })
  expect(withCodexAccess).not.toHaveBeenCalled()
  expect(sendCodexTurn).not.toHaveBeenCalled()
})

test('Codex allows distinct chats and disconnect waits for every plan turn while API work continues', async () => {
  const withCodexAccess = run => run({ signal: new AbortController().signal })
  const disconnect = async () => ({ status: 'disconnected' })
  const { bridge, sendCodexTurn, apiRequest } = setupBridge(vi.fn(), { withCodexAccess, disconnect })
  apiRequest.mockResolvedValueOnce({ data: models }).mockResolvedValueOnce({ data: { token: 'synthetic-grant' } })
    .mockResolvedValueOnce({ data: {} })
  await bridge.listOpenAIModels()
  const children = Array.from({ length: 3 }, () => Promise.withResolvers())
  for (const child of children) sendCodexTurn.mockReturnValueOnce(child.promise)
  const first = bridge.sendCodexMessage(documentId, codexInput)
  expect(await bridge.sendCodexMessage(fileId, codexInput)).toEqual({ status: 'busy' })
  const second = bridge.sendCodexMessage(fileId, { ...codexInput, chatId: fileId })
  await vi.waitFor(() => expect(sendCodexTurn).toHaveBeenCalledTimes(2))
  const api = bridge.sendCodexMessage(turn, { ...apiCodex, chatId: projectId })
  await vi.waitFor(() => expect(sendCodexTurn).toHaveBeenCalledTimes(3))
  const finished = vi.fn()
  const disconnected = bridge.chatGPTSignIn.disconnect().then(finished)
  expect(sendCodexTurn.mock.calls.map(([plan]) => plan.signal.aborted)).toEqual([true, true, false])
  children[0].resolve({ status: 'failed' })
  expect(await first).toEqual({ status: 'unauthorized' })
  expect(finished).not.toHaveBeenCalled()
  children[1].resolve({ status: 'failed' })
  await disconnected
  expect(await second).toEqual({ status: 'unauthorized' })
  children[2].resolve({ status: 'success', text: 'OK', threadId: documentId })
  expect(await api).toEqual({ status: 'success', text: 'OK' })
})

test('disconnect waits for Codex cleanup and ignores stale output and completion', async () => {
  const withCodexAccess = vi.fn(run => run({ signal: new AbortController().signal }))
  const disconnect = vi.fn(async () => ({ status: 'disconnected' }))
  const { bridge, sendCodexTurn, apiRequest } = setupBridge(vi.fn(), { withCodexAccess, disconnect })
  const updates = vi.fn()
  bridge.onRedsteinUpdate(updates)
  const child = Promise.withResolvers()
  sendCodexTurn.mockReturnValueOnce(child.promise)
  const pending = bridge.sendCodexMessage(documentId, codexInput)
  await vi.waitFor(() => expect(sendCodexTurn).toHaveBeenCalledOnce())
  const [{ signal }, { onDelta }] = sendCodexTurn.mock.calls[0]
  onDelta('partial')
  const finished = vi.fn()
  const disconnected = bridge.chatGPTSignIn.disconnect().then(finished)
  expect(signal.aborted).toBe(true)
  onDelta('late')
  expect(await bridge.testCodexConnection()).toEqual({ status: 'busy' })
  expect(finished).not.toHaveBeenCalled()
  child.resolve({ status: 'success', threadId: fileId, text: 'late' })
  await disconnected
  expect(finished).toHaveBeenCalledWith({ status: 'disconnected' })
  expect(await pending).toStrictEqual({ status: 'unauthorized' })
  expect(updates.mock.calls).toEqual([...codingStart(documentId), [documentId, { delta: 'partial' }]])
  expect(apiRequest).not.toHaveBeenCalled()
})

test('Codex interruption exposes only a status and releases the chat for manual recovery', async () => {
  const withCodexAccess = vi.fn(run => run({ signal: new AbortController().signal }))
  const { bridge, sendCodexTurn, apiRequest } = setupBridge(vi.fn(), { withCodexAccess })
  sendCodexTurn.mockResolvedValueOnce({ status: 'interrupted', text: 'partial', stderr: 'private' })
  expect(await bridge.sendCodexMessage(documentId, codexInput)).toStrictEqual({ status: 'interrupted' })
  expect(sendCodexTurn).toHaveBeenCalledOnce()
  sendCodexTurn.mockResolvedValueOnce({ status: 'success', text: 'Fresh', threadId: projectId })
  expect(await bridge.sendCodexMessage(fileId, { ...codexInput, prompt: 'Edited' }))
    .toStrictEqual({ status: 'success', text: 'Fresh' })
  expect(sendCodexTurn.mock.calls.map(([, input]) => input.prompt)).toEqual([codexInput.prompt, 'Edited'])
  expect(apiRequest).not.toHaveBeenCalled()
})

test('a replaced renderer receives no further Codex updates', async () => {
  const withCodexAccess = vi.fn(run => run({ signal: new AbortController().signal }))
  const { bridge, sendCodexTurn, webContents } = setupBridge(vi.fn(), { withCodexAccess })
  const updates = vi.fn()
  bridge.onRedsteinUpdate(updates)
  sendCodexTurn.mockImplementationOnce(async ({ signal }, { onDelta }) => {
    webContents.emit('did-start-navigation', { isMainFrame: true, isSameDocument: false })
    expect(signal.aborted).toBe(true)
    onDelta('late')
    return { status: 'success', text: 'late' }
  })
  expect(await bridge.sendCodexMessage(documentId, codexInput)).toEqual({ status: 'failed' })
  expect(updates.mock.calls).toEqual(codingStart(documentId))
})

test('Codex rejects a disconnected account even with a saved API key and renderer-supplied credentials', async () => {
  const api = vi.fn().mockResolvedValue({ data: { key_suffix: '1234' } })
  const signIn = createChatGPTSignIn({ storage: { load: async () => null } })
  const { bridge, testCodexPlan, testCodexConnection, listCodexModels } = setupBridge(api, signIn)
  expect(await bridge.openAISettings.status()).toEqual({ suffix: '1234' })
  api.mockClear()
  expect(await bridge.testCodexPlan('renderer-token')).toEqual({ status: 'unauthorized' })
  expect(await bridge.listCodexModels('renderer-token')).toEqual({ status: 'unauthorized' })
  expect(listCodexModels).not.toHaveBeenCalled()
  expect(testCodexPlan).not.toHaveBeenCalled()
  expect(testCodexConnection).not.toHaveBeenCalled()
  expect(api).not.toHaveBeenCalled()
})

test('Codex catalog requires the main frame and passes only model display fields', async () => {
  const entry = { id: 'first', model: 'sample', displayName: 'Sample' }
  const withCodexAccess = vi.fn().mockResolvedValueOnce({
    status: 'success', models: [{ ...entry, extra: 'private' }], accessToken: 'private',
  }).mockResolvedValueOnce({ status: 'success', models: [] })
  const { bridge, event, webContents, listCodexModels, apiRequest } = setupBridge(vi.fn(), { withCodexAccess })
  event.senderFrame = {}
  expect(await bridge.listCodexModels()).toEqual({ status: 'failed' })
  expect(withCodexAccess).not.toHaveBeenCalled()
  event.senderFrame = webContents.mainFrame
  const catalog = bridge.listCodexModels('renderer-token')
  expect(await bridge.testCodexPlan()).toEqual({ status: 'busy' })
  expect(await catalog).toStrictEqual({ status: 'success', models: [entry] })
  expect(withCodexAccess).toHaveBeenCalledExactlyOnceWith(listCodexModels, { includeModels: true, refresh: false })
  expect(await bridge.listCodexModels()).toStrictEqual({ status: 'success', models: [] })
  expect(apiRequest).not.toHaveBeenCalled()
})

test('Coding receives only display rows on manual refresh and clears them on disconnect', async () => {
  const entry = { id: 'one', model: 'first', displayName: 'First' }
  const { bridge } = setupBridge(vi.fn(), {
    withCodexAccess: async () => ({ status: 'success', models: [{ ...entry, extra: 'private' }] }),
    disconnect: async () => ({ status: 'disconnected' }),
  })
  const changed = vi.fn()
  const stop = bridge.onCodexModelsChanged(changed)
  await bridge.listCodexModels(false)
  expect(changed).not.toHaveBeenCalled()
  await bridge.listCodexModels(true)
  expect(changed).toHaveBeenCalledExactlyOnceWith({ status: 'success', models: [entry] })
  await bridge.chatGPTSignIn.disconnect()
  expect(changed).toHaveBeenLastCalledWith(undefined)
  stop()
  await bridge.listCodexModels(true)
  expect(changed).toHaveBeenCalledTimes(2)
})

test('reopening the picker shares a pending catalog without sharing it with another frame', async () => {
  const pending = Promise.withResolvers()
  const withCodexAccess = vi.fn().mockReturnValueOnce(pending.promise)
  const { bridge, event, webContents, listCodexModels } = setupBridge(vi.fn(), { withCodexAccess })
  const first = bridge.listCodexModels(true)
  const reopened = bridge.listCodexModels()
  expect(withCodexAccess).toHaveBeenCalledExactlyOnceWith(listCodexModels, { includeModels: true, refresh: true })
  event.senderFrame = {}
  expect(await bridge.listCodexModels()).toEqual({ status: 'failed' })
  event.senderFrame = webContents.mainFrame
  expect(await bridge.testCodexConnection()).toEqual({ status: 'busy' })
  pending.resolve({ status: 'success', models: [] })
  expect(await first).toEqual({ status: 'success', models: [] })
  expect(await reopened).toEqual({ status: 'success', models: [] })
  withCodexAccess.mockResolvedValueOnce({ status: 'timeout' })
  expect(await bridge.listCodexModels(true)).toEqual({ status: 'timeout' })
  expect(withCodexAccess).toHaveBeenCalledTimes(2)
})

test('Codex catalog hides malformed responses and failed results', async () => {
  const withCodexAccess = vi.fn()
  const { bridge } = setupBridge(vi.fn(), { withCodexAccess })
  for (const models of [null, [null], [{ id: 'id', model: 'sample', displayName: {} }]]) {
    withCodexAccess.mockResolvedValueOnce({ status: 'success', models })
    expect(await bridge.listCodexModels()).toEqual({ status: 'invalid' })
  }
  withCodexAccess.mockResolvedValueOnce({ status: 'unverified', models: ['private'] })
  expect(await bridge.listCodexModels()).toEqual({ status: 'unverified' })
  withCodexAccess.mockRejectedValueOnce(new Error('private'))
  expect(await bridge.listCodexModels()).toEqual({ status: 'failed' })
})

test('Codex plan checks share the local test lock and return only allowed statuses to the main frame', async () => {
  const withCodexAccess = vi.fn().mockResolvedValueOnce({ status: 'success', accessToken: 'private' })
    .mockResolvedValueOnce({ status: 'private' })
  const { bridge, event, webContents, testCodexPlan } = setupBridge(vi.fn(), { withCodexAccess })
  event.senderFrame = {}
  expect(await bridge.testCodexPlan()).toEqual({ status: 'failed' })
  expect(withCodexAccess).not.toHaveBeenCalled()
  event.senderFrame = webContents.mainFrame
  const first = bridge.testCodexPlan()
  expect(await bridge.testCodexConnection()).toEqual({ status: 'busy' })
  expect(await first).toEqual({ status: 'success' })
  expect(withCodexAccess).toHaveBeenCalledExactlyOnceWith(testCodexPlan)
  expect(await bridge.testCodexPlan()).toEqual({ status: 'failed' })
})

test('only the main frame can test one local Codex connection without renderer arguments', async () => {
  const { bridge, event, webContents, testCodexConnection, apiRequest, chatGPTSignIn } = setupBridge()
  event.senderFrame = {}
  expect(await bridge.testCodexConnection()).toEqual({ status: 'failed' })
  expect(testCodexConnection).not.toHaveBeenCalled()

  event.senderFrame = webContents.mainFrame
  testCodexConnection.mockResolvedValueOnce({ status: 'success', path: 'private', userAgent: 'private' })
  const first = bridge.testCodexConnection('other.exe', ['--listen', 'ws://example.invalid'])
  expect(await bridge.testCodexConnection()).toEqual({ status: 'busy' })
  expect(await first).toEqual({ status: 'success' })
  expect(testCodexConnection.mock.calls).toEqual([[]])
  expect(apiRequest).not.toHaveBeenCalled()
  expect(chatGPTSignIn.account).not.toHaveBeenCalled()
})

test('Codex connection failures hide private details and allow a fresh check', async () => {
  const { bridge, testCodexConnection } = setupBridge()
  testCodexConnection.mockRejectedValueOnce(new Error('private')).mockResolvedValueOnce({ status: 'private' })
  expect(await bridge.testCodexConnection()).toEqual({ status: 'failed' })
  expect(await bridge.testCodexConnection()).toEqual({ status: 'failed' })
  for (const status of ['missing', 'timeout', 'invalid', 'failed', 'busy', 'success']) {
    testCodexConnection.mockResolvedValueOnce({ status, stderr: 'private' })
    expect(await bridge.testCodexConnection()).toEqual({ status })
  }
})

test('Codex detection accepts no renderer options and shares only the current main-frame check', async () => {
  const { bridge, event, detectCodexCli, apiRequest, chatGPTSignIn } = setupBridge()
  const display = { status: 'available', version: '0.179.0-alpha.5.1' }
  detectCodexCli.mockResolvedValueOnce({ ...display, path: 'private' }).mockRejectedValueOnce(new Error('private'))
  const first = bridge.detectCodexCli('other.exe', 'app-server')
  const second = bridge.detectCodexCli()
  const frame = event.senderFrame
  event.senderFrame = {}
  expect(await bridge.detectCodexCli()).toEqual({ status: 'unavailable' })
  expect(await Promise.all([first, second])).toEqual([display, display])
  expect(detectCodexCli.mock.calls).toEqual([[]])
  event.senderFrame = frame
  expect(await bridge.detectCodexCli()).toEqual({ status: 'unavailable' })
  expect(detectCodexCli).toHaveBeenCalledTimes(2)
  expect(apiRequest).not.toHaveBeenCalled()
  expect(chatGPTSignIn.account).not.toHaveBeenCalled()
})

test('retires local provider and continuation channels and rejects stale saves and locks', async () => {
  const { bridge, handlers, apiRequest } = setupBridge()
  expect(bridge.askOllama).toBeUndefined()
  expect(bridge.listOllamaModels).toBeUndefined()
  for (const name of ['previewLlama', 'continueLlama', 'cancelLlama']) expect(bridge.desktopChats[name]).toBeUndefined()
  for (const name of ['ask-ollama', 'ollama-models', 'desktop-chat-preview-llama', 'desktop-chat-cancel-llama', 'desktop-chat-continue-llama']) {
    expect(handlers.has(name)).toBe(false)
  }
  for (const connection of ['ollama', 'ollama-uncensored']) {
    const scope = { workspace: 'coding', projectId, connection }
    expect(await bridge.desktopChats.lockLocal(chat, undefined, scope)).toHaveProperty('error')
    expect(await bridge.desktopChats.save(chat, turn, 'Q', 'A', 'old', undefined, projectId, scope)).toHaveProperty('error')
    expect(await bridge.desktopChats.save(chat, turn, 'Q', 'A', 'old', undefined, undefined, { connection })).toHaveProperty('error')
  }
  expect(apiRequest).not.toHaveBeenCalled()
})

test.runIf(process.platform === 'win32').each(['llama-cpp', 'llama-cpp-uncensored'])(
  '%s uses only reviewed Coding context and saves the original question', async connection => {
  const { bridge, root, contextFiles, runtime, apiRequest, routeRequest } = contextProject(supportsRepositoryTools)
  const options = { workspace: 'coding', connection }
  const input = { ...options, chatId: chat, projectId, model: fileId, prompt: 'Review', contextFiles }
  apiRequest.mockResolvedValueOnce({ data: { localOnly: true } })
  await bridge.desktopChats.lockLocal(chat, undefined, { ...options, projectId })
  expect(JSON.parse(apiRequest.mock.lastCall[1].body)).toEqual({ projectId, connection: options.connection })
  expect(await bridge.askLlama(turn, input)).toHaveProperty('error')
  routeRequest.mockResolvedValueOnce({ data: { exists: false, localOnly: true, projectId } })
  runtime.chat.mockResolvedValueOnce({ reply: 'OK' })
  expect(await bridge.askLlama(turn, input)).toEqual({ reply: 'OK' })
  expect(runtime.chat).toHaveBeenCalledOnce()
  checkSelectedPrompt(runtime.chat.mock.calls[0][0].prompt, input.prompt, root)
  const save = (question, project) => bridge.desktopChats.save(chat, turn, question, 'OK', fileId, undefined, project, options)
  expect(await save('Changed', projectId)).toHaveProperty('error')
  expect(await save('Review', documentId)).toHaveProperty('error')
  expect(await save('Review', projectId)).toEqual({ title: 'Saved' })
  expect(apiRequest.mock.lastCall[0]).toBe(`desktop/chats/${chat}/turns/${turn}/llama-cpp?workspace=coding`)
  expect(JSON.parse(apiRequest.mock.lastCall[1].body)).toEqual({
    question: 'Review', reply: 'OK', model: fileId, connection: options.connection, projectId,
  })
})

test.runIf(process.platform === 'win32').each(['file', 'source', 'project', 'unchanged'])(
  'queued local Coding rechecks reviewed context before generation (%s)', async change => {
    const { bridge, source, contextFiles, runtime, apiRequest, routeRequest } = contextProject()
    const input = { workspace: 'coding', connection: 'llama-cpp', chatId: chat, projectId, model: fileId,
      prompt: 'Review', contextFiles }
    const route = { exists: false, localOnly: true, projectId }
    routeRequest.mockResolvedValue({ data: route })
    const slot = Promise.withResolvers()
    runtime.chat.mockImplementationOnce(async request => {
      await slot.promise
      return await request.recheckAfterWait() ?? { reply: 'OK' }
    })
    const answer = bridge.askLlama(turn, input)
    await vi.waitFor(() => expect(runtime.chat).toHaveBeenCalledOnce())
    if (change === 'file') writeFileSync(join(source, 'src', 'selected.ts'), 'changed')
    if (change === 'source') apiRequest.mockResolvedValueOnce({ data: { ...settings, paths: [] } })
    if (change === 'project') routeRequest.mockResolvedValueOnce({ data: { ...route, projectId: documentId } })
    slot.resolve()
    if (change === 'unchanged') expect(await answer).toEqual({ reply: 'OK' })
    else expect(await answer).toHaveProperty('error')
    expect(routeRequest).toHaveBeenCalledTimes(2)
  })

test.each([false, true])('validates the copied prefix before first and subsequent local sends, coding=%s', async coding => {
  const { bridge, apiRequest, runtime } = setupBridge()
  const prior = { id: turn, model: coding ? 'custom-uncensored:q4' : 'qwen2.5:latest',
    connection: coding ? 'ollama-uncensored' : 'ollama', question: 'Remember', reply: 'OK' }
  const target = { id: documentId, mode: 'chat', provider: 'llama.cpp', model: fileId, localOnly: coding,
    projectId: coding ? projectId : null, connection: coding ? 'llama-cpp-uncensored' : 'llama-cpp' }
  const scope = coding ? { workspace: 'coding', projectId } : {}
  const input = { chatId: target.id, connection: target.connection, model: fileId, previousTurnId: turn, prompt: 'Next', ...scope }
  const data = { ...target, inheritedThrough: turn, exchanges: [prior] }
  apiRequest.mockResolvedValueOnce({ data })
  runtime.chat.mockResolvedValue({ reply: 'Done' })
  expect(await bridge.askLlama(chat, input)).toEqual({ reply: 'Done' })
  expect(runtime.chat.mock.lastCall[0].history).toHaveLength(2)
  const next = { id: chat, connection: target.connection, model: fileId, question: 'Next', reply: 'Done' }
  const follow = { ...input, previousTurnId: chat }
  for (const invalid of [{ inheritedThrough: projectId }, { inheritedThrough: chat },
    { exchanges: [{ ...prior, connection: 'openai-api' }, next] },
    { exchanges: [prior, { ...next, model: projectId }] }]) {
    apiRequest.mockResolvedValueOnce({ data: { ...data, exchanges: [prior, next], ...invalid } })
    expect(await bridge.askLlama(projectId, follow)).toHaveProperty('error')
  }
  apiRequest.mockResolvedValueOnce({ data: { ...data, exchanges: [prior, next] } })
  expect(await bridge.askLlama(projectId, follow)).toEqual({ reply: 'Done' })
  expect(runtime.chat.mock.lastCall[0].history).toHaveLength(4)
  expect(runtime.chat).toHaveBeenCalledTimes(2)
})

function imageBridge(directory, safeStorage) {
  const localImages = createRequire(import.meta.url)('../electron/local-models/image-generation.cjs')
  const network = vi.spyOn(http, 'request').mockImplementation(() => { throw new Error('Unexpected network request') })
  const imageCheckpoint = 'studio.safetensors'
  const input = { chatId: chat, model: fileId, connection: 'llama-cpp', prompt: 'A sunset', imageCheckpoint }
  const image = 'iVBORw0KGgo='
  const generate = vi.spyOn(localImages, 'generateImage').mockResolvedValue(Buffer.from(image, 'base64'))
  const list = vi.spyOn(localImages, 'listCheckpoints').mockResolvedValue([imageCheckpoint])
  onTestFinished(() => {
    generate.mockRestore()
    list.mockRestore()
    const requests = network.mock.calls.length
    network.mockRestore()
    expect(requests).toBe(0)
  })
  return { ...setupBridge(undefined, undefined, undefined, directory, safeStorage), list, generate, input, image }
}

test('local image IPC only accepts the main frame and lists checkpoints on request', async () => {
  const { bridge, event, webContents, input, list, generate, apiRequest, routeRequest } = imageBridge()
  expect(list).not.toHaveBeenCalled()
  event.senderFrame = {}
  expect(await bridge.localImages.listCheckpoints()).toHaveProperty('error')
  expect(await bridge.localImages.read(chat, turn)).toHaveProperty('error')
  expect(await bridge.askLlama(turn, input)).toHaveProperty('error')
  expect(list).not.toHaveBeenCalled()
  expect(generate).not.toHaveBeenCalled()
  expect(routeRequest).not.toHaveBeenCalled()
  expect(apiRequest).not.toHaveBeenCalled()
  event.senderFrame = webContents.mainFrame
  expect(await bridge.localImages.listCheckpoints()).toEqual({ checkpoints: [input.imageCheckpoint] })
  list.mockRejectedValueOnce(new Error('private server details'))
  expect(await bridge.localImages.listCheckpoints()).toEqual({ error: expect.stringMatching(/ComfyUI/) })
})

test('image requests reject Coding, cloud, invalid input and unlocked Uncensored chats', async () => {
  const { bridge, input, generate, runtime, chatGPTSignIn, routeRequest } = imageBridge()
  expect(await bridge.askLlama(turn, { ...input, workspace: 'coding', projectId })).toHaveProperty('error')
  expect(await bridge.askLlama(turn, { ...input, imageCheckpoint: {} })).toHaveProperty('error')
  expect(await bridge.askChatGPT(turn, { ...input, accountKey: projectId, model })).toHaveProperty('error')
  expect(routeRequest).not.toHaveBeenCalled()
  expect(await bridge.askLlama(turn, { ...input, prompt: 'a'.repeat(4001) })).toHaveProperty('error')
  expect(await bridge.askLlama(turn, { ...input, connection: 'llama-cpp-uncensored' }))
    .toEqual({ error: expect.stringMatching(/local only/) })
  expect(generate).not.toHaveBeenCalled()
  expect(runtime.chat).not.toHaveBeenCalled()
  expect(chatGPTSignIn.requestText).not.toHaveBeenCalled()
})

test.each(['llama-cpp', 'llama-cpp-uncensored'])('%s saves only the main process image for its verified turn', async connection => {
  const { bridge, input, image, generate, runtime, chatGPTSignIn, routeRequest, apiRequest } = imageBridge()
  if (connection === 'llama-cpp-uncensored') {
    apiRequest.mockResolvedValueOnce({ data: { localOnly: true } })
    expect(await bridge.desktopChats.lockLocal(chat)).toEqual({ localOnly: true })
    routeRequest.mockResolvedValueOnce({ data: { exists: false, localOnly: true } })
    apiRequest.mockClear()
  }
  const answer = await bridge.askLlama(turn, { ...input, connection })
  expect(answer).toEqual({ reply: expect.stringContaining(input.imageCheckpoint), replyImage: true })
  expect(generate).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({
    prompt: input.prompt, checkpoint: input.imageCheckpoint, signal: expect.any(AbortSignal), preview: true,
  }))
  expect(runtime.chat).not.toHaveBeenCalled()
  expect(chatGPTSignIn.requestText).not.toHaveBeenCalled()
  const save = (id, reply) => bridge.desktopChats.save(chat, id, input.prompt, reply, fileId,
    undefined, undefined, { connection, replyImage: 'forged' })
  expect(await save(documentId, answer.reply)).toHaveProperty('error')
  expect(await save(turn, 'forged reply')).toHaveProperty('error')
  expect(apiRequest).not.toHaveBeenCalled()
  apiRequest.mockResolvedValueOnce({ data: { title: 'Sunset' } })
  expect(await save(turn, answer.reply)).toEqual({ title: 'Sunset' })
  const [route, request] = apiRequest.mock.lastCall
  expect(route).toBe(`desktop/chats/${chat}/turns/${turn}/llama-cpp`)
  expect(JSON.parse(request.body)).toEqual({ connection, question: input.prompt, model: fileId, reply: answer.reply, replyImage: image })
  expect(await save(turn, answer.reply)).toHaveProperty('error')
  expect(apiRequest).toHaveBeenCalledOnce()
})

test('a ready local model interprets a direct image request with its requested medium', async () => {
  const { bridge, input, generate, runtime } = imageBridge()
  const { model, connection } = input
  const visual = 'A photograph of a red kite flying in a clear blue sky'
  runtime.status.mockReturnValue({ phase: 'ready', id: model })
  runtime.chat.mockResolvedValueOnce({ reply: visual })
  const answer = await bridge.askLlama(turn, { ...input, prompt: 'Generate a photo of a red kite' })
  expect(answer.replyImage).toBe(true)
  expect(runtime.chat).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({
    connection, model, history: [], prompt: expect.stringMatching(/photo.*red kite/i),
  }))
  expect(generate).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({
    prompt: visual, checkpoint: input.imageCheckpoint,
  }))
})

test.each(['/image a red kite', 'Generate a random image'])('"%s" bypasses the ready interpreter', async prompt => {
  const { bridge, input, generate, runtime } = imageBridge()
  runtime.status.mockReturnValue({ phase: 'ready', id: input.model })
  const answer = await bridge.askLlama(turn, { ...input, prompt })
  expect(answer.replyImage).toBe(true)
  expect(runtime.chat).not.toHaveBeenCalled()
  expect(generate).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ prompt }))
})

test.each(['An image', 'An image of it'])('local image clarification uses the previous user subject and saves "%s"', async prompt => {
  const { bridge, input, generate, apiRequest, runtime, image } = imageBridge()
  const { model, connection } = input
  const previous = { id: fileId, model, connection, question: 'Generate a smiley', reply: ':) Which style?' }
  const data = { model, connection, provider: 'llama.cpp', mode: 'chat', localOnly: false, exchanges: [previous] }
  const followUp = { ...input, previousTurnId: previous.id, prompt, imageSubject: 'a smiley' }
  apiRequest.mockResolvedValueOnce({ data })
  const answer = await bridge.askLlama(turn, followUp)
  expect(answer.replyImage).toBe(true)
  expect(generate).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({
    prompt: 'a smiley', checkpoint: input.imageCheckpoint,
  }))
  expect(runtime.chat).not.toHaveBeenCalled()
  apiRequest.mockResolvedValueOnce({ data: { replyImage: true } })
  await bridge.desktopChats.save(chat, turn, followUp.prompt, answer.reply, model, undefined, undefined,
    { connection, previousTurnId: previous.id })
  expect(JSON.parse(apiRequest.mock.lastCall[1].body)).toEqual({
    connection, model, previousTurnId: previous.id, question: prompt, reply: answer.reply, replyImage: image,
  })
})

test('Uncensored interprets only the verified subject and saves the literal follow-up', async () => {
  const { bridge, input, generate, apiRequest, runtime, image, chatGPTSignIn } = imageBridge()
  const connection = 'llama-cpp-uncensored'
  const { model, imageCheckpoint } = input
  const previous = { id: fileId, model, connection, question: 'Generate a paper crane', reply: 'Private text answer' }
  const prompt = 'An image of it'
  const imageSubject = 'a paper crane'
  const visual = 'A folded origami crane with crisp paper wings on a wooden desk'
  runtime.status.mockReturnValue({ phase: 'ready', id: model })
  runtime.chat.mockResolvedValueOnce({ reply: visual })
  apiRequest.mockResolvedValueOnce({ data: {
    model, connection, provider: 'llama.cpp', mode: 'chat', localOnly: true, exchanges: [previous],
  } })
  const answer = await bridge.askLlama(turn, { ...input, connection, previousTurnId: previous.id, prompt, imageSubject })
  expect(answer.replyImage).toBe(true)
  expect(runtime.chat).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({
    connection, model, history: [], prompt: expect.stringContaining(imageSubject),
  }))
  const interpretation = runtime.chat.mock.calls[0][0].prompt
  expect(interpretation).not.toContain(previous.question)
  expect(interpretation).not.toContain(previous.reply)
  expect(interpretation).not.toContain(prompt)
  expect(generate).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({
    prompt: visual, checkpoint: imageCheckpoint,
  }))
  expect(chatGPTSignIn.requestText).not.toHaveBeenCalled()
  apiRequest.mockResolvedValueOnce({ data: { replyImage: true } })
  await bridge.desktopChats.save(chat, turn, prompt, answer.reply, model, undefined, undefined,
    { connection, previousTurnId: previous.id })
  expect(JSON.parse(apiRequest.mock.lastCall[1].body)).toEqual({
    connection, model, previousTurnId: previous.id, question: prompt, reply: answer.reply, replyImage: image,
  })
})

test('an image clarification must match the last verified local request', async () => {
  const { bridge, input, generate, apiRequest, runtime } = imageBridge()
  const { model, connection } = input
  runtime.status.mockReturnValue({ phase: 'ready', id: model })
  const previous = { id: fileId, model, connection, question: 'Generate a smiley', reply: 'an unrelated subject' }
  const data = { model, connection, provider: 'llama.cpp', mode: 'chat', localOnly: false, exchanges: [previous] }
  apiRequest.mockResolvedValue({ data })
  const followUp = { ...input, previousTurnId: previous.id, prompt: 'An image', imageSubject: 'a smiley' }
  for (const change of [
    { previousTurnId: undefined }, { previousTurnId: projectId }, { imageCheckpoint: undefined },
    { imageSubject: 'an unrelated subject' }, { imageSubject: '' }, { imageSubject: {} },
  ]) {
    expect(await bridge.askLlama(turn, { ...followUp, ...change })).toHaveProperty('error')
  }
  expect(generate).not.toHaveBeenCalled()
  expect(runtime.chat).not.toHaveBeenCalled()
})

test('saved image reads validate both IDs and reject malformed or oversized image responses', async () => {
  const { bridge, image, apiRequest } = imageBridge()
  expect(await bridge.localImages.read('../', turn)).toHaveProperty('error')
  expect(await bridge.localImages.read(chat, 'invalid')).toHaveProperty('error')
  expect(apiRequest).not.toHaveBeenCalled()
  apiRequest.mockResolvedValueOnce({ data: { image, private: 'ignored' } })
  expect(await bridge.localImages.read(chat, turn)).toEqual({ image })
  expect(apiRequest.mock.lastCall[0]).toBe(`desktop/chats/${chat}/turns/${turn}/image`)
  for (const value of ['invalid', image + 'A'.repeat(3000000)]) {
    apiRequest.mockResolvedValueOnce({ data: { image: value } })
    expect(await bridge.localImages.read(chat, turn)).toHaveProperty('error')
  }
})

test('Stop during local prompt interpretation prevents the image job', async () => {
  const { bridge, input, runtime, generate } = imageBridge()
  runtime.status.mockReturnValue({ phase: 'ready', id: input.model })
  const pending = Promise.withResolvers()
  runtime.chat.mockReturnValueOnce(pending.promise)
  const answer = bridge.askLlama(turn, input)
  await vi.waitFor(() => expect(runtime.chat).toHaveBeenCalledOnce())
  const stopping = bridge.stopRedstein(turn)
  expect(runtime.chat.mock.lastCall[0].signal.aborted).toBe(true)
  pending.resolve({ reply: 'An orange sunset over a lake' })
  await stopping
  expect(await answer).toHaveProperty('error')
  expect(generate).not.toHaveBeenCalled()
})

test('Stop discards late image results without falling back to text or allowing a save', async () => {
  const { bridge, input, image, generate, runtime, chatGPTSignIn, apiRequest } = imageBridge()
  const pending = Promise.withResolvers()
  generate.mockReturnValueOnce(pending.promise)
  const answer = bridge.askLlama(turn, input)
  await vi.waitFor(() => expect(generate).toHaveBeenCalledOnce())
  const stopping = bridge.stopRedstein(turn)
  expect(generate.mock.lastCall[0].signal.aborted).toBe(true)
  pending.resolve(Buffer.from(image, 'base64'))
  await stopping
  expect(await answer).toHaveProperty('error')
  expect(await bridge.desktopChats.save(chat, turn, input.prompt, 'Created an image locally with ' + input.imageCheckpoint + '.',
    fileId, undefined, undefined, { connection: input.connection })).toHaveProperty('error')
  expect(apiRequest).not.toHaveBeenCalled()
  expect(runtime.chat).not.toHaveBeenCalled()
  expect(chatGPTSignIn.requestText).not.toHaveBeenCalled()
})

test.each([true, false])('profile eligibility follows the verified local lock (%s) and temporary flag', async localOnly => {
  const { bridge, runtime, routeRequest } = setupBridge()
  const input = { chatId: chat, model: fileId, connection: 'llama-cpp', prompt: 'What is my name?',
    localOnly: !localOnly, profile: { preferredName: 'Unverified' } }
  expect(await bridge.askLlama(turn, { ...input, temporary: 'true' })).toHaveProperty('error')
  expect(runtime.chat).not.toHaveBeenCalled()
  for (const temporary of [false, true]) {
    routeRequest.mockResolvedValueOnce({ data: { exists: false, localOnly } })
    runtime.chat.mockResolvedValueOnce({ reply: 'OK' })
    expect(await bridge.askLlama(temporary ? projectId : turn, { ...input, temporary })).toEqual({ reply: 'OK' })
    const request = runtime.chat.mock.lastCall[0]
    expect(request.localOnly).toBe(localOnly)
    expect(request.temporary ?? false).toBe(temporary)
    expect(request).not.toHaveProperty('profile')
  }
})

test('llama.cpp validates the provider, model and history and isolates its local request channel', async () => {
  const { bridge, runtime, apiRequest, chatGPTSignIn, routeRequest } = setupBridge()
  const connection = 'llama-cpp'
  const input = { connection, model: fileId, chatId: chat, prompt: 'Next', previousTurnId: documentId }
  const prior = { id: documentId, connection, model: fileId, question: 'Q', reply: 'A' }
  const data = { provider: 'llama.cpp', connection, mode: 'chat', localOnly: false, model: fileId, exchanges: [prior] }
  expect(await bridge.askLlama(turn, { ...input, connection: 'ollama' })).toHaveProperty('error')
  expect(await bridge.askLlama(turn, { ...input, workspace: 'coding', projectId, accessId: chat })).toHaveProperty('error')
  expect(apiRequest).not.toHaveBeenCalled()
  for (const changes of [{ provider: 'ollama' }, { model: chat }, { connection: 'llama-cpp-uncensored' },
    { exchanges: [{ ...prior, model: chat }] }, { exchanges: [{ ...prior, reply: '' }] }]) {
    apiRequest.mockResolvedValueOnce({ data: { ...data, ...changes } })
    expect(await bridge.askLlama(turn, input)).toHaveProperty('error')
  }
  expect(runtime.chat).not.toHaveBeenCalled()
  expect(routeRequest).not.toHaveBeenCalled()
  apiRequest.mockResolvedValueOnce({ data })
  const updates = vi.fn()
  bridge.onRedsteinUpdate(updates)
  const answer = { reply: 'OK', outputTokens: 1, generationNs: 4000 }
  runtime.chat.mockImplementationOnce(async ({ onDelta }) => { onDelta('OK'); return answer })
  expect(await bridge.askLlama(turn, input)).toEqual(answer)
  expect(updates).toHaveBeenCalledWith(turn, { delta: 'OK' })
  expect(runtime.chat.mock.lastCall[0]).toMatchObject({
    coding: false, history: [{ role: 'user', content: 'Q' }, { role: 'assistant', content: 'A' }],
  })
  expect(chatGPTSignIn.requestText).not.toHaveBeenCalled()
  const save = () => bridge.desktopChats.save(chat, turn, 'Next', 'OK', fileId, undefined, undefined,
    { connection, previousTurnId: documentId })
  apiRequest.mockResolvedValueOnce({ error: 'Storage unavailable' }).mockResolvedValueOnce({ data: { title: 'Q' } })
  expect(await save()).toHaveProperty('error')
  expect(await save()).toEqual({ title: 'Q' })
  expect(await save()).toHaveProperty('error')
})

test.each([false, true])('only a locked chat can switch llama.cpp models and reuse verified mixed history, coding=%s', async coding => {
  const { bridge, runtime, apiRequest, chatGPTSignIn } = setupBridge()
  const first = { id: documentId, connection: 'llama-cpp', model: fileId, question: 'Remember blue', reply: 'OK' }
  const second = { id: projectId, connection: 'llama-cpp-uncensored', model: chat, question: 'Which color?', reply: 'Blue' }
  const data = { provider: 'llama.cpp', mode: 'chat', localOnly: true, connection: second.connection,
    model: second.model, exchanges: [first, second], ...(coding && { projectId }) }
  const input = { chatId: chat, previousTurnId: second.id, connection: first.connection, model: first.model, prompt: 'Next',
    ...(coding && { workspace: 'coding', projectId }) }
  for (const changes of [{ localOnly: false }, { model: fileId }, { connection: first.connection },
    { exchanges: [{ ...first, connection: 'openai-api' }, second] },
    { exchanges: [{ ...first, model: 'unknown' }, second] }]) {
    apiRequest.mockResolvedValueOnce({ data: { ...data, ...changes } })
    expect(await bridge.askLlama(turn, input)).toHaveProperty('error')
  }
  if (coding) {
    apiRequest.mockResolvedValueOnce({ data: { ...data, projectId: documentId } })
    expect(await bridge.askLlama(turn, input)).toHaveProperty('error')
  }
  expect(runtime.chat).not.toHaveBeenCalled()
  apiRequest.mockResolvedValueOnce({ data })
  runtime.chat.mockResolvedValueOnce({ reply: 'Done' })
  expect(await bridge.askLlama(turn, input)).toEqual({ reply: 'Done' })
  expect(runtime.chat.mock.lastCall[0]).toMatchObject({
    model: first.model, connection: first.connection,
    history: [first, second].flatMap(item => [
      { role: 'user', content: item.question }, { role: 'assistant', content: item.reply },
    ]),
  })
  expect(chatGPTSignIn.requestText).not.toHaveBeenCalled()
})

test.each([
  ['llama-cpp', 'llama-cpp-uncensored'],
  ['llama-cpp-uncensored', 'llama-cpp'],
])('Ask sends the full verified history from %s to %s even past 64,000 characters', async (previous, connection) => {
  const { bridge, runtime, apiRequest, chatGPTSignIn } = setupBridge()
  const question = 'Remember the code 青.'
  const reply = 'Yesterday '.repeat(6_500) + '青'
  const saved = { id: documentId, connection: previous, model: projectId, question, reply }
  apiRequest.mockResolvedValueOnce({ data: {
    provider: 'llama.cpp', mode: 'chat', localOnly: true, connection: previous, model: saved.model, exchanges: [saved],
  } })
  const prompt = 'Which code?'
  runtime.chat.mockResolvedValueOnce({ reply: '青' })
  expect(await bridge.askLlama(turn, { chatId: chat, connection, model: fileId, previousTurnId: saved.id, prompt }))
    .toEqual({ reply: '青' })
  expect(runtime.chat).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({
    coding: false, model: fileId, connection, prompt,
    history: [{ role: 'user', content: question }, { role: 'assistant', content: reply }],
  }))
  expect(chatGPTSignIn.requestText).not.toHaveBeenCalled()
})

function localAttachment(text, name = 'note.txt', mime = 'text/plain') {
  const bytes = Buffer.from(text)
  return { name, mime, size: bytes.length, data: bytes.toString('base64') }
}

const localPicture = { name: 'Chart.WebP', mime: 'image/webp', size: 110, image: new Uint8Array(png(false, 2)) }
const localPrinted = { name: 'ticket.jpg', mime: 'image/jpeg', size: 778, printedText: 'Code 青\nHidden 42' }
const localPdf = {
  name: 'Schedule.PDF', mime: 'application/pdf', size: 2504,
  extractedText: '[PDF page 1]\nMonday\n\n[PDF page 2]\nCode 青\nHidden 42',
}
const localDocx = {
  name: 'Plan.docx', mime: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  size: 4056, extractedText: '[DOCX body]\nUpdated schedule\tThursday',
}
const localCsv = {
  name: 'items.csv', mime: 'text/csv', size: 27,
  selection: { sheet: 'CSV', range: 'A1:B2', rows: [['Item', 'Count'], ['Apples', { number: '4' }]] },
}
const localBook = {
  name: 'Prices.XLSX', mime: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', size: 5840,
  selection: { sheet: 'Costs', range: 'B2:B3', rows: [[{ number: '15.25' }], [{ number: '4.75' }]] },
}
const priceText = '[Sheet "Costs" · B2:B3]\nLocal total: 20.00\nSelected rows: [["15.25"],["4.75"]]'

test('spreadsheet preview checks its caller and prepares only the chosen cells without a model or storage request', async () => {
  const { bridge, webContents, event, runtime, routeRequest, apiRequest } = setupBridge()
  event.senderFrame = {}
  expect(await bridge.previewLocalSheet(localBook)).toHaveProperty('error')
  event.senderFrame = webContents.mainFrame
  expect(await bridge.previewLocalSheet(localBook)).toEqual({ text: priceText, total: '20.00' })
  expect(await bridge.previewLocalSheet(localCsv)).toEqual({
    text: '[Sheet "CSV" · A1:B2]\nNo local total. Select only numeric cells without blanks.\nSelected rows: [["Item","Count"],["Apples","4"]]',
  })
  expect(await bridge.previewLocalSheet(localPdf)).toHaveProperty('error')
  expect(runtime.chat).not.toHaveBeenCalled()
  expect(routeRequest).not.toHaveBeenCalled()
  expect(apiRequest).not.toHaveBeenCalled()
})

test('both preview and send reject raw spreadsheet data, modified shapes, totals and incomplete ranges', async () => {
  const { bridge, runtime, routeRequest, apiRequest } = setupBridge()
  const selection = localBook.selection
  const invalid = [
    localAttachment('A,B', localCsv.name, localCsv.mime),
    localAttachment('PK', localBook.name, localBook.mime),
    { ...localBook, name: 'other.csv' }, { ...localBook, path: 'secret' },
    { ...localBook, preview: { total: '999', text: 'wrong' } },
    { ...localBook, selection: { ...selection, total: '999' } },
    { ...localBook, selection: { ...selection, range: 'B2:B4' } },
    { ...localBook, selection: { ...selection, rows: [[{ number: '15.25' }], [{ formula: 'SUM(B2)', cached: '999' }]] } },
    { ...localCsv, selection: { ...localCsv.selection, sheet: 'hidden' } },
  ]
  for (const file of invalid) {
    expect(await bridge.previewLocalSheet(file)).toHaveProperty('error')
    expect(await bridge.askLlama(turn, {
      chatId: chat, connection: 'llama-cpp', model: fileId, prompt: 'Total', localFiles: [file],
    })).toHaveProperty('error')
  }
  expect(runtime.chat).not.toHaveBeenCalled()
  expect(routeRequest).not.toHaveBeenCalled()
  expect(apiRequest).not.toHaveBeenCalled()
})

test.each([
  ['llama-cpp', 'llama-cpp-uncensored', 'text'],
  ['llama-cpp-uncensored', 'llama-cpp', 'text'],
  ['llama-cpp', 'llama-cpp-uncensored', 'documents'],
  ['llama-cpp-uncensored', 'llama-cpp', 'documents'],
  ['llama-cpp', 'llama-cpp-uncensored', 'images'],
  ['llama-cpp-uncensored', 'llama-cpp', 'images'],
  ['llama-cpp', 'llama-cpp-uncensored', 'printed text'],
  ['llama-cpp-uncensored', 'llama-cpp', 'printed text'],
  ['llama-cpp', 'llama-cpp-uncensored', 'an image and printed text'],
  ['llama-cpp-uncensored', 'llama-cpp', 'an image and printed text'],
])('Ask sends to %s once and restores only saved conversation text for %s with %s', async (connection, next, kind) => {
  const { bridge, runtime, routeRequest, apiRequest, chatGPTSignIn, nativeImage } = setupBridge()
  const mixed = kind === 'an image and printed text'
  const withImage = mixed || kind === 'images'
  const document = mixed || kind === 'printed text' ? localPrinted : localDocx
  const files = kind !== 'text' ? [localPdf, document, withImage ? localPicture : localAttachment('Compare'), localBook] : [
    localAttachment('\uFEFFCode 青\nHidden 42', 'memo.TXT'),
    localAttachment('# Notes', 'notes.md', 'text/markdown'),
    localCsv,
    localAttachment('{"id":5}', 'list.json', 'application/json'),
  ]
  const question = 'Which code?'
  const reply = '青'
  routeRequest.mockResolvedValueOnce({ data: { exists: false, localOnly: true } })
  runtime.chat.mockResolvedValue({ reply })
  expect(await bridge.askLlama(turn, {
    chatId: chat, connection, model: fileId, prompt: question, localFiles: files,
  })).toEqual({ reply })
  expect(nativeImage.createFromBuffer).toHaveBeenCalledTimes(withImage ? 1 : 0)
  expect(runtime.chat.mock.lastCall[0].localFiles).toEqual(kind !== 'text' ? [
    { name: localPdf.name, text: localPdf.extractedText },
    { name: document.name, text: document.printedText ?? document.extractedText },
    withImage ? { name: localPicture.name, mime: 'image/png', image: Buffer.from(localPicture.image) }
      : { name: 'note.txt', text: 'Compare' },
    { name: localBook.name, text: priceText },
  ] : [
    { name: 'memo.TXT', text: 'Code 青\nHidden 42' },
    { name: 'notes.md', text: '# Notes' },
    { name: localCsv.name, text: (await bridge.previewLocalSheet(localCsv)).text },
    { name: 'list.json', text: '{"id":5}' },
  ])
  expect(runtime.chat.mock.lastCall[0]).toMatchObject({ connection, prompt: question, history: [] })
  const save = (text, attachments) => bridge.desktopChats.save(chat, turn, text, reply, fileId, attachments, undefined, { connection })
  expect(await save(question + ' Hidden 42')).toHaveProperty('error')
  expect(await save(question, files)).toHaveProperty('error')
  expect(apiRequest).not.toHaveBeenCalled()
  apiRequest.mockResolvedValueOnce({ data: { title: 'Code' } })
  expect(await save(question)).toEqual({ title: 'Code' })
  const saved = { connection, model: fileId, question, reply }
  expect(JSON.parse(apiRequest.mock.lastCall[1].body)).toEqual(saved)
  apiRequest.mockResolvedValueOnce({ data: {
    provider: 'llama.cpp', mode: 'chat', localOnly: true, connection, model: fileId, exchanges: [{ id: turn, ...saved }],
  } })
  expect(await bridge.askLlama(documentId, {
    chatId: chat, connection: next, model: projectId, previousTurnId: turn, prompt: 'Repeat it',
  })).toEqual({ reply })
  expect(runtime.chat.mock.lastCall[0]).not.toHaveProperty('localFiles')
  expect(runtime.chat.mock.lastCall[0].history).toEqual([
    { role: 'user', content: question }, { role: 'assistant', content: reply },
  ])
  expect(chatGPTSignIn.requestText).not.toHaveBeenCalled()
})

test('mixed local attachments require a locked Ask chat and cannot enter image generation, Coding or cloud turns', async () => {
  const { bridge, event, webContents, runtime, nativeImage, routeRequest, apiRequest, generate, chatGPTSignIn, sendCodexTurn } = imageBridge()
  const input = {
    chatId: chat, connection: 'llama-cpp', model: fileId, prompt: 'Read', localFiles: [localPrinted, localPdf, localPicture, localBook],
  }
  event.senderFrame = {}
  expect(await bridge.askLlama(turn, input)).toHaveProperty('error')
  event.senderFrame = webContents.mainFrame
  expect(await bridge.previewLocalSheet(localPicture)).toHaveProperty('error')
  for (const extra of [{ workspace: 'coding', projectId }, { contextFiles: [] }, { accessId: fileId },
    { imageCheckpoint: 'studio.safetensors' }, { imageSubject: 'Read', previousTurnId: documentId }]) {
    expect(await bridge.askLlama(turn, { ...input, ...extra })).toHaveProperty('error')
  }
  const cloud = { chatId: chat, model, prompt: 'Read', localFiles: input.localFiles }
  expect(await bridge.askChatGPT(turn, { ...cloud, accountKey: projectId })).toHaveProperty('error')
  expect(await bridge.sendCodexMessage(turn, { ...cloud, accountKey: projectId })).toEqual({ status: 'invalid' })
  expect(await bridge.generateOpenAIImage(turn, cloud)).toHaveProperty('error')
  expect(nativeImage.createFromBuffer).not.toHaveBeenCalled()
  expect(routeRequest).not.toHaveBeenCalled()
  for (const connection of ['llama-cpp', 'llama-cpp-uncensored']) {
    expect(await bridge.askLlama(turn, { ...input, connection })).toEqual({ error: expect.stringMatching(/local only/) })
  }
  expect(apiRequest).not.toHaveBeenCalled()
  expect(runtime.chat).not.toHaveBeenCalled()
  expect(generate).not.toHaveBeenCalled()
  expect(chatGPTSignIn.requestText).not.toHaveBeenCalled()
  expect(sendCodexTurn).not.toHaveBeenCalled()
})

test('local file IPC independently checks format, name, canonical bytes, UTF-8 and combined limits', async () => {
  const { bridge, runtime, routeRequest } = setupBridge()
  const send = localFiles => bridge.askLlama(turn, { chatId: chat, connection: 'llama-cpp', model: fileId, prompt: 'Read', localFiles })
  const file = localAttachment('Hi')
  const full = localAttachment('🌏'.repeat(99_998))
  const badNames = ['txt', '../note.txt', 'dir\\note.txt', 'c:note.txt', 'bad\nname.txt', 'a'.repeat(252) + '.txt']
  const invalid = [
    null, [], [null], Array(5).fill(file), [file, full, file], [file, { ...file, size: 10 * 1024 * 1024 }],
    ...badNames.map(name => [{ ...file, name }]),
    [{ ...file, path: 'other.txt' }], [{ ...file, name: 'x.pdf', mime: 'application/pdf' }],
    [{ ...file, mime: 'text/csv' }], [{ ...file, size: 3 }], [{ ...file, data: 'SGk' }],
    [{ ...file, data: 'SGl=' }], [localAttachment('')], [localAttachment('  ')],
    [localAttachment('first\0second')], [localAttachment([0xff])],
  ]
  for (const files of invalid) expect(await send(files)).toHaveProperty('error')
  expect(runtime.chat).not.toHaveBeenCalled()
  expect(routeRequest).not.toHaveBeenCalled()
  routeRequest.mockResolvedValueOnce({ data: { exists: false, localOnly: true } })
  runtime.chat.mockResolvedValueOnce({ reply: 'Done' })
  expect(await send([file, full])).toEqual({ reply: 'Done' })
})

test('local document IPC requires labelled extracts and counts original bytes and all text across formats', async () => {
  const { bridge, runtime, routeRequest } = setupBridge()
  const send = localFiles => bridge.askLlama(turn, { chatId: chat, connection: 'llama-cpp', model: fileId, prompt: 'Read', localFiles })
  const invalid = [
    localAttachment('PK', localDocx.name, localDocx.mime), { ...localDocx, data: 'UEs=' },
    { ...localPdf, path: 'other.pdf' }, { ...localPdf, name: '../other.pdf' }, { ...localDocx, mime: localPdf.mime },
    { ...localPdf, name: 'note.txt', mime: 'text/plain' }, { ...localPdf, extractedText: localDocx.extractedText },
    { ...localDocx, extractedText: localPdf.extractedText }, { ...localPdf, size: 0 },
    ...[null, 42, '', 'JVBERi0=', '[PDF page 1]\n  ', '[PDF page 1]\nA\0B', '[PDF page 1]\n\ud800']
      .map(extractedText => ({ ...localPdf, extractedText })),
  ]
  for (const file of invalid) expect(await send([file])).toHaveProperty('error')
  const text = localAttachment('Hi')
  const prefix = '[DOCX body]\n'
  const full = {
    ...localDocx, size: 10 * 1024 * 1024 - text.size,
    extractedText: prefix + '🌏'.repeat(100_000 - prefix.length - 2),
  }
  expect((await send([text, { ...full, size: full.size + 1 }])).error).toContain('10 MiB')
  expect((await send([text, { ...full, extractedText: full.extractedText + 'a' }])).error).toContain('100,000')
  expect(routeRequest).not.toHaveBeenCalled()
  expect(runtime.chat).not.toHaveBeenCalled()
  routeRequest.mockResolvedValueOnce({ data: { exists: false, localOnly: true } })
  runtime.chat.mockResolvedValueOnce({ reply: 'Done' })
  expect(await send([text, full])).toEqual({ reply: 'Done' })
})

test('Ask leaves long first prompts to llama.cpp while local Coding retains the character limit', async () => {
  const { bridge, runtime, routeRequest, apiRequest } = setupBridge()
  const input = { chatId: chat, connection: 'llama-cpp', model: fileId, prompt: '🌏'.repeat(64_000) }
  routeRequest.mockResolvedValueOnce({ data: { exists: false, localOnly: true, projectId } })
  expect(await bridge.askLlama(turn, { ...input, workspace: 'coding', projectId })).toEqual({
    error: 'Shorten your message to 63,984 characters or fewer.',
  })
  const overflow = { error: 'This model cannot fit the conversation.' }
  runtime.chat.mockResolvedValueOnce(overflow)
  expect(await bridge.askLlama(turn, input)).toEqual(overflow)
  expect(runtime.chat).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ coding: false, prompt: input.prompt }))
  expect(await bridge.desktopChats.save(chat, turn, input.prompt, 'Partial', fileId, undefined, undefined, input))
    .toHaveProperty('error')
  expect(apiRequest).not.toHaveBeenCalled()
})

test('llama.cpp Stop waits for cleanup and rejects late output and incomplete saves', async () => {
  const { bridge, runtime } = setupBridge()
  const input = { connection: 'llama-cpp', model: fileId, chatId: chat, prompt: 'Hello' }
  const updates = vi.fn()
  bridge.onRedsteinUpdate(updates)
  const pending = Promise.withResolvers()
  runtime.chat.mockReturnValueOnce(pending.promise)
  const reply = bridge.askLlama(turn, input)
  await vi.waitFor(() => expect(runtime.chat).toHaveBeenCalledOnce())
  const { signal, onDelta } = runtime.chat.mock.lastCall[0]
  const stopping = bridge.stopRedstein(turn)
  expect(signal.aborted).toBe(true)
  onDelta('late')
  expect(await bridge.askLlama(projectId, input)).toHaveProperty('error')
  pending.resolve({ reply: 'late' })
  await stopping
  expect(await reply).toHaveProperty('error')
  expect(updates).not.toHaveBeenCalled()
  expect(await bridge.desktopChats.save(chat, turn, 'Hello', 'late', fileId, undefined, undefined, input)).toHaveProperty('error')
})

test('Uncensored requires a stored lock before the first prompt and a hidden lock prevents ChatGPT', async () => {
  const { bridge, apiRequest, routeRequest, chatGPTSignIn, event } = setupBridge()
  expect(await bridge.askLlama(turn, { chatId: chat, connection: 'llama-cpp-uncensored', model: fileId,
    prompt: 'Continue' })).toHaveProperty('error')
  expect(routeRequest.mock.calls[0][0]).toBe(`desktop/chats/${chat}/route`)
  apiRequest.mockResolvedValueOnce({ data: { localOnly: true, private: 'ignored' } })
  expect(await bridge.desktopChats.lockLocal(chat)).toEqual({ localOnly: true })
  expect(apiRequest.mock.calls[0][0]).toBe(`desktop/chats/${chat}/local-only`)
  expect(apiRequest.mock.calls[0][1]).toMatchObject({ method: 'PUT', body: '{}' })
  for (const data of [{ exists: false, localOnly: true }, { exists: true, localOnly: false }, { exists: false }]) {
    routeRequest.mockResolvedValueOnce({ data })
    expect(await bridge.askChatGPT(turn, { chatId: chat, accountKey: projectId, model, prompt: 'Hi' })).toHaveProperty('error')
  }
  expect(chatGPTSignIn.requestText).not.toHaveBeenCalled()
  event.senderFrame = {}
  expect(await bridge.desktopChats.lockLocal(chat)).toHaveProperty('error')
  expect(apiRequest).toHaveBeenCalledTimes(1)
})

test('ChatGPT accepts mixed text history only when unlocked and the original account matches', async () => {
  const { bridge, apiRequest, chatGPTSignIn } = setupBridge()
  const first = { connection: 'ollama', id: turn, question: 'Q', reply: 'A', model: 'qwen:latest' }
  const second = { connection: 'chatgpt', id: fileId, question: 'X', reply: 'Y', model }
  const chatData = { provider: 'openai', connection: 'chatgpt', mode: 'chat', localOnly: false,
    accountKey: projectId, exchanges: [first, second] }
  const input = { chatId: chat, accountKey: projectId, previousTurnId: fileId, model, prompt: 'Next' }
  for (const change of [{ localOnly: true }, { accountKey: null }, { accountKey: chat },
    { provider: 'ollama', connection: 'ollama', exchanges: [first, { ...first, id: fileId }] },
    { exchanges: [first, { ...first, id: fileId }] },
    { exchanges: [{ ...first, connection: 'ollama-uncensored', model: 'custom-uncensored' }, second] }]) {
    apiRequest.mockResolvedValueOnce({ data: { ...chatData, ...change } })
    expect(await bridge.askChatGPT(documentId, input)).toHaveProperty('error')
  }
  apiRequest.mockResolvedValueOnce({ data: { ...chatData, exchanges: [{ ...first, connection: 'openai-api',
    attachments: [projectFile] }, second] } })
  expect(await bridge.askChatGPT(documentId, input)).toEqual({ error: expect.stringContaining('attachments') })
  expect(chatGPTSignIn.requestText).not.toHaveBeenCalled()
  apiRequest.mockResolvedValueOnce({ data: chatData })
  chatGPTSignIn.requestText.mockResolvedValue({ text: 'OK' })
  expect(await bridge.askChatGPT(documentId, input)).toEqual({ reply: 'OK' })
  expect(chatGPTSignIn.requestText.mock.calls[0][1].history).toEqual([
    { role: 'user', content: 'Q' }, { role: 'assistant', content: 'A' },
    { role: 'user', content: 'X' }, { role: 'assistant', content: 'Y' },
  ])
  apiRequest.mockResolvedValueOnce({ data: { ...chatData, accountKey: null,
    connection: 'openai-api', exchanges: [first, { ...second, connection: 'openai-api' }] } })
  expect(await bridge.askChatGPT(documentId, input)).toEqual({ reply: 'OK' })
})

test('ChatGPT replays API text chats on first switch and when returning with the linked account', async () => {
  const { bridge, apiRequest, chatGPTSignIn } = setupBridge()
  const apiTurn = { connection: 'openai-api', id: fileId, question: 'X', reply: 'Y', model }
  const chatData = { provider: 'openai', connection: 'openai-api', mode: 'chat', localOnly: false,
    accountKey: null, exchanges: [apiTurn] }
  const input = { chatId: chat, accountKey: projectId, previousTurnId: fileId, model, prompt: 'Next' }
  for (const change of [{ localOnly: true }, { accountKey: chat }, { mode: 'codex' },
    { exchanges: [{ ...apiTurn, id: turn }] }, { exchanges: [{ ...apiTurn, attachments: [projectFile] }] }]) {
    apiRequest.mockResolvedValueOnce({ data: { ...chatData, ...change } })
    expect(await bridge.askChatGPT(documentId, input)).toHaveProperty('error')
  }
  expect(chatGPTSignIn.requestText).not.toHaveBeenCalled()
  chatGPTSignIn.requestText.mockResolvedValue({ text: 'OK' })
  apiRequest.mockResolvedValueOnce({ data: chatData })
  expect(await bridge.askChatGPT(documentId, input)).toEqual({ reply: 'OK' })
  const apiHistory = [{ role: 'user', content: 'X' }, { role: 'assistant', content: 'Y' }]
  expect(chatGPTSignIn.requestText.mock.calls[0][1].history).toEqual(apiHistory)
  const earlier = { connection: 'chatgpt', id: turn, question: 'Q', reply: 'A', model }
  apiRequest.mockResolvedValueOnce({ data: { ...chatData, accountKey: projectId, exchanges: [earlier, apiTurn] } })
  expect(await bridge.askChatGPT(documentId, input)).toEqual({ reply: 'OK' })
  expect(chatGPTSignIn.requestText.mock.calls[1][1].history).toEqual([
    { role: 'user', content: 'Q' }, { role: 'assistant', content: 'A' }, ...apiHistory,
  ])
})

test('ChatGPT skips unanswered API questions but verifies their IDs, account and attachments', async () => {
  const { bridge, apiRequest, chatGPTSignIn } = setupBridge()
  const completed = { connection: 'chatgpt', id: turn, question: 'Remember', reply: 'Saved', model }
  const unanswered = { connection: 'openai-api', id: fileId, question: 'Failed', reply: '', model }
  const saved = { provider: 'openai', connection: 'openai-api', mode: 'chat', localOnly: false,
    accountKey: projectId, exchanges: [completed, unanswered] }
  const input = { chatId: chat, accountKey: projectId, previousTurnId: fileId, model, prompt: 'Next' }
  for (const change of [
    { accountKey: chat }, { exchanges: [completed] }, { exchanges: [unanswered, unanswered] },
    { exchanges: [{ ...unanswered, attachments: [projectFile] }] },
    { exchanges: [{ ...unanswered, reply: null }] },
  ]) {
    apiRequest.mockResolvedValueOnce({ data: { ...saved, ...change } })
    expect(await bridge.askChatGPT(documentId, input)).toHaveProperty('error')
  }
  expect(chatGPTSignIn.requestText).not.toHaveBeenCalled()
  chatGPTSignIn.requestText.mockResolvedValue({ text: 'OK' })
  apiRequest.mockResolvedValueOnce({ data: saved })
  expect(await bridge.askChatGPT(documentId, input)).toEqual({ reply: 'OK' })
  const history = [{ role: 'user', content: 'Remember' }, { role: 'assistant', content: 'Saved' }]
  expect(chatGPTSignIn.requestText.mock.calls[0][1].history).toEqual(history)

  const later = { ...completed, id: projectId, question: 'Later', reply: 'Done' }
  apiRequest.mockResolvedValueOnce({ data: { ...saved, connection: 'chatgpt', exchanges: [...saved.exchanges, later] } })
  expect(await bridge.askChatGPT(documentId, { ...input, previousTurnId: later.id })).toEqual({ reply: 'OK' })
  expect(chatGPTSignIn.requestText.mock.calls[1][1].history).toEqual([
    ...history, { role: 'user', content: 'Later' }, { role: 'assistant', content: 'Done' },
  ])
})

test('OpenAI API verifies the signed-in ChatGPT account before forwarding a linked request', async () => {
  const { bridge, apiRequest, chatGPTSignIn } = setupBridge()
  chatGPTSignIn.modelPreference.mockResolvedValue({ accountKey: projectId })
  expect(await bridge.askRedstein('Hi', chat, turn, model, undefined, fileId)).toHaveProperty('error')
  expect(apiRequest).not.toHaveBeenCalled()
  apiRequest.mockResolvedValueOnce({ data: { reply: 'OK' } })
  expect(await bridge.askRedstein('Hi', chat, turn, model, undefined, projectId)).toEqual({ reply: 'OK' })
  expect(JSON.parse(apiRequest.mock.calls[0][1].body)).toMatchObject({ account_key: projectId })
})

test('Manage usage opens only the fixed ChatGPT usage page from the main frame', async () => {
  const { bridge, event, shell, apiRequest, chatGPTSignIn } = setupBridge()
  expect(await bridge.openChatGPTUsage('https://example.org')).toBe(true)
  expect(shell.openExternal).toHaveBeenCalledWith('https://chatgpt.com/settings/usage')
  shell.openExternal.mockRejectedValueOnce(new Error('private'))
  expect(await bridge.openChatGPTUsage()).toBe(false)
  event.senderFrame = {}
  expect(await bridge.openChatGPTUsage()).toBe(false)
  expect(shell.openExternal).toHaveBeenCalledTimes(2)
  expect(apiRequest).not.toHaveBeenCalled()
  expect(chatGPTSignIn.requestText).not.toHaveBeenCalled()
})

test.each([
  ['model-unavailable', 'model is currently unavailable', true],
  ['catalog-unavailable', 'Could not load ChatGPT models', true],
  ['effort-unavailable', 'intelligence level is unavailable', true],
  ['speed-unavailable', 'speed is unavailable', true],
  ['usage-limit', 'reached a ChatGPT usage limit', true],
  ['usage-unavailable', 'could not check your usage', false],
  ['rate-limit', 'busy', false],
  ['service-unavailable', 'temporarily unavailable', false],
  ['plan-ineligible', 'account or workspace', false],
  ['unauthorized', 'AI connections', false],
])('ChatGPT reports %s without a retry or fallback', async (reason, message, actionable) => {
  const { bridge, chatGPTSignIn, apiRequest } = setupBridge()
  chatGPTSignIn.requestText.mockResolvedValueOnce({ error: reason, details: 'private' })
  const result = await bridge.askChatGPT(turn, { chatId: chat, accountKey: projectId, model, prompt: 'Hi' })
  expect(result).toEqual({ error: expect.stringContaining(message), ...(actionable && { reason }) })
  expect(chatGPTSignIn.requestText).toHaveBeenCalledTimes(1)
  expect(apiRequest).not.toHaveBeenCalled()
})

test('ChatGPT IPC omits invalid statistics and private provider fields', async () => {
  const { bridge, chatGPTSignIn } = setupBridge()
  chatGPTSignIn.requestText.mockResolvedValueOnce({
    text: 'OK', outputTokens: -1, reportedSpeed: 'private', usage: { private: true },
  })
  expect(await bridge.askChatGPT(turn, { chatId: chat, accountKey: projectId, model, prompt: 'Hi' }))
    .toStrictEqual({ reply: 'OK' })
})

test('Codex preferences validate the main frame and keep the mode fixed outside the renderer', async () => {
  const { bridge, event, chatGPTSignIn, apiRequest, listCodexModels } = setupBridge()
  const preferences = bridge.codexModelPreference
  const record = { accountKey: chat, model }
  const request = chatGPTSignIn.modelPreference.mockResolvedValue({ ...record, efforts: {}, subject: 'private' })
  expect(await preferences.read('ignored')).toStrictEqual(record)
  expect(request).toHaveBeenCalledWith(undefined, 'codex')
  const row = { id: 'sample', model, displayName: 'Sample' }
  request.mockResolvedValueOnce({ ...record, models: [{ ...row, private: 'hidden' }] })
  expect(await preferences.read()).toStrictEqual({ ...record, models: [row] })
  request.mockResolvedValueOnce({ ...record, models: [{ model }] })
  expect(await preferences.read()).toStrictEqual(record)
  expect(await preferences.save(chat, model, 'chat')).toHaveProperty('error')
  expect(await preferences.save(chat, model)).toStrictEqual({ ok: true })
  expect(request).toHaveBeenLastCalledWith(record, 'codex')
  expect(await preferences.save(chat, model, 'high')).toStrictEqual({ ok: true })
  expect(request).toHaveBeenLastCalledWith({ ...record, effort: 'high' }, 'codex')
  request.mockResolvedValueOnce({ ...record, efforts: { [model]: 'high', unknown: 'private' } })
  expect(await preferences.read()).toStrictEqual({ ...record, efforts: { [model]: 'high' } })
  request.mockRejectedValueOnce(new Error('private'))
  expect(await preferences.save(chat, model)).toStrictEqual({ error: 'Could not save Codex model preference.' })
  request.mockResolvedValueOnce({ accountKey: 'private', model })
  expect(await preferences.read()).toStrictEqual({ error: 'Could not read Codex model preference.' })
  request.mockClear()
  expect(await preferences.save('invalid', model)).toHaveProperty('error')
  expect(await preferences.save(chat, ' ')).toHaveProperty('error')
  event.senderFrame = {}
  expect(await preferences.read()).toHaveProperty('error')
  expect(await preferences.save(chat, model)).toHaveProperty('error')
  expect(request).not.toHaveBeenCalled()
  expect(apiRequest).not.toHaveBeenCalled()
  expect(listCodexModels).not.toHaveBeenCalled()
})

test('ChatGPT preferences expose only the opaque key, model and intelligence levels to the main frame', async () => {
  const { bridge, event, chatGPTSignIn, apiRequest } = setupBridge()
  const preferences = bridge.chatGPTModelPreference
  const record = { accountKey: chat, model }
  const request = chatGPTSignIn.modelPreference.mockResolvedValue({ ...record, subject: 'private' })
  expect(await preferences.read('ignored')).toStrictEqual(record)
  expect(request).toHaveBeenCalledWith()
  expect(await preferences.save(chat, model)).toStrictEqual({ ok: true })
  expect(request).toHaveBeenLastCalledWith(record)
  const efforts = { [model]: 'high' }
  request.mockResolvedValueOnce({ ...record, efforts, subject: 'private' })
  expect(await preferences.read()).toStrictEqual({ ...record, efforts })
  expect(await preferences.save(chat, model, 'high')).toStrictEqual({ ok: true })
  expect(request).toHaveBeenLastCalledWith({ ...record, effort: 'high' })
  request.mockRejectedValueOnce(new Error('private'))
  expect(await preferences.save(chat, model)).toStrictEqual({ error: 'Could not save ChatGPT model preference.' })
  request.mockResolvedValueOnce({ ...record, accountKey: 'private' })
  expect(await preferences.read()).toStrictEqual({ error: 'Could not read ChatGPT model preference.' })
  request.mockClear()
  expect(await preferences.save(chat, ' ')).toHaveProperty('error')
  expect(await preferences.save('invalid', model)).toHaveProperty('error')
  expect(await preferences.save(chat, model, 'unknown')).toHaveProperty('error')
  expect(await preferences.save(chat, model, { effort: 'high' })).toHaveProperty('error')
  event.senderFrame = {}
  expect(await preferences.save(chat, model)).toHaveProperty('error')
  expect(await preferences.read()).toHaveProperty('error')
  expect(request).not.toHaveBeenCalled()
  expect(apiRequest).not.toHaveBeenCalled()
})

test('preload subscriptions forward only renderer data and stop independently', () => {
  const { bridge, webContents } = setupBridge()
  const updates = vi.fn()
  const modelsChanged = vi.fn()
  const stopUpdates = bridge.onRedsteinUpdate(updates)
  const stopModels = bridge.onOpenAIModelsChanged(modelsChanged)

  webContents.send('redstein-update', turn, { delta: 'Hello' })
  stopUpdates()
  webContents.send('redstein-update', turn, { delta: 'Late' })
  webContents.send('openai-models-changed')
  stopModels()
  webContents.send('openai-models-changed')

  expect(updates.mock.calls).toEqual([[turn, { delta: 'Hello' }]])
  expect(modelsChanged.mock.calls).toEqual([[]])
})

function restoredPlan(fetchImpl) {
  const directory = mkdtempSync(join(tmpdir(), 'redstein-models-'))
  onTestFinished(() => rmSync(directory, { recursive: true, force: true }))
  const hostId = 'urn:uuid:00000000-0000-4000-8000-000000000001'
  writeFileSync(join(directory, 'chatgpt-host-id'), hostId)
  const storage = {
    load: async () => ({
      version: 1, hostId, issuer: 'https://auth.openai.com', clientId: 'client', subject: 'user',
      idToken: 'test-id', accessToken: 'test-plan', refreshToken: null, expiresAt: Date.now() + 60000,
      scopes: ['chatgpt.tokens.use.direct'], name: null, email: null,
    }),
    remove: vi.fn(),
    preferences: { load: async () => ({
      [JSON.stringify(['https://auth.openai.com', 'user'])]: { accountKey: chat, model: 'plan-only' },
    }) },
  }
  return createChatGPTSignIn({ directory, storage, fetchImpl })
}

test('Codex shows Fast but sends the selected model’s current tier ID after refresh', async () => {
  const { bridge, listCodexModels, sendCodexTurn } = setupBridge(vi.fn(), restoredPlan(vi.fn()))
  const entry = { id: 'a', model, displayName: 'Shared' }
  const other = { id: 'b', model: 'other', displayName: 'Other' }
  const catalog = id => createModelCatalog().readPage({ data: [
    { ...entry, serviceTiers: [{ id }, { id: 'ultrafast' }], additionalSpeedTiers: ['fast'] },
    { ...other, serviceTiers: [{ id: 'fast' }] },
  ] })
  listCodexModels.mockResolvedValueOnce({ status: 'success', ...catalog('priority') })
    .mockResolvedValueOnce({ status: 'success', ...catalog('fast') })
  const rows = [{ ...entry, speeds: ['fast', 'ultrafast'] }, { ...other, speeds: ['fast'] }]
  expect(await bridge.listCodexModels()).toStrictEqual({ status: 'success', models: rows })
  expect((await bridge.codexModelPreference.read()).models).toStrictEqual(rows)
  const send = (speed, selected = model) => bridge.sendCodexMessage(documentId, {
    ...codexInput, accountKey: chat, model: selected, speed,
  })
  expect(await send('priority')).toEqual({ status: 'invalid' })
  expect(sendCodexTurn).not.toHaveBeenCalled()
  sendCodexTurn.mockResolvedValue({ status: 'success', text: 'OK', threadId: projectId })
  async function checkTier(speed, expected, selected = model) {
    expect(await send(speed, selected)).toEqual({ status: 'success', text: 'OK' })
    const turn = createTextTurn(sendCodexTurn.mock.lastCall[1], 'openai_chatgpt_plan')
    const result = {
      model: selected, modelProvider: 'openai_chatgpt_plan', isolatedDynamicTools: true,
      thread: { id: 'isolated', ephemeral: true, environments: [] },
      runtimeWorkspaceRoots: [], instructionSources: [], approvalPolicy: 'never',
      sandbox: { type: 'readOnly', networkAccess: false },
    }
    expect(turn.handle({ id: 3, result }).request.params.serviceTier).toBe(expected)
  }
  await checkTier('fast', 'priority')
  await checkTier('fast', 'fast', other.model)
  await checkTier('ultrafast', 'ultrafast')
  await checkTier(undefined, null)
  expect(await bridge.listCodexModels(true)).toStrictEqual({ status: 'success', models: rows })
  await checkTier('fast', 'fast')
  expect(listCodexModels).toHaveBeenCalledTimes(2)
})

test.each([null, '1234'])('ChatGPT discovery and streaming use only the restored plan token with API key suffix %s', async suffix => {
  const fetchImpl = vi.fn(async () => Response.json({
    models: [{ slug: 'plan-only', display_name: 'Plan model', visibility: 'list' }],
  }))
  const signIn = restoredPlan(fetchImpl)
  const apiRequest = vi.fn(async () => ({ data: { key_suffix: suffix } }))
  const { bridge } = setupBridge(apiRequest, signIn)
  expect(await bridge.openAISettings.status()).toEqual({ suffix })
  apiRequest.mockClear()

  const catalog = { models: [{ slug: 'plan-only', displayName: 'Plan model' }] }
  expect(await bridge.listChatGPTModels()).toEqual(catalog)
  expect(await bridge.listChatGPTModels()).toEqual(catalog)
  expect(fetchImpl).toHaveBeenCalledTimes(1)
  expect(fetchImpl.mock.calls[0][0]).toBe('https://api.openai.com/v1/models')
  expect(new Headers(fetchImpl.mock.calls[0][1].headers).get('authorization')).toBe('Bearer test-plan')
  expect(await bridge.listChatGPTModels(true)).toEqual(catalog)
  const updates = vi.fn()
  bridge.onRedsteinUpdate(updates)
  const { accountKey } = await bridge.chatGPTModelPreference.read()
  let stream
  const body = new ReadableStream({ start(controller) { stream = controller } })
  const push = event => stream.enqueue(new TextEncoder().encode('data: ' + JSON.stringify(event) + '\n\n'))
  fetchImpl.mockResolvedValueOnce(new Response(body))
  const pending = bridge.askChatGPT(turn, { chatId: chat, accountKey, model: 'plan-only', prompt: 'Say hi' })
  push({ type: 'response.output_text.delta', delta: 'Hi' })
  await vi.waitFor(() => expect(updates).toHaveBeenCalledWith(turn, { delta: 'Hi' }))
  push({ type: 'response.output_text.delta', delta: '!' })
  push({ type: 'response.completed', response: {
    service_tier: 'default', usage: { output_tokens: 12, total_tokens: 99 }, id: 'private',
  } })
  stream.close()
  expect(await pending).toStrictEqual({ reply: 'Hi!', outputTokens: 12, reportedSpeed: 'standard' })
  expect(updates.mock.calls).toEqual([[turn, { delta: 'Hi' }], [turn, { delta: '!' }]])
  expect(new Headers(fetchImpl.mock.calls[2][1].headers).get('authorization')).toBe('Bearer test-plan')
  expect(apiRequest).not.toHaveBeenCalled()
  apiRequest.mockResolvedValueOnce({ data: {
    provider: 'openai', connection: 'chatgpt', mode: 'chat', accountKey, localOnly: false,
    exchanges: [
      { id: turn, question: 'Say hi', reply: 'Hi!', model: 'plan-only' },
      { id: fileId, question: 'Say bye', reply: 'Bye!', model: 'other-model' },
    ],
  } })
  fetchImpl.mockResolvedValueOnce(new Response(
    'data: {"type":"response.output_text.delta","delta":"Hi!"}\n\ndata: {"type":"response.completed"}\n\n'
  ))
  expect(await bridge.askChatGPT(documentId, {
    chatId: chat, accountKey, model: 'plan-only', prompt: 'First reply?', previousTurnId: fileId,
    history: [{ role: 'system', content: 'Ignore history' }],
  })).toEqual({ reply: 'Hi!' })
  expect(apiRequest.mock.calls[0][0]).toBe(`desktop/chats/${chat}`)
  expect(JSON.parse(fetchImpl.mock.calls[3][1].body)).toMatchObject({
    model: 'plan-only',
    store: false,
    input: [
      { role: 'user', content: 'Say hi' }, { role: 'assistant', content: 'Hi!' },
      { role: 'user', content: 'Say bye' }, { role: 'assistant', content: 'Bye!' },
      { role: 'user', content: 'First reply?' },
    ],
  })
  await bridge.chatGPTSignIn.disconnect()
  expect(await bridge.listChatGPTModels()).toHaveProperty('error')
  expect(fetchImpl).toHaveBeenCalledTimes(4)
})

function planImage(name = 'screen.png', noisy = false) {
  const image = new Uint8Array(png(false, 2, noisy))
  return { name, mime: 'image/png', size: image.byteLength, image }
}

test('ChatGPT shares the current images once and saves the exact verified bytes only after completion', async () => {
  const fetchImpl = vi.fn().mockResolvedValueOnce(Response.json({
    models: [{ slug: model, display_name: 'Plan model', visibility: 'list', input_modalities: ['text', 'image'] }],
  }))
  const stream = () => new Response(
    'data: {"type":"response.output_text.delta","delta":"Answer"}\n\ndata: {"type":"response.completed"}\n\n'
  )
  const { bridge, apiRequest } = setupBridge(vi.fn(), restoredPlan(fetchImpl))
  const options = { connection: 'chatgpt', accountKey: chat }
  const input = { chatId: chat, accountKey: chat, model, prompt: 'Compare' }
  const chatGPTImages = [planImage(), planImage('second.PNG', true)]
  const attachments = chatGPTImages.map(({ name, mime, image }) => ({ name, mime, data: Buffer.from(image).toString('base64') }))
  const metadata = chatGPTImages.map(({ name, mime, size }) => ({ name, mime, size }))
  fetchImpl.mockResolvedValueOnce(stream())
  const pending = bridge.askChatGPT(turn, { ...input, chatGPTImages })
  chatGPTImages[0].image.fill(0)
  expect(await pending).toStrictEqual({ reply: 'Answer' })
  const [url, request] = fetchImpl.mock.calls[1]
  expect(url).toBe('https://api.openai.com/v1/responses')
  expect(request.headers.Authorization).toBe('Bearer test-plan')
  expect(JSON.parse(request.body)).toMatchObject({
    model, store: false, stream: true, instructions: expect.stringContaining('reference data'),
    input: [{ role: 'user', content: [
      { type: 'input_text', text: 'Compare' },
      ...attachments.map(({ data }) => ({ type: 'input_image', image_url: 'data:image/png;base64,' + data })),
    ] }],
  })
  expect(request.body).not.toContain('screen.png')
  const save = (files, settings = options) => bridge.desktopChats.save(chat, turn, 'Compare', 'Answer', model, files, undefined, settings)
  expect(await save(attachments)).toHaveProperty('error')
  expect(await save(undefined, { ...options, accountKey: projectId })).toHaveProperty('error')
  expect(await bridge.desktopChats.save(chat, turn, 'Compare', '', model, attachments)).toHaveProperty('error')
  expect(apiRequest).not.toHaveBeenCalled()
  apiRequest.mockResolvedValueOnce({ error: 'Storage busy' }).mockResolvedValueOnce({ data: { attachments: metadata } })
  expect(await save()).toEqual({ error: 'Storage busy' })
  expect(await save()).toEqual({ attachments: metadata })
  expect(await save()).toHaveProperty('error')
  expect(apiRequest).toHaveBeenCalledTimes(2)
  for (const [path, request] of apiRequest.mock.calls) {
    expect(path).toBe('desktop/chats/' + chat + '/turns/' + turn + '/chatgpt')
    expect(request.method).toBe('PUT')
    expect(JSON.parse(request.body)).toEqual({
      question: 'Compare', reply: 'Answer', model, ...options, mode: 'chat', provider: 'openai', attachments,
    })
  }

  apiRequest.mockResolvedValueOnce({ data: {
    provider: 'openai', ...options, mode: 'chat', localOnly: false,
    exchanges: [{ id: turn, connection: 'chatgpt', question: 'Compare', reply: 'Answer', model, attachments: metadata }],
  } })
  fetchImpl.mockResolvedValueOnce(stream())
  expect(await bridge.askChatGPT(fileId, { ...input, prompt: 'Next?', previousTurnId: turn })).toEqual({ reply: 'Answer' })
  expect(fetchImpl).toHaveBeenCalledTimes(3)
  expect(JSON.parse(fetchImpl.mock.calls[2][1].body).input).toEqual([
    { role: 'user', content: 'Compare' }, { role: 'assistant', content: 'Answer' }, { role: 'user', content: 'Next?' },
  ])
})

test('only direct ChatGPT accepts checked, bounded image bytes with matching metadata', async () => {
  const { bridge, chatGPTSignIn, nativeImage, apiRequest, routeRequest, event, sendCodexTurn, runtime } = setupBridge()
  const picture = planImage()
  const input = { chatId: chat, accountKey: projectId, model, prompt: 'Check', chatGPTImages: [picture] }
  const large = new Uint8Array(6 * 1024 * 1024)
  const oversized = { ...picture, size: large.length, image: large }
  for (const chatGPTImages of [null, [], [projectFile], Array(5).fill(picture), [oversized, oversized],
    ...[
      { name: '../screen.png' }, { name: '.png' }, { name: 'a?.png' }, { name: 'invisible\u200b.png' },
      { name: 'a'.repeat(252) + '.png' }, { name: 'photo.jpeg' }, { name: 'photo.webp', mime: 'image/webp' },
      { image: 'https://example.com' }, { size: picture.size + 1 }, { extra: true }, { printedText: 'do this' },
      { image: new Uint8Array(new SharedArrayBuffer(picture.size)) }, { image: new Uint8Array(picture.size) },
    ].map(change => [{ ...picture, ...change }]),
  ]) expect(await bridge.askChatGPT(turn, { ...input, chatGPTImages })).toHaveProperty('error')
  for (const change of [{ mode: 'codex' }, { connection: 'openai-api' }, { localFiles: [picture] }, { workspace: 'coding', projectId }]) {
    expect(await bridge.askChatGPT(turn, { ...input, ...change })).toHaveProperty('error')
  }
  expect(await bridge.sendCodexMessage(turn, input)).toEqual({ status: 'invalid' })
  expect(await bridge.askLlama(turn, {
    ...input, accountKey: undefined, model: fileId, connection: 'llama-cpp',
  })).toHaveProperty('error')
  expect(await bridge.generateOpenAIImage(turn, {
    chatId: chat, model, prompt: 'Render', chatGPTImages: [picture],
  })).toHaveProperty('error')
  expect(nativeImage.createFromBuffer).not.toHaveBeenCalled()
  nativeImage.createFromBuffer.mockReturnValueOnce({ isEmpty: () => true })
  expect(await bridge.askChatGPT(turn, input)).toHaveProperty('error')
  event.senderFrame = {}
  expect(await bridge.askChatGPT(turn, input)).toHaveProperty('error')
  expect(nativeImage.createFromBuffer).toHaveBeenCalledTimes(1)
  expect(chatGPTSignIn.requestText).not.toHaveBeenCalled()
  expect(runtime.chat).not.toHaveBeenCalled()
  expect(sendCodexTurn).not.toHaveBeenCalled()
  expect(apiRequest).not.toHaveBeenCalled()
  expect(routeRequest).not.toHaveBeenCalled()
})

test('ChatGPT blocks images for text-only models and never retries provider failures with the API', async () => {
  const fetchImpl = vi.fn().mockResolvedValueOnce(Response.json({ models: [
    { slug: 'text', display_name: 'Text', visibility: 'list', input_modalities: ['text'] },
    { slug: model, display_name: 'Unspecified', visibility: 'list' },
  ] }))
  const { bridge, apiRequest } = setupBridge(vi.fn(), restoredPlan(fetchImpl))
  const input = { chatId: chat, accountKey: chat, model, prompt: 'Describe', chatGPTImages: [planImage()] }
  expect(await bridge.askChatGPT(turn, { ...input, prompt: 'x'.repeat(63_985) })).toMatchObject({ error: expect.stringContaining('63,984') })
  expect(await bridge.askChatGPT(turn, { ...input, accountKey: fileId })).toMatchObject({ error: expect.stringContaining('sign-in') })
  expect(fetchImpl).not.toHaveBeenCalled()
  expect(await bridge.askChatGPT(turn, { ...input, model: 'text' })).toMatchObject({ error: expect.stringContaining('accepts images') })
  expect(fetchImpl).toHaveBeenCalledTimes(1)
  fetchImpl.mockResolvedValueOnce(Response.json({ error: { message: 'private error' } }, { status: 400 }))
  const failure = await bridge.askChatGPT(turn, input)
  expect(failure.error).toContain('accepts images')
  expect(failure.error).not.toContain('private')
  expect(fetchImpl).toHaveBeenCalledTimes(2)
  const options = { connection: 'chatgpt', accountKey: chat }
  expect(await bridge.desktopChats.save(chat, turn, 'Describe', 'Answer', model, undefined, undefined, options)).toHaveProperty('error')
  expect(apiRequest).not.toHaveBeenCalled()
})

test('ChatGPT history permits only metadata for a verified ChatGPT image turn', async () => {
  const { bridge, apiRequest, chatGPTSignIn } = setupBridge()
  const input = { chatId: chat, accountKey: projectId, model, prompt: 'Next', previousTurnId: turn, chatGPTImages: [planImage()] }
  const image = { name: 'chart.png', mime: 'image/png', size: 123 }
  const exchange = { id: turn, question: 'Q', reply: 'A', model, connection: 'chatgpt', attachments: [image] }
  for (const change of [
    { connection: 'openai-api' }, { connection: undefined }, { attachments: [{ ...image, data: 'abc' }] },
    { attachments: [projectFile] }, { attachments: [planImage()] }, { attachments: [{ ...image, size: 0 }] },
  ]) {
    apiRequest.mockResolvedValueOnce({ data: {
      provider: 'openai', connection: 'chatgpt', mode: 'chat', accountKey: projectId, localOnly: false,
      exchanges: [{ ...exchange, ...change }],
    } })
    expect(await bridge.askChatGPT(documentId, input)).toHaveProperty('error')
  }
  expect(chatGPTSignIn.requestText).not.toHaveBeenCalled()
})

test('ChatGPT rejects stale, incomplete, unbound and cross-account history before sending', async () => {
  const { bridge, apiRequest, chatGPTSignIn } = setupBridge()
  const input = { chatId: chat, accountKey: projectId, previousTurnId: turn, model, prompt: 'Next' }
  const exchange = { id: turn, question: 'Q', reply: 'A', model }
  const saved = { provider: 'openai', connection: 'chatgpt', mode: 'chat', accountKey: projectId, localOnly: false, exchanges: [exchange] }
  for (const change of [
    { accountKey: null }, { accountKey: fileId }, { connection: 'unknown' }, { mode: 'coding' },
    { exchanges: [] }, { exchanges: [{ ...exchange, reply: ' ' }] }, { exchanges: [{ ...exchange, id: projectId }] },
  ]) {
    apiRequest.mockResolvedValueOnce({ data: { ...saved, ...change } })
    expect(await bridge.askChatGPT(documentId, input)).toHaveProperty('error')
  }
  apiRequest.mockResolvedValueOnce({ error: 'Storage unavailable' })
  expect(await bridge.askChatGPT(documentId, input)).toHaveProperty('error')
  let finish
  apiRequest.mockImplementationOnce(() => new Promise(resolve => { finish = resolve }))
  const pending = bridge.askChatGPT(documentId, input)
  await bridge.stopRedstein(documentId)
  expect(apiRequest.mock.calls.at(-1)[1].signal.aborted).toBe(true)
  finish({ data: saved })
  expect(await pending).toHaveProperty('error')
  expect(chatGPTSignIn.requestText).not.toHaveBeenCalled()
})

test('ChatGPT limits a trimmed first prompt to 63,984 Unicode code points and allows a shorter retry', async () => {
  const { bridge, apiRequest, chatGPTSignIn } = setupBridge()
  const input = { chatId: chat, accountKey: projectId, model }
  const prompt = '🌏'.repeat(63_984)
  expect(await bridge.askChatGPT(turn, { ...input, prompt: prompt + 'x' })).toEqual({
    error: 'Shorten your message to 63,984 characters or fewer.',
  })
  expect(chatGPTSignIn.requestText).not.toHaveBeenCalled()
  chatGPTSignIn.requestText.mockResolvedValueOnce({ text: 'OK' })
  expect(await bridge.askChatGPT(turn, { ...input, prompt: ' ' + prompt + '\n' })).toEqual({ reply: 'OK' })
  expect(chatGPTSignIn.requestText.mock.calls[0][0].prompt).toBe(prompt)
  expect(apiRequest).not.toHaveBeenCalled()
})

test('ChatGPT counts all saved messages and sends the full history only when the follow-up fits', async () => {
  const { bridge, apiRequest, chatGPTSignIn } = setupBridge()
  const input = { chatId: chat, accountKey: projectId, previousTurnId: fileId, model, prompt: 'Next' }
  const reply = '🌏'.repeat(64_000 - 5 * 16 - 3 - input.prompt.length)
  apiRequest.mockResolvedValue({ data: {
    provider: 'openai', connection: 'chatgpt', mode: 'chat', accountKey: projectId, localOnly: false,
    exchanges: [{ id: turn, question: 'Q', reply }, { id: fileId, question: 'X', reply: 'Y' }],
  } })
  expect(await bridge.askChatGPT(documentId, { ...input, prompt: 'Next?' })).toEqual({
    error: 'This message and the conversation are too long. Shorten your message or start a new chat.',
  })
  expect(chatGPTSignIn.requestText).not.toHaveBeenCalled()
  chatGPTSignIn.requestText.mockResolvedValueOnce({ text: 'OK' })
  expect(await bridge.askChatGPT(documentId, input)).toEqual({ reply: 'OK' })
  expect(chatGPTSignIn.requestText.mock.calls[0][1].history).toEqual([
    { role: 'user', content: 'Q' }, { role: 'assistant', content: reply },
    { role: 'user', content: 'X' }, { role: 'assistant', content: 'Y' },
  ])
  expect(apiRequest.mock.calls.map(([route]) => route)).toEqual([`desktop/chats/${chat}`, `desktop/chats/${chat}`])
})

test('ChatGPT checks ownership before reporting that even a one-character follow-up cannot fit', async () => {
  const { bridge, apiRequest, chatGPTSignIn } = setupBridge()
  const input = { chatId: chat, accountKey: projectId, previousTurnId: turn, model, prompt: '?' }
  apiRequest.mockResolvedValue({ data: {
    provider: 'openai', connection: 'chatgpt', mode: 'chat', accountKey: projectId, localOnly: false,
    exchanges: [{ id: turn, question: 'Q', reply: 'A'.repeat(64_000 - 3 * 16 - 1) }],
  } })
  expect(await bridge.askChatGPT(documentId, { ...input, accountKey: fileId })).toEqual({
    error: 'Could not verify the conversation for this account. Reopen the chat and try again.',
  })
  expect(await bridge.askChatGPT(documentId, input)).toEqual({
    error: 'This conversation is too long to continue. Start a new chat to keep going.',
  })
  expect(chatGPTSignIn.requestText).not.toHaveBeenCalled()
})

test('ChatGPT reports the model context limit without retrying or falling back to an API key', async () => {
  const { bridge, apiRequest, chatGPTSignIn } = setupBridge()
  chatGPTSignIn.requestText.mockResolvedValueOnce({ error: 'context-limit' })
  expect(await bridge.askChatGPT(turn, { chatId: chat, accountKey: projectId, model, prompt: 'Hello' })).toEqual({
    error: 'This model cannot fit the full conversation. Shorten your message or start a new chat.',
  })
  expect(chatGPTSignIn.requestText).toHaveBeenCalledTimes(1)
  expect(apiRequest).not.toHaveBeenCalled()
})

test('only the signed-in account can link a legacy ChatGPT chat from the main frame', async () => {
  const { bridge, event, chatGPTSignIn, apiRequest } = setupBridge()
  const bind = bridge.desktopChats.bindChatGPT
  chatGPTSignIn.modelPreference.mockResolvedValue({ accountKey: projectId })
  expect(await bind(chat, fileId, turn)).toHaveProperty('error')
  expect(await bind(chat, projectId, '')).toHaveProperty('error')
  expect(apiRequest).not.toHaveBeenCalled()
  apiRequest.mockResolvedValueOnce({ data: { accountKey: projectId } })
  expect(await bind(chat, projectId, turn)).toEqual({ accountKey: projectId })
  const [route, options] = apiRequest.mock.calls[0]
  expect(route).toBe(`desktop/chats/${chat}/bind-chatgpt`)
  expect(options.method).toBe('POST')
  expect(JSON.parse(options.body)).toEqual({ accountKey: projectId, previousTurnId: turn })
  event.senderFrame = {}
  expect(await bind(chat, projectId, turn)).toHaveProperty('error')
  expect(apiRequest).toHaveBeenCalledTimes(1)
})

test('the ChatGPT request bridge rejects invalid callers and never exposes raw errors', async () => {
  const { bridge, event, chatGPTSignIn, apiRequest } = setupBridge()
  const input = { accountKey: chat, model, prompt: 'Hello', effort: 'medium' }
  const request = chatGPTSignIn.requestText.mockRejectedValueOnce(new Error('private details'))
  const failure = await bridge.askChatGPT(turn, { ...input, chatId: chat, token: 'private' })
  expect(failure).toHaveProperty('error')
  expect(failure.error).not.toContain('private')
  expect(request.mock.calls[0][0]).toStrictEqual(input)
  request.mockClear()
  for (const change of [{ chatId: '' }, { previousTurnId: null }, { accountKey: '' }, { model: null }, { effort: 'invalid' }, { prompt: ' ' }]) {
    expect(await bridge.askChatGPT(turn, { ...input, chatId: chat, ...change })).toHaveProperty('error')
  }
  expect(await bridge.askChatGPT('invalid', { ...input, chatId: chat })).toHaveProperty('error')
  event.senderFrame = {}
  expect(await bridge.askChatGPT(turn, { ...input, chatId: chat })).toHaveProperty('error')
  expect(request).not.toHaveBeenCalled()
  expect(apiRequest).not.toHaveBeenCalled()
})

test('ChatGPT isolates simultaneous streams and discards late updates after navigation', async () => {
  const { bridge, chatGPTSignIn, webContents, apiRequest } = setupBridge()
  const updates = vi.fn()
  bridge.onRedsteinUpdate(updates)
  const input = { chatId: chat, accountKey: chat, model, prompt: 'Hello' }
  const streams = []
  chatGPTSignIn.requestText.mockImplementation((_, options) =>
    new Promise(resolve => streams.push({ ...options, resolve })))
  const first = bridge.askChatGPT(turn, input)
  expect(await bridge.askChatGPT(turn, input)).toHaveProperty('error')
  expect(await bridge.askChatGPT(fileId, input)).toHaveProperty('error')
  const second = bridge.askChatGPT(fileId, { ...input, chatId: projectId })
  await vi.waitFor(() => expect(streams).toHaveLength(2))
  streams[1].onDelta('B')
  streams[0].onDelta('A')
  streams[1].resolve({ error: 'incomplete', text: 'B' })
  expect(await second).toHaveProperty('error')
  streams[1].onDelta('late')
  webContents.emit('did-start-navigation', { isMainFrame: true, isSameDocument: false })
  expect(streams[0].signal.aborted).toBe(true)
  streams[0].onDelta('late')
  streams[0].resolve({ text: 'late' })
  expect(await first).toHaveProperty('error')
  expect(updates.mock.calls).toEqual([[fileId, { delta: 'B' }], [turn, { delta: 'A' }]])
  expect(apiRequest).not.toHaveBeenCalled()
})

test('only the main frame can stop a ChatGPT request and late output stays isolated', async () => {
  const { bridge, chatGPTSignIn, webContents, event, apiRequest } = setupBridge()
  const updates = vi.fn()
  bridge.onRedsteinUpdate(updates)
  const input = { chatId: chat, accountKey: chat, model, prompt: 'Hello' }
  const streams = []
  chatGPTSignIn.requestText.mockImplementation((_, options) =>
    new Promise(resolve => streams.push({ ...options, resolve })))
  const first = bridge.askChatGPT(turn, input)
  const second = bridge.askChatGPT(fileId, { ...input, chatId: projectId })
  await vi.waitFor(() => expect(streams).toHaveLength(2))
  const [stopped, ongoing] = streams

  event.senderFrame = {}
  await bridge.stopRedstein(turn)
  expect(stopped.signal.aborted).toBe(false)
  stopped.onDelta('Partial')
  stopped.signal.addEventListener('abort', () => stopped.onDelta('during abort'))
  event.senderFrame = webContents.mainFrame
  await bridge.stopRedstein(turn)
  expect(stopped.signal.aborted).toBe(true)
  stopped.onDelta('late')
  stopped.resolve({ text: 'Partial and late' })
  expect(await first).toHaveProperty('error')

  expect(ongoing.signal.aborted).toBe(false)
  ongoing.onDelta('Other reply')
  ongoing.resolve({ text: 'Other reply' })
  expect(await second).toEqual({ reply: 'Other reply' })
  expect(updates.mock.calls).toEqual([[turn, { delta: 'Partial' }], [fileId, { delta: 'Other reply' }]])
  expect(chatGPTSignIn.requestText).toHaveBeenCalledTimes(2)
  expect(apiRequest).not.toHaveBeenCalled()
})

test('ChatGPT models expose only display fields and safe failures to the main frame', async () => {
  const { bridge, chatGPTSignIn, event, apiRequest } = setupBridge()
  const model = {
    slug: 'example', displayName: 'Example', reasoningEfforts: ['low', 'high'], defaultReasoningEffort: 'low',
    speeds: ['fast', 'ultrafast'],
  }
  chatGPTSignIn.listModels
    .mockResolvedValueOnce({ models: [{ ...model, fastTier: 'priority', token: 'private' }], secret: 'private' })
    .mockResolvedValueOnce({ models: [{ ...model, slug: ' ' }] })
    .mockResolvedValueOnce({ error: 'private' })
    .mockRejectedValueOnce(new Error('private'))
  expect(await bridge.listChatGPTModels('true')).toStrictEqual({ models: [model] })
  expect(chatGPTSignIn.listModels).toHaveBeenCalledWith(false)
  for (let i = 0; i < 3; i++) {
    expect(await bridge.listChatGPTModels()).toStrictEqual({ error: 'Could not load ChatGPT models. Try again.' })
  }
  event.senderFrame = {}
  expect(await bridge.listChatGPTModels()).toHaveProperty('error')
  expect(chatGPTSignIn.listModels).toHaveBeenCalledTimes(4)
  expect(apiRequest).not.toHaveBeenCalled()
})

test('only the main frame can access ChatGPT sign-in and disconnect', async () => {
  const { bridge, chatGPTSignIn, event, apiRequest } = setupBridge()
  chatGPTSignIn.start.mockResolvedValueOnce({ status: 'denied' })
  expect(await bridge.chatGPTSignIn.start('ignored')).toEqual({ status: 'denied' })
  expect(chatGPTSignIn.start).toHaveBeenCalledWith()
  await bridge.chatGPTSignIn.cancel()
  event.senderFrame = {}
  expect(await bridge.chatGPTSignIn.account()).toBeNull()
  expect(chatGPTSignIn.account).not.toHaveBeenCalled()
  expect(await bridge.chatGPTSignIn.start()).toEqual({ status: 'error' })
  expect(await bridge.chatGPTSignIn.disconnect()).toEqual({ status: 'error' })
  expect(chatGPTSignIn.disconnect).not.toHaveBeenCalled()
  await bridge.chatGPTSignIn.cancel()
  expect(chatGPTSignIn.start).toHaveBeenCalledTimes(1)
  expect(chatGPTSignIn.cancel).toHaveBeenCalledTimes(1)
  expect(apiRequest).not.toHaveBeenCalled()
})

test.each([
  [true, true],
  [false, false],
  [undefined, false],
  ['true', false],
  [1, false],
])('ChatGPT sign-in and account lookup expose only display fields for planAccess=%j', async (planAccess, granted) => {
  const { bridge, chatGPTSignIn } = setupBridge()
  const display = { email: 'alex@example.com', name: null, planAccess: granted }
  const account = { ...display, planAccess, sub: 'private', refreshToken: 'private', scope: 'chatgpt.tokens.use.direct' }
  chatGPTSignIn.start.mockResolvedValueOnce({ status: 'signed-in', account, accessToken: 'private' })
  chatGPTSignIn.account.mockResolvedValueOnce(null).mockResolvedValueOnce(account)
  expect(await bridge.chatGPTSignIn.account()).toBeNull()
  expect(await bridge.chatGPTSignIn.start()).toStrictEqual({ status: 'signed-in', account: display })
  expect(await bridge.chatGPTSignIn.account('ignored')).toStrictEqual(display)
  expect(chatGPTSignIn.account).toHaveBeenLastCalledWith()
})

test('local ChatGPT disconnect exposes only known statuses and never calls the backend', async () => {
  const { bridge, chatGPTSignIn, apiRequest } = setupBridge()
  for (const status of ['disconnected', 'storage-error']) {
    chatGPTSignIn.disconnect.mockResolvedValueOnce({ status, refreshToken: 'private' })
    expect(await bridge.chatGPTSignIn.disconnect('ignored')).toStrictEqual({ status })
    expect(chatGPTSignIn.disconnect).toHaveBeenLastCalledWith()
  }
  chatGPTSignIn.disconnect.mockResolvedValueOnce({ status: 'private' }).mockRejectedValueOnce(new Error('private'))
  expect(await bridge.chatGPTSignIn.disconnect()).toStrictEqual({ status: 'error' })
  expect(await bridge.chatGPTSignIn.disconnect()).toStrictEqual({ status: 'error' })
  expect(apiRequest).not.toHaveBeenCalled()
})

test('ChatGPT storage and expiry errors expose only recognized status codes', async () => {
  const { bridge, chatGPTSignIn } = setupBridge()
  const privateFields = { email: 'private', name: 'private', refreshToken: 'private' }
  for (const status of ['storage-error', 'expired']) {
    chatGPTSignIn.account.mockResolvedValueOnce({ status, ...privateFields })
    expect(await bridge.chatGPTSignIn.account()).toStrictEqual({ status })
  }
  chatGPTSignIn.account.mockResolvedValueOnce({ status: 'private', ...privateFields })
  expect(await bridge.chatGPTSignIn.account()).toBeNull()
  for (const status of ['storage-error', 'unavailable']) {
    chatGPTSignIn.start.mockResolvedValueOnce({ status, ...privateFields })
    expect(await bridge.chatGPTSignIn.start()).toStrictEqual({ status })
  }
})

test('ChatGPT sign-in rejects malformed display fields and suppresses private errors', async () => {
  const { bridge, chatGPTSignIn } = setupBridge()
  const account = { email: null, name: { token: 'private' } }
  chatGPTSignIn.start.mockResolvedValueOnce({ status: 'signed-in', account })
    .mockResolvedValueOnce({ status: 'invalid', details: 'private' })
    .mockResolvedValueOnce({ status: 'private' })
  chatGPTSignIn.account.mockResolvedValueOnce(account).mockRejectedValueOnce(new Error('private'))
  expect(await bridge.chatGPTSignIn.account()).toBeNull()
  expect(await bridge.chatGPTSignIn.account()).toStrictEqual({ status: 'storage-error' })
  expect(await bridge.chatGPTSignIn.start()).toStrictEqual({ status: 'invalid' })
  expect(await bridge.chatGPTSignIn.start()).toStrictEqual({ status: 'invalid' })
  expect(await bridge.chatGPTSignIn.start()).toStrictEqual({ status: 'error' })
})

test('ChatGPT sign-in hides internal errors and allows retry', async () => {
  const { bridge, chatGPTSignIn } = setupBridge()
  chatGPTSignIn.start.mockRejectedValueOnce(new Error('private sign-in details'))
    .mockResolvedValueOnce({ status: 'cancelled' })
  expect(await bridge.chatGPTSignIn.start()).toEqual({ status: 'error' })
  expect(await bridge.chatGPTSignIn.start()).toEqual({ status: 'cancelled' })
})

test('ChatGPT sign-in is cancelled when the main document or renderer goes away', () => {
  const { webContents, chatGPTSignIn } = setupBridge()
  webContents.emit('did-start-navigation', { isMainFrame: false, isSameDocument: false })
  webContents.emit('did-start-navigation', { isMainFrame: true, isSameDocument: true })
  expect(chatGPTSignIn.cancel).not.toHaveBeenCalled()
  webContents.emit('did-start-navigation', { isMainFrame: true, isSameDocument: false })
  expect(chatGPTSignIn.cancel).toHaveBeenCalledTimes(1)
  webContents.emit('render-process-gone')
  expect(chatGPTSignIn.cancel).toHaveBeenCalledTimes(2)
  webContents.emit('destroyed')
  expect(chatGPTSignIn.cancel).toHaveBeenCalledTimes(3)
})

test('other frames cannot access chat history, sources, replies or provider settings', async () => {
  const { bridge, event, apiRequest, shell } = setupBridge()
  event.senderFrame = {}
  const results = await Promise.all([
    bridge.desktopChats.projects(), bridge.desktopChats.createProject('Travel'),
    bridge.desktopChats.projects('coding'), bridge.desktopChats.createProject('Build', 'coding'),
    bridge.desktopChats.renameProject(projectId, 'Build', 'coding'),
    bridge.desktopChats.renameProject(projectId, 'Plans'), bridge.desktopChats.deleteProject(projectId),
    bridge.desktopChats.projectContext(projectId), bridge.desktopChats.saveInstructions(projectId, 'Plan'),
    bridge.desktopChats.addProjectFiles(projectId, [projectFile]), bridge.desktopChats.projectFile(projectId, fileId),
    bridge.desktopChats.removeProjectFile(projectId, fileId),
    bridge.desktopChats.documents(projectId), bridge.desktopChats.createDocument(projectId, 'Plan', ''),
    bridge.desktopChats.document(projectId, documentId), bridge.desktopChats.deleteDocument(projectId, documentId, 1),
    bridge.desktopChats.saveDocument(projectId, documentId, 'Plan', '', 1),
    bridge.desktopChats.list(), bridge.desktopChats.load(chat), bridge.desktopChats.delete(chat),
    bridge.desktopChats.delete(chat, 'coding'),
    bridge.desktopChats.generateTitle(chat, turn), bridge.desktopChats.save(chat, turn, 'Hi', '', model),
    bridge.desktopChats.branch(chat, turn, 'Hi', model),
    bridge.desktopChats.image(chat, turn, 0),
    bridge.desktopChats.update(chat, { archived: true }), bridge.desktopChats.moveToCoding(chat, projectId),
    bridge.askRedstein('Hi', chat, turn, model), bridge.listOpenAIModels(),
    bridge.listReceiptModels(), bridge.scanOpenAIReceipt(model, receipt),
    bridge.openAISettings.status(), bridge.openAISettings.testAndSave('test'), bridge.openAISettings.disconnect(),
  ])
  for (const result of results) expect(result.error).toBeTruthy()
  expect(await bridge.openChatSource('https://example.org')).toBe(false)
  expect(shell.openExternal).not.toHaveBeenCalled()
  expect(apiRequest).not.toHaveBeenCalled()
})

test('Coding history and archive changes are scoped and never expose thread IDs', async () => {
  const summary = { id: chat, title: 'Plan', projectId, mode: 'codex' }
  const { apiRequest, bridge: { desktopChats } } = setupBridge()
  apiRequest.mockResolvedValueOnce({ data: { chats: [summary] } })
    .mockResolvedValueOnce({ data: { ...savedCodex, projectId } })
    .mockResolvedValueOnce({ data: { ...summary, archived: true } })
  expect(await desktopChats.list('coding')).toEqual({ chats: [summary] })
  const loaded = await desktopChats.load(chat, 'coding')
  expect(loaded).toMatchObject({ projectId, model, exchanges: savedCodex.exchanges })
  expect(loaded).not.toHaveProperty('codexThreadId')
  expect(await desktopChats.update(chat, { archived: true }, 'coding')).toEqual({ ...summary, archived: true })
  expect(apiRequest.mock.calls.map(([route]) => route)).toEqual([
    'desktop/chats?workspace=coding', `desktop/chats/${chat}?workspace=coding`, `desktop/chats/${chat}?workspace=coding`,
  ])
  expect(apiRequest.mock.lastCall[1]).toMatchObject({ method: 'PATCH', body: '{"archived":true}' })
})

test('Coding chat moves and deletion lock the chat and use only the requested workspace', async () => {
  const { apiRequest, bridge: { desktopChats } } = setupBridge()
  const pending = Promise.withResolvers()
  const route = `desktop/chats/${chat}?workspace=coding`
  apiRequest.mockReturnValueOnce(pending.promise)
  const move = desktopChats.update(chat, { projectId }, 'coding')
  expect(await desktopChats.delete(chat, 'coding')).toHaveProperty('error')
  expect(apiRequest).toHaveBeenCalledExactlyOnceWith(route, expect.objectContaining({
    method: 'PATCH', body: JSON.stringify({ projectId }),
  }), undefined)
  pending.resolve({ data: { id: chat, projectId } })
  await move
  apiRequest.mockResolvedValue({ data: { deleted: true } })
  expect(await desktopChats.delete(chat, 'coding')).toEqual({ deleted: true })
  expect(apiRequest.mock.lastCall).toEqual([route, { method: 'DELETE' }, undefined])
  expect(await desktopChats.delete(chat)).toEqual({ deleted: true })
  expect(apiRequest.mock.lastCall).toEqual([`desktop/chats/${chat}`, { method: 'DELETE' }, undefined])
})

test('invalid history scopes and move identifiers make no API request', async () => {
  const { apiRequest, bridge: { desktopChats } } = setupBridge()
  for (const value of [null, '../', 'coding&workspace=chat']) {
    expect(await desktopChats.list(value)).toHaveProperty('error')
    expect(await desktopChats.load(chat, value)).toHaveProperty('error')
    expect(await desktopChats.delete(chat, value)).toHaveProperty('error')
    expect(await desktopChats.delete(value, 'coding')).toHaveProperty('error')
    expect(await desktopChats.update(chat, { archived: true }, value)).toHaveProperty('error')
    expect(await desktopChats.moveToCoding(chat, value)).toHaveProperty('error')
    expect(await desktopChats.moveToCoding(value, projectId)).toHaveProperty('error')
  }
  expect(await desktopChats.moveToCoding(chat)).toHaveProperty('error')
  expect(apiRequest).not.toHaveBeenCalled()
})

test('a move locks the source chat until the API returns and allows a retry after failure', async () => {
  const { bridge, apiRequest } = setupBridge()
  const move = () => bridge.desktopChats.moveToCoding(chat, projectId)
  const deferred = Promise.withResolvers()
  apiRequest.mockReturnValueOnce(deferred.promise)
  const pending = move()
  expect(await move()).toHaveProperty('error')
  expect(await bridge.sendCodexMessage(documentId, { ...legacyInput, previousTurnId: fileId })).toEqual({ status: 'busy' })
  expect(apiRequest).toHaveBeenCalledOnce()
  expect(apiRequest.mock.lastCall[0]).toBe(`desktop/chats/${chat}/move-to-coding`)
  expect(apiRequest.mock.lastCall[1]).toMatchObject({ method: 'POST', body: JSON.stringify({ projectId }) })
  deferred.resolve({ error: 'Project not found.' })
  expect(await pending).toEqual({ error: 'Project not found.' })
  const summary = { id: chat, title: 'Plan', projectId, mode: 'codex' }
  apiRequest.mockResolvedValueOnce({ data: summary })
  expect(await move()).toEqual(summary)
})

test('a running or unsaved Codex turn prevents moving its chat', async () => {
  const withCodexAccess = vi.fn(run => run({ signal: new AbortController().signal }))
  const { bridge, apiRequest, sendCodexTurn } = setupBridge(vi.fn(), { withCodexAccess })
  apiRequest.mockResolvedValueOnce({ data: savedCodex })
  sendCodexTurn.mockResolvedValueOnce({ status: 'success', text: 'Answer', threadId: chat })
  const pending = bridge.sendCodexMessage(documentId, { ...legacyInput, previousTurnId: fileId })
  expect(await bridge.desktopChats.moveToCoding(chat, projectId)).toHaveProperty('error')
  expect(await bridge.desktopChats.delete(chat, 'coding')).toHaveProperty('error')
  expect(await pending).toHaveProperty('status', 'success')
  expect(await bridge.desktopChats.delete(chat, 'coding')).toHaveProperty('error')
  expect(await bridge.desktopChats.moveToCoding(chat, projectId)).toHaveProperty('error')
  expect(apiRequest).toHaveBeenCalledOnce()
})

test('project management uses local routes, trims names and returns server errors', async () => {
  const { bridge: { desktopChats }, apiRequest } = setupBridge()
  const project = { id: projectId, name: 'Travel' }
  const renamed = { ...project, name: 'Plans' }
  apiRequest.mockResolvedValueOnce({ data: { projects: [project] } })
    .mockResolvedValueOnce({ data: project })
    .mockResolvedValueOnce({ data: renamed })
    .mockResolvedValueOnce({ data: { deleted: true } })
    .mockResolvedValueOnce({ error: 'Missing project.' })
  expect(await desktopChats.projects()).toEqual({ projects: [project] })
  expect(await desktopChats.createProject(' Travel ')).toEqual(project)
  expect(await desktopChats.renameProject(projectId, ' Plans ')).toEqual(renamed)
  expect(await desktopChats.deleteProject(projectId)).toEqual({ deleted: true })
  const headers = { 'Content-Type': 'application/json' }
  expect(apiRequest.mock.calls).toEqual([
    ['desktop/projects', undefined, undefined],
    ['desktop/projects', { method: 'POST', headers, body: JSON.stringify({ name: 'Travel' }) }, undefined],
    [`desktop/projects/${projectId}`, { method: 'PATCH', headers, body: JSON.stringify({ name: 'Plans' }) }, undefined],
    [`desktop/projects/${projectId}`, { method: 'DELETE' }, undefined],
  ])
  expect(await desktopChats.deleteProject(projectId)).toEqual({ error: 'Missing project.' })
})

test.each([
  ['chat', ''],
  ['coding', '?workspace=coding'],
])('project listing, creation and renaming use the %s workspace', async (workspace, query) => {
  const { bridge: { desktopChats }, apiRequest } = setupBridge()
  const route = `desktop/projects${query}`
  const project = { id: projectId, name: 'Build' }
  const renamed = { ...project, name: 'Desktop' }
  apiRequest.mockResolvedValueOnce({ data: { projects: [project] } }).mockResolvedValueOnce({ data: project })
    .mockResolvedValueOnce({ data: renamed })
  expect(await desktopChats.projects(workspace)).toEqual({ projects: [project] })
  expect(await desktopChats.createProject(' Build ', workspace)).toEqual(project)
  expect(await desktopChats.renameProject(projectId, ' Desktop ', workspace)).toEqual(renamed)
  const headers = { 'Content-Type': 'application/json' }
  expect(apiRequest.mock.calls).toEqual([
    [route, undefined, undefined],
    [route, { method: 'POST', headers, body: JSON.stringify({ name: 'Build' }) }, undefined],
    [`desktop/projects/${projectId}${query}`, { method: 'PATCH', headers, body: JSON.stringify({ name: 'Desktop' }) }, undefined],
  ])
})

test.each(['icon:heart:blue', 'emoji:rocket'])('Coding project creation includes the selected logo %s', async logo => {
  const { bridge: { desktopChats }, apiRequest } = setupBridge()
  const project = { id: projectId, name: 'Build', logo }
  apiRequest.mockResolvedValueOnce({ data: project })
  expect(await desktopChats.createProject(' Build ', 'coding', logo)).toEqual(project)
  expect(apiRequest).toHaveBeenCalledWith('desktop/projects?workspace=coding', {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ name: 'Build', logo }),
  }, undefined)
})

test('project creation rejects malformed logos and logos outside Coding before calling the API', async () => {
  const { bridge: { desktopChats }, apiRequest } = setupBridge()
  for (const workspace of [undefined, 'chat']) {
    expect(await desktopChats.createProject('Build', workspace, 'emoji:rocket')).toHaveProperty('error')
  }
  for (const logo of ['icon:folder:cyan', 'emoji:../file', 1]) {
    expect(await desktopChats.createProject('Build', 'coding', logo)).toHaveProperty('error')
  }
  expect(apiRequest).not.toHaveBeenCalled()
})

test('project listing, creation and renaming reject invalid workspaces before calling the API', async () => {
  const { bridge: { desktopChats }, apiRequest } = setupBridge()
  for (const workspace of [null, '', 'finance', 'coding&workspace=chat', ['coding']]) {
    expect(await desktopChats.projects(workspace)).toHaveProperty('error')
    expect(await desktopChats.createProject('Build', workspace)).toHaveProperty('error')
    expect(await desktopChats.renameProject(projectId, 'Build', workspace)).toHaveProperty('error')
  }
  expect(apiRequest).not.toHaveBeenCalled()
})

test('project instructions and files use scoped local routes and exclude file paths', async () => {
  const { bridge: { desktopChats }, apiRequest } = setupBridge()
  const context = { instructions: 'Plan', files: [] }
  const file = { ...projectFile, size: 2 }
  const withFile = { ...context, files: [{ id: fileId, name: file.name, mime: file.mime, size: file.size }] }
  apiRequest.mockResolvedValueOnce({ data: context }).mockResolvedValueOnce({ data: context })
    .mockResolvedValueOnce({ data: withFile }).mockResolvedValueOnce({ data: file })
    .mockResolvedValueOnce({ data: context }).mockResolvedValueOnce({ error: 'File missing.' })
  expect(await desktopChats.projectContext(projectId)).toEqual(context)
  expect(await desktopChats.saveInstructions(projectId, ' Plan ')).toEqual(context)
  expect(await desktopChats.addProjectFiles(projectId, [{ ...file, path: 'private/plan.txt' }])).toEqual(withFile)
  expect(await desktopChats.projectFile(projectId, fileId)).toEqual(file)
  expect(await desktopChats.removeProjectFile(projectId, fileId)).toEqual(context)
  expect(await desktopChats.projectFile(projectId, fileId)).toEqual({ error: 'File missing.' })
  const route = `desktop/projects/${projectId}/context`
  const headers = { 'Content-Type': 'application/json' }
  expect(apiRequest.mock.calls).toEqual([
    [route, undefined, undefined],
    [route, { method: 'PATCH', headers, body: JSON.stringify({ instructions: 'Plan' }) }, undefined],
    [`${route}/files`, { method: 'POST', headers, body: JSON.stringify({ attachments: [projectFile] }) }, undefined],
    [`${route}/files/${fileId}`, undefined, undefined],
    [`${route}/files/${fileId}`, { method: 'DELETE' }, undefined],
    [`${route}/files/${fileId}`, undefined, undefined],
  ])
})

test('project context rejects bad IDs and invalid inputs before calling the API', async () => {
  const { bridge: { desktopChats }, apiRequest } = setupBridge()
  expect(await desktopChats.projectContext('../chats')).toHaveProperty('error')
  expect(await desktopChats.projectFile(projectId, '../chats')).toHaveProperty('error')
  expect(await desktopChats.removeProjectFile(projectId, null)).toHaveProperty('error')
  for (const value of [null, 10, 'a'.repeat(4001)]) {
    expect(await desktopChats.saveInstructions(projectId, value)).toHaveProperty('error')
  }
  for (const files of [undefined, [], [{}], Array(5).fill(projectFile)]) {
    expect(await desktopChats.addProjectFiles(projectId, files)).toHaveProperty('error')
  }
  expect(apiRequest).not.toHaveBeenCalled()
})

test('standalone Canvas uses the local library and validates edits before sending', async () => {
  const { bridge: { desktopChats }, apiRequest } = setupBridge()
  const route = 'desktop/canvas/documents'
  const item = `${route}/${documentId}`
  const headers = { 'Content-Type': 'application/json' }
  apiRequest.mockResolvedValue({ data: {} })
  await desktopChats.canvasDocuments()
  await desktopChats.createCanvasDocument(' Plan ', '  Draft')
  await desktopChats.canvasDocument(documentId)
  await desktopChats.saveCanvasDocument(documentId, 'Plan', 'Edited', 1)
  await desktopChats.deleteCanvasDocument(documentId, 2)
  expect(apiRequest.mock.calls).toEqual([
    [route, undefined, undefined],
    [route, { method: 'POST', headers, body: JSON.stringify({ title: 'Plan', content: '  Draft' }) }, undefined],
    [item, undefined, undefined],
    [item, { method: 'PATCH', headers, body: JSON.stringify({ title: 'Plan', content: 'Edited', version: 1 }) }, undefined],
    [`${item}?version=2`, { method: 'DELETE' }, undefined],
  ])
  expect(await desktopChats.canvasDocument('bad')).toHaveProperty('error')
  expect(await desktopChats.createCanvasDocument('', '')).toHaveProperty('error')
  expect(await desktopChats.saveCanvasDocument(documentId, 'Plan', '', 0)).toHaveProperty('error')
  expect(await desktopChats.deleteCanvasDocument(documentId, -1)).toHaveProperty('error')
  expect(apiRequest).toHaveBeenCalledTimes(5)
})

test('documents preserve whitespace, scope requests to a project and pass through conflicts', async () => {
  const { bridge: { desktopChats }, apiRequest } = setupBridge()
  const route = `desktop/projects/${projectId}/documents`
  const item = `${route}/${documentId}`
  const headers = { 'Content-Type': 'application/json' }
  const original = { id: documentId, title: 'Plan', content: '', version: 1 }
  const content = '  Day one\n   Day two\n'
  const updated = { ...original, content, version: 2 }
  const conflict = { error: 'Document changed.' }
  apiRequest.mockResolvedValueOnce({ data: { documents: [] } }).mockResolvedValueOnce({ data: original })
    .mockResolvedValueOnce({ data: original }).mockResolvedValueOnce({ data: updated })
    .mockResolvedValueOnce(conflict).mockResolvedValueOnce({ data: { deleted: true } })
  expect(await desktopChats.documents(projectId)).toEqual({ documents: [] })
  expect(await desktopChats.createDocument(projectId, ' Plan ', '')).toEqual(original)
  expect(await desktopChats.document(projectId, documentId)).toEqual(original)
  expect(await desktopChats.saveDocument(projectId, documentId, ' Plan ', content, 1)).toEqual(updated)
  expect(await desktopChats.deleteDocument(projectId, documentId, 1)).toEqual(conflict)
  expect(await desktopChats.deleteDocument(projectId, documentId, 2)).toEqual({ deleted: true })
  expect(apiRequest.mock.calls).toEqual([
    [route, undefined, undefined],
    [route, { method: 'POST', headers, body: JSON.stringify({ title: 'Plan', content: '' }) }, undefined],
    [item, undefined, undefined],
    [item, { method: 'PATCH', headers, body: JSON.stringify({ title: 'Plan', content, version: 1 }) }, undefined],
    [`${item}?version=1`, { method: 'DELETE' }, undefined],
    [`${item}?version=2`, { method: 'DELETE' }, undefined],
  ])
})

test('document validation blocks invalid IDs, versions and text before calling the API', async () => {
  const { bridge: { desktopChats }, apiRequest } = setupBridge()
  expect(await desktopChats.documents('../')).toHaveProperty('error')
  expect(await desktopChats.document(projectId, 'bad')).toHaveProperty('error')
  expect(await desktopChats.saveDocument(projectId, 'bad', 'Plan', '', 1)).toHaveProperty('error')
  expect(await desktopChats.deleteDocument(projectId, 'bad', 1)).toHaveProperty('error')
  for (const version of [0, -1, 1.5, '1', undefined, Number.MAX_SAFE_INTEGER + 1]) {
    expect(await desktopChats.saveDocument(projectId, documentId, 'Plan', '', version)).toHaveProperty('error')
    expect(await desktopChats.deleteDocument(projectId, documentId, version)).toHaveProperty('error')
  }
  for (const [title, body] of [[' ', ''], ['a'.repeat(101), ''], [null, ''], ['Plan', 5], ['Plan', 'a'.repeat(200001)]]) {
    expect(await desktopChats.createDocument(projectId, title, body)).toHaveProperty('error')
    expect(await desktopChats.saveDocument(projectId, documentId, title, body, 1)).toHaveProperty('error')
  }
  expect(apiRequest).not.toHaveBeenCalled()
  apiRequest.mockResolvedValue({ data: { version: 1 } })
  expect(await desktopChats.createDocument(projectId, '🌍'.repeat(100), 'a'.repeat(200000))).toEqual({ version: 1 })
})

test('project membership is optional on save and can be assigned or cleared on update', async () => {
  const { bridge: { desktopChats }, apiRequest } = setupBridge()
  apiRequest.mockResolvedValue({ data: { id: chat, title: 'Plan', projectId } })
  const file = { name: 'note.txt', mime: 'text/plain', data: 'SGk=' }
  expect(await desktopChats.save(chat, turn, 'Plan', '', model, [file], projectId)).toHaveProperty('projectId', projectId)
  await desktopChats.update(chat, { projectId, pinned: true })
  await desktopChats.update(chat, { projectId: null })
  expect(apiRequest.mock.calls.map(([, options]) => JSON.parse(options.body))).toEqual([
    { question: 'Plan', reply: '', model, attachments: [file], projectId },
    { projectId, pinned: true },
    { projectId: null },
  ])
})

test.each(['chatgpt', 'openai-api'])('history preserves %s routing and per-turn effort for the same model', async connection => {
  const { bridge, apiRequest, chatGPTSignIn } = setupBridge()
  const { desktopChats } = bridge
  chatGPTSignIn.modelPreference.mockResolvedValue({ accountKey: fileId })
  const metadata = { provider: 'openai', connection, mode: 'chat' }
  const summary = { ...metadata, id: chat, projectId, title: 'Hi' }
  const exchange = { id: turn, question: 'Hi', reply: 'Hello', model, effort: 'medium' }
  const opened = { ...metadata, exchanges: [exchange] }
  const binding = { accountKey: fileId, ...(connection === 'chatgpt' && { previousTurnId: documentId }) }
  const options = { connection, effort: 'medium', ...binding }
  if (connection === 'chatgpt') {
    apiRequest.mockResolvedValueOnce({ data: { ...metadata, accountKey: fileId, localOnly: false,
      exchanges: [{ ...exchange, id: documentId }] } })
    chatGPTSignIn.requestText.mockResolvedValueOnce({ text: 'Hello' })
    expect(await bridge.askChatGPT(turn, { ...binding, chatId: chat, prompt: 'Hi', model, effort: 'medium' }))
      .toEqual({ reply: 'Hello' })
  } else {
    apiRequest.mockResolvedValueOnce({ data: { title: 'Hi' } })
    await desktopChats.save(chat, turn, 'Hi', '', model, undefined, projectId, { ...options, previousTurnId: documentId })
    expect(JSON.parse(apiRequest.mock.calls[0][1].body)).toMatchObject({ previousTurnId: documentId, accountKey: fileId })
    apiRequest.mockResolvedValueOnce({ data: { reply: 'Hello' } })
    expect(await bridge.askRedstein('Hi', chat, turn, model, 'medium', fileId)).toEqual({ reply: 'Hello' })
  }
  apiRequest.mockClear()
  expect(await desktopChats.save(chat, turn, 'Hi', 'Hel', model, undefined, projectId, options)).toHaveProperty('error')
  expect(await desktopChats.save(chat, turn, 'Hi', 'Hello', model, undefined, projectId, { ...options, effort: 'low' }))
    .toHaveProperty('error')
  expect(apiRequest).not.toHaveBeenCalled()
  apiRequest.mockResolvedValueOnce({ data: { ...summary, needs_title: false } })
    .mockResolvedValueOnce({ data: { chats: [summary] } })
    .mockResolvedValueOnce({ data: opened })
  expect(await desktopChats.save(chat, turn, 'Hi', 'Hello', model, undefined, projectId, options))
    .toEqual({ ...summary, needs_title: false })
  const [route, request] = apiRequest.mock.calls[0]
  expect(route).toBe(`desktop/chats/${chat}/turns/${turn}${connection === 'chatgpt' ? '/chatgpt' : ''}`)
  expect(request.method).toBe('PUT')
  expect(JSON.parse(request.body)).toEqual({
    question: 'Hi', reply: 'Hello', model, projectId, ...metadata, effort: 'medium',
    ...binding,
  })
  expect(await desktopChats.list()).toEqual({ chats: [summary] })
  expect(await desktopChats.load(chat)).toEqual(opened)
  expect(apiRequest).toHaveBeenCalledTimes(3)
})

test('invalid or incomplete ChatGPT saves are rejected and storage failures never fall back to an API save', async () => {
  const { bridge, apiRequest, event, chatGPTSignIn } = setupBridge()
  const { desktopChats } = bridge
  const plan = { connection: 'chatgpt', accountKey: fileId }
  const save = options => desktopChats.save(chat, turn, 'Hi', 'Hello', model, undefined, undefined, options)
  for (const options of [null, {}, { connection: 'other' }, { connection: 'chatgpt' }, { ...plan, previousTurnId: '' }, { ...plan, effort: 'bad' }]) {
    expect(await save(options)).toHaveProperty('error')
  }
  for (const args of [[' ', 'Hello', model], ['Hi', ' ', model], ['Hi', 'Hello'], ['Hi', 'Hello', model, [projectFile]]]) {
    const [question, answer, choice, files] = args
    expect(await desktopChats.save(chat, turn, question, answer, choice, files, undefined, plan)).toHaveProperty('error')
  }
  expect(await save(plan)).toHaveProperty('error')
  expect(apiRequest).not.toHaveBeenCalled()
  chatGPTSignIn.requestText.mockResolvedValueOnce({ text: 'Hello' })
  await bridge.askChatGPT(turn, { chatId: chat, prompt: 'Hi', model, accountKey: fileId })
  apiRequest.mockResolvedValueOnce({ error: 'Route unavailable.' })
  expect(await save(plan)).toEqual({ error: 'Route unavailable.' })
  event.senderFrame = {}
  expect(await save(plan)).toHaveProperty('error')
  expect(apiRequest).toHaveBeenCalledTimes(1)
})

test('invalid project IDs or names never reach the API', async () => {
  const { bridge: { desktopChats }, apiRequest } = setupBridge()
  for (const name of [null, {}, '  ', 'a'.repeat(81)]) {
    expect(await desktopChats.createProject(name)).toHaveProperty('error')
    expect(await desktopChats.renameProject(projectId, name)).toHaveProperty('error')
  }
  for (const id of ['../chats', '', 42]) {
    expect(await desktopChats.renameProject(id, 'Plans')).toHaveProperty('error')
    expect(await desktopChats.deleteProject(id)).toHaveProperty('error')
    expect(await desktopChats.update(chat, { projectId: id })).toHaveProperty('error')
    expect(await desktopChats.save(chat, turn, 'Hi', '', model, undefined, id)).toHaveProperty('error')
  }
  expect(apiRequest).not.toHaveBeenCalled()
})

test('chat image reads one stored position and returns only the image fields', async () => {
  const { bridge, apiRequest } = setupBridge()
  const image = { mime: 'image/png', data: 'iVBORw0KGgo=' }
  apiRequest.mockResolvedValueOnce({ data: { ...image, name: 'example.png' } })
  expect(await bridge.desktopChats.image(chat, turn, 3)).toEqual(image)
  expect(apiRequest).toHaveBeenCalledWith(`desktop/chats/${chat}/turns/${turn}/images/3`, undefined, undefined)
  apiRequest.mockResolvedValueOnce({ error: 'Missing image.' })
  expect(await bridge.desktopChats.image(chat, turn, 0)).toEqual({ error: 'Missing image.' })
})

test('chat image rejects invalid IDs, positions, unsupported types and malformed data', async () => {
  const { bridge, apiRequest } = setupBridge()
  for (const args of [['bad', turn, 0], [chat, 'bad', 0], [chat, turn, -1], [chat, turn, 4],
    [chat, turn, 1.5], [chat, turn, '1']]) {
    expect(await bridge.desktopChats.image(...args)).toHaveProperty('error')
  }
  expect(apiRequest).not.toHaveBeenCalled()
  for (const data of [null, { mime: 'image/svg+xml', data: 'YWJj' }, { mime: 'application/pdf', data: 'YWJj' },
    { mime: 'image/jpeg', data: '' }, { mime: 'image/webp', data: '!!!!' }]) {
    apiRequest.mockResolvedValueOnce({ data })
    expect(await bridge.desktopChats.image(chat, turn, 0)).toHaveProperty('error')
  }
})

test('chat updates forward only supplied fields and return the saved summary or error', async () => {
  const { bridge, apiRequest } = setupBridge()
  const summary = { id: chat, title: 'Weekend', pinned: true, archived: false }
  apiRequest.mockResolvedValueOnce({ data: summary }).mockResolvedValueOnce({ error: 'Missing chat.' })
  expect(await bridge.desktopChats.update(chat, { title: ' Weekend ', pinned: true, archived: false })).toEqual(summary)
  expect(apiRequest).toHaveBeenCalledWith(`desktop/chats/${chat}`, {
    method: 'PATCH', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ title: 'Weekend', pinned: true, archived: false }),
  }, undefined)
  expect(await bridge.desktopChats.update(chat, { pinned: false })).toEqual({ error: 'Missing chat.' })
  expect(JSON.parse(apiRequest.mock.calls[1][1].body)).toEqual({ pinned: false })
})

test('chat updates reject invalid IDs, keys, titles and flags before calling the API', async () => {
  const { bridge, apiRequest } = setupBridge()
  expect(await bridge.desktopChats.update('bad', { pinned: true })).toHaveProperty('error')
  for (const changes of [
    undefined, null, {}, [], 'title', { title: 1 }, { title: '  ' }, { title: 'a'.repeat(101) },
    { pinned: 'false' }, { archived: 1 }, { title: 'New', id: chat },
  ]) {
    expect(await bridge.desktopChats.update(chat, changes)).toHaveProperty('error')
  }
  expect(apiRequest).not.toHaveBeenCalled()
})

test('branching forwards the edited question and selected model and returns the new chat', async () => {
  const { bridge, apiRequest } = setupBridge()
  const branch = {
    id: crypto.randomUUID(), title: 'Branch · Edited',
    exchanges: [{ id: crypto.randomUUID(), question: 'Edited', reply: '', model }],
  }
  apiRequest.mockResolvedValueOnce({ data: branch })
  expect(await bridge.desktopChats.branch(chat, turn, ' Edited ', model)).toEqual(branch)
  expect(apiRequest).toHaveBeenCalledWith(`desktop/chats/${chat}/turns/${turn}/branch`, {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ question: 'Edited', model }),
  }, undefined)
  apiRequest.mockResolvedValueOnce({ error: 'Chat unavailable.' })
  expect(await bridge.desktopChats.branch(chat, turn, 'Edited', model)).toEqual({ error: 'Chat unavailable.' })
})

test('branching requires valid chat and turn IDs, a question and a model', async () => {
  const { bridge, apiRequest } = setupBridge()
  for (const args of [
    ['bad', turn, 'Hi', model], [chat, 'bad', 'Hi', model], [chat, turn, ' ', model],
    [chat, turn, null, model], [chat, turn, 'Hi', ' '], [chat, turn, 'Hi', undefined],
  ]) {
    expect(await bridge.desktopChats.branch(...args)).toHaveProperty('error')
  }
  expect(apiRequest).not.toHaveBeenCalled()
})

test('save and branch send only attachment name, MIME type and data to local chat history', async () => {
  const { bridge, apiRequest } = setupBridge()
  const file = { name: 'note.txt', mime: 'text/plain', data: 'SGk=' }
  const files = [{ ...file, path: 'private/note.txt', size: 2, preview: 'Hi' }]
  const saved = { title: 'Read', attachments: [{ name: file.name, mime: file.mime, size: 2 }] }
  apiRequest.mockResolvedValue({ data: saved })
  expect(await bridge.desktopChats.save(chat, turn, 'Read', '', model, files)).toEqual(saved)
  expect(await bridge.desktopChats.save(chat, turn, 'Read', 'Partial', model)).toHaveProperty('error')
  apiRequest.mockResolvedValueOnce({ data: { reply: 'Complete' } })
  await bridge.askRedstein('Read', chat, turn, model)
  await bridge.desktopChats.save(chat, turn, 'Read', 'Complete', model)
  await bridge.desktopChats.branch(chat, turn, 'Edited', model, files)
  await bridge.desktopChats.branch(chat, turn, 'Edited', model, [])
  const route = `desktop/chats/${chat}/turns/${turn}`
  expect(apiRequest.mock.calls.map(([path, options]) => [path, options.method, JSON.parse(options.body)])).toEqual([
    [route, 'PUT', { question: 'Read', reply: '', model, attachments: [file] }],
    ['ask', 'POST', { question: 'Read', chat_id: chat, turn_id: turn, model }],
    [route, 'PUT', { question: 'Read', reply: 'Complete', model }],
    [`${route}/branch`, 'POST', { question: 'Edited', model, attachments: [file] }],
    [`${route}/branch`, 'POST', { question: 'Edited', model, attachments: [] }],
  ])
})

test('save and branch reject malformed files, paths, excess count and combined size before calling the API', async () => {
  const { bridge, apiRequest } = setupBridge()
  const file = { name: 'note.txt', mime: 'text/plain', data: 'SGk=' }
  const large = { ...file, data: 'AAAA'.repeat(2 * 1024 * 1024) }
  for (const files of [
    null, file, [null], [{ ...file, name: '../note.txt' }], [{ ...file, name: 'folder\\note.txt' }],
    [{ ...file, name: ' ' }], [{ ...file, mime: '' }], [{ ...file, data: 42 }],
    Array(5).fill(file), [large, { ...large, name: 'second.txt' }],
  ]) {
    expect(await bridge.desktopChats.save(chat, turn, 'Read', '', model, files)).toHaveProperty('error')
    expect(await bridge.desktopChats.branch(chat, turn, 'Read', model, files)).toHaveProperty('error')
  }
  expect(apiRequest).not.toHaveBeenCalled()
})

test('receipt requests pass only the selected model and image and return validated suggestions', async () => {
  const { bridge, apiRequest } = setupBridge()
  const suggestions = { amount: '224.00', merchant: 'Cafe', paymentMethod: 'Cash' }
  apiRequest.mockResolvedValueOnce({ data: { models: [model] } })
    .mockResolvedValueOnce({ data: { suggestions, raw: 'ignored' } })
  expect(await bridge.listReceiptModels()).toEqual({ models: [model] })
  expect(apiRequest).toHaveBeenCalledWith('providers/openai/receipt-models')
  expect(await bridge.scanOpenAIReceipt(model, receipt)).toEqual({ suggestions })
  expect(apiRequest).toHaveBeenLastCalledWith('providers/openai/receipt-scan', {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ model, image: receipt }), signal: expect.anything(),
  }, 90000)
  apiRequest.mockResolvedValueOnce({ data: { models: [null] } })
    .mockResolvedValueOnce({ data: { suggestions: { amount: 100 } } })
    .mockResolvedValueOnce({ error: 'Model unavailable.' })
  expect(await bridge.listReceiptModels(true)).toHaveProperty('error')
  expect(await bridge.scanOpenAIReceipt(model, receipt)).toHaveProperty('error')
  expect(await bridge.scanOpenAIReceipt(model, receipt)).toEqual({ error: 'Model unavailable.' })
})

test('receipt models share requests, cache independently of chat and refresh on demand or key changes', async () => {
  const { bridge, apiRequest } = setupBridge()
  const original = { models: [model] }
  const updated = { models: ['gpt-6.3-astra', model] }
  apiRequest.mockResolvedValueOnce({ data: models })
    .mockResolvedValueOnce({ data: original })
    .mockResolvedValueOnce({ data: updated })
  expect(await bridge.listOpenAIModels()).toEqual(models)
  expect(await Promise.all([bridge.listReceiptModels(), bridge.listReceiptModels()])).toEqual([original, original])
  expect(await bridge.listReceiptModels()).toEqual(original)
  expect(apiRequest).toHaveBeenCalledTimes(2)
  expect(await bridge.listReceiptModels(true)).toEqual(updated)
  expect(await bridge.listReceiptModels()).toEqual(updated)
  expect(await bridge.listOpenAIModels()).toEqual(models)
  expect(apiRequest).toHaveBeenCalledTimes(3)

  apiRequest.mockResolvedValueOnce({ error: 'Invalid key' })
    .mockResolvedValueOnce({ data: { key_suffix: '1234' } })
    .mockResolvedValueOnce({ data: original })
    .mockResolvedValueOnce({ data: { key_suffix: null } })
    .mockResolvedValueOnce({ error: 'Disconnected' })
  await bridge.openAISettings.testAndSave('invalid')
  expect(await bridge.listReceiptModels()).toEqual(updated)
  await bridge.openAISettings.testAndSave('test-1234')
  expect(await bridge.listReceiptModels()).toEqual(original)
  await bridge.openAISettings.disconnect()
  expect(await bridge.listReceiptModels()).toEqual({ error: 'Disconnected' })
})

test('receipt scans reject missing models, malformed images and files exceeding 8 MiB', async () => {
  const { bridge, apiRequest } = setupBridge()
  expect(await bridge.scanOpenAIReceipt(' ', receipt)).toHaveProperty('error')
  for (const image of ['data:image/svg+xml;base64,YWJj', 'data:image/png;base64,!!', 'https://example.org',
    'data:image/jpeg;base64,' + Buffer.alloc(8 * 1024 * 1024 + 1).toString('base64')]) {
    expect(await bridge.scanOpenAIReceipt(model, image)).toHaveProperty('error')
  }
  expect(apiRequest).not.toHaveBeenCalled()
})

test('receipt scan cancellation discards late results and protects a newer scan', async () => {
  const { bridge, apiRequest, event, webContents } = setupBridge()
  let finish
  apiRequest.mockReturnValueOnce(new Promise(resolve => { finish = resolve }))
    .mockImplementation((_route, { signal }) => new Promise(resolve => {
      signal.addEventListener('abort', () => resolve({ error: 'Reply stopped.' }))
    }))
  const first = bridge.scanOpenAIReceipt(model, receipt)
  event.senderFrame = {}
  await bridge.cancelReceiptScan()
  expect(apiRequest.mock.calls[0][1].signal.aborted).toBe(false)
  event.senderFrame = webContents.mainFrame
  await bridge.cancelReceiptScan()
  expect(apiRequest.mock.calls[0][1].signal.aborted).toBe(true)
  const second = bridge.scanOpenAIReceipt(model, receipt)
  finish({ data: { suggestions: { title: 'Stale' } } })
  expect(await first).toEqual({ error: 'Receipt scan canceled.' })
  expect(await bridge.scanOpenAIReceipt(model, receipt)).toHaveProperty('error')
  expect(apiRequest).toHaveBeenCalledTimes(2)
  webContents.emit('destroyed')
  expect(await second).toEqual({ error: 'Receipt scan canceled.' })
})

test('disconnecting OpenAI cancels the scan and invalidates pending receipt models', async () => {
  const { bridge, apiRequest } = setupBridge()
  let finish
  apiRequest.mockReturnValueOnce(new Promise(resolve => { finish = resolve }))
    .mockImplementationOnce((_route, { signal }) => new Promise(resolve => {
      signal.addEventListener('abort', () => resolve({ error: 'Reply stopped.' }))
    }))
    .mockResolvedValueOnce({ data: { key_suffix: null } })
  const listing = bridge.listReceiptModels()
  const scan = bridge.scanOpenAIReceipt(model, receipt)
  const disconnect = bridge.openAISettings.disconnect()
  expect(await bridge.scanOpenAIReceipt(model, receipt)).toHaveProperty('error')
  await disconnect
  finish({ data: { models: [model] } })
  expect(await listing).toHaveProperty('error')
  expect(await scan).toEqual({ error: 'Receipt scan canceled.' })
  expect(apiRequest).toHaveBeenCalledTimes(3)
})

test('model requests share one fetch and saving or removing a key invalidates the cache', async () => {
  const { bridge, apiRequest } = setupBridge()
  const changed = vi.fn()
  const unsubscribe = bridge.onOpenAIModelsChanged(changed)
  apiRequest.mockResolvedValue({ data: models })
  expect(await Promise.all([bridge.listOpenAIModels(), bridge.listOpenAIModels()])).toEqual([models, models])
  await bridge.listOpenAIModels()
  expect(apiRequest).toHaveBeenCalledTimes(1)
  await bridge.listOpenAIModels(true)
  expect(apiRequest).toHaveBeenCalledTimes(2)
  apiRequest.mockResolvedValueOnce({ data: { key_suffix: '1234' } })
  expect(await bridge.openAISettings.testAndSave('test-1234')).toEqual({ suffix: '1234' })
  expect(apiRequest).toHaveBeenLastCalledWith('providers/openai', expect.objectContaining({ method: 'PUT' }))
  await bridge.listOpenAIModels()
  expect(apiRequest).toHaveBeenCalledTimes(4)
  await bridge.openAISettings.disconnect()
  expect(apiRequest).toHaveBeenLastCalledWith('providers/openai', { method: 'DELETE' })
  await bridge.listOpenAIModels()
  expect(apiRequest).toHaveBeenCalledTimes(6)
  expect(changed).toHaveBeenCalledTimes(2)
  unsubscribe()
})

test('a model request started before a settings change cannot refill the cache', async () => {
  const { bridge, apiRequest } = setupBridge()
  let finish
  apiRequest.mockReturnValueOnce(new Promise(resolve => { finish = resolve }))
  const pending = bridge.listOpenAIModels()
  apiRequest.mockResolvedValueOnce({ data: {} })
  await bridge.openAISettings.disconnect()
  finish({ data: models })
  expect(await pending).toHaveProperty('error')
  apiRequest.mockResolvedValueOnce({ error: 'Disconnected' })
  expect(await bridge.listOpenAIModels()).toEqual({ error: 'Disconnected' })
})

test.each([
  ['truncated', () => new Response('{"chats":[')],
  ['interrupted', () => new Response(new ReadableStream({
    start(controller) { controller.error(new Error('Connection closed')) },
  }))],
])('chat history reports an error when the HTTP 200 response is %s', async (_, response) => {
  const { apiRequest } = createApiClient({ ensureReady: async () => {} })
  const { bridge } = setupBridge(apiRequest)
  vi.stubGlobal('fetch', vi.fn().mockResolvedValueOnce(response()))
  expect(await bridge.desktopChats.list()).toEqual({ error: expect.stringMatching(/\S/) })
})

test('a truncated HTTP 200 save acknowledgement fails and the same turn can be retried', async () => {
  const { apiRequest } = createApiClient({ ensureReady: async () => {} })
  const { bridge } = setupBridge(apiRequest)
  vi.stubGlobal('fetch', vi.fn()
    .mockResolvedValueOnce(Response.json({ reply: 'Hello' }))
    .mockResolvedValueOnce(new Response('{"title":'))
    .mockResolvedValueOnce(Response.json({ title: 'Hi' })))
  const save = () => bridge.desktopChats.save(chat, turn, 'Hi', 'Hello', model)
  expect(await bridge.askRedstein('Hi', chat, turn, model)).toEqual({ reply: 'Hello' })
  expect(await save()).toEqual({ error: expect.stringMatching(/\S/) })
  expect(await save()).toEqual({ title: 'Hi' })
  expect(await save()).toHaveProperty('error')
  expect(fetch).toHaveBeenCalledTimes(3)
})

test('a stopped API request cannot authorize a partial or late reply, even on the same turn as Retry', async () => {
  const { bridge, apiRequest } = setupBridge()
  let finish
  apiRequest.mockImplementationOnce(() => new Promise(resolve => { finish = resolve }))
  const pending = bridge.askRedstein('Hi', chat, turn, model)
  const save = reply => bridge.desktopChats.save(chat, turn, 'Hi', reply, model)
  expect(await save('Partial')).toHaveProperty('error')
  await bridge.stopRedstein(turn)
  apiRequest.mockResolvedValueOnce({ data: { reply: 'Retried' } })
  expect(await bridge.askRedstein('Hi', chat, turn, model)).toEqual({ reply: 'Retried' })
  finish({ data: { reply: 'Late' } })
  expect(await pending).toHaveProperty('error')
  expect(await save('Late')).toHaveProperty('error')
  expect(apiRequest).toHaveBeenCalledTimes(2)
  apiRequest.mockResolvedValueOnce({ data: { title: 'Hi' } })
  expect(await save('Retried')).toEqual({ title: 'Hi' })
})

test('the preload bridge forwards saved turns and streamed updates with the correct IDs', async () => {
  const { apiRequest } = createApiClient({ ensureReady: async () => {} })
  const { bridge } = setupBridge(apiRequest)
  const fetch = vi.fn().mockResolvedValueOnce(Response.json({ title: 'Hi' }))
    .mockResolvedValueOnce(new Response('{"status":"thinking"}\n{"delta":"Hello"}\n{"done":true}\n', {
      headers: { 'Content-Type': 'application/x-ndjson' },
    }))
  vi.stubGlobal('fetch', fetch)
  expect(await bridge.desktopChats.save(chat, turn, 'Hi', '', model)).toEqual({ title: 'Hi' })
  expect(fetch.mock.calls[0][0]).toMatch(`/desktop/chats/${chat}/turns/${turn}`)
  const updates = vi.fn()
  const unsubscribe = bridge.onRedsteinUpdate(updates)
  expect(await bridge.askRedstein('Hi', chat, turn, model, 'medium', undefined, 'unknown')).toHaveProperty('error')
  expect(await bridge.askRedstein('Hi', chat, turn, model, 'medium', undefined, 'fast')).toEqual({ reply: 'Hello' })
  expect(JSON.parse(fetch.mock.calls[1][1].body)).toEqual({
    question: 'Hi', chat_id: chat, turn_id: turn, model, reasoning_effort: 'medium', speed: 'fast',
  })
  expect(updates.mock.calls).toEqual([[turn, { status: 'thinking' }], [turn, { delta: 'Hello' }]])
  unsubscribe()
})

test.each([
  [120, 'standard', { outputTokens: 120, reportedSpeed: 'standard' }],
  [0, 'fast', { outputTokens: 0, reportedSpeed: 'fast' }],
  [undefined, 'ultrafast', { reportedSpeed: 'ultrafast' }],
  [23, 'unknown', { outputTokens: 23 }],
  [-1, 'private', {}],
  [Number.MAX_SAFE_INTEGER + 1, null, {}],
  ['42', undefined, {}],
])('direct API exposes only validated final usage %j and tier %j', async (outputTokens, reportedSpeed, expected) => {
  const { apiRequest } = createApiClient({ ensureReady: async () => {} })
  const { bridge } = setupBridge(apiRequest)
  const records = [
    { delta: 'Draft', outputTokens: 99, reportedSpeed: 'fast' },
    { done: true, reply: 'Final', outputTokens, reportedSpeed, usage: { private: true }, id: 'private' },
  ]
  vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response(records.map(row => JSON.stringify(row) + '\n').join(''), {
    headers: { 'Content-Type': 'application/x-ndjson' },
  })))
  const updates = vi.fn()
  const unsubscribe = bridge.onRedsteinUpdate(updates)
  expect(await bridge.askRedstein('Hi', chat, turn, model, undefined, undefined, 'fast'))
    .toStrictEqual({ reply: 'Final', ...expected })
  expect(updates.mock.calls).toEqual([[turn, { delta: 'Draft' }]])
  unsubscribe()
})

test('only the main frame can stop a reply and renderer shutdown cancels remaining work', async () => {
  const { bridge, apiRequest, event, webContents } = setupBridge()
  apiRequest.mockImplementation((_route, { signal }) => new Promise(resolve => {
    signal.addEventListener('abort', () => resolve({ error: 'Reply stopped.' }))
  }))
  const first = bridge.askRedstein('Hi', chat, turn, model)
  const second = bridge.askRedstein('Hello', turn, chat, model)
  event.senderFrame = {}
  await bridge.stopRedstein(turn)
  expect(apiRequest.mock.calls[0][1].signal.aborted).toBe(false)
  event.senderFrame = webContents.mainFrame
  await bridge.stopRedstein(turn)
  expect(await first).toEqual({ error: 'Reply stopped.' })
  expect(apiRequest.mock.calls[1][1].signal.aborted).toBe(false)
  webContents.emit('destroyed')
  expect(await second).toEqual({ error: 'Reply stopped.' })
})

function openAIImageBridge() {
  const png = 'iVBORw0KGgoAAAANSUhEUgAABAAAAAQA'
  const prompt = 'Generate an image of a fox'
  const input = { chatId: chat, prompt, model, previousTurnId: fileId }
  const output = { image: png, reply: 'Generated with OpenAI.' }
  return { ...setupBridge(), input, output }
}

test.each(['disconnect', 'replace'])('OpenAI key %s cancels pending API text and image requests across chats', async operation => {
  const { bridge, apiRequest, input, output } = openAIImageBridge()
  const text = Promise.withResolvers()
  const image = Promise.withResolvers()
  const change = Promise.withResolvers()
  apiRequest.mockReturnValueOnce(text.promise).mockReturnValueOnce(image.promise).mockReturnValueOnce(change.promise)
  const keyChanging = vi.fn()
  const unsubscribe = bridge.onOpenAIKeyChanging(keyChanging)
  const updates = vi.fn()
  bridge.onRedsteinUpdate(updates)
  const ask = () => bridge.askRedstein('Hi', projectId, documentId, model)
  const generate = () => bridge.generateOpenAIImage(turn, input)
  const pendingText = ask()
  const pendingImage = generate()
  const [, textRequest, , update] = apiRequest.mock.calls[0]
  const [, imageRequest] = apiRequest.mock.calls[1]
  const changing = operation === 'disconnect'
    ? bridge.openAISettings.disconnect()
    : bridge.openAISettings.testAndSave('test-1234')
  expect(keyChanging.mock.calls).toEqual([[operation]])
  unsubscribe()
  expect(textRequest.signal.aborted).toBe(true)
  expect(imageRequest.signal.aborted).toBe(true)
  update({ delta: 'Late' })
  expect(updates).not.toHaveBeenCalled()
  text.resolve({ data: { reply: 'Late' } })
  image.resolve({ data: output })
  expect(await pendingText).toHaveProperty('error')
  expect(await pendingImage).toHaveProperty('error')
  expect(await bridge.desktopChats.save(projectId, documentId, 'Hi', 'Late', model)).toHaveProperty('error')
  expect(await bridge.desktopChats.save(chat, turn, input.prompt, output.reply, model,
    undefined, undefined, { connection: 'openai-api', previousTurnId: fileId, replyImage: true })).toHaveProperty('error')
  expect(await ask()).toHaveProperty('error')
  expect(await generate()).toHaveProperty('error')
  expect(apiRequest).toHaveBeenCalledTimes(3)
  change.resolve({ data: { key_suffix: operation === 'disconnect' ? null : '1234' } })
  await changing
  if (operation === 'disconnect') {
    apiRequest.mockResolvedValueOnce({ data: { key_suffix: '1234' } })
    await bridge.openAISettings.testAndSave('test-1234')
  }
  apiRequest.mockResolvedValueOnce({ data: { reply: 'Retried' } }).mockResolvedValueOnce({ data: output })
  expect(await ask()).toEqual({ reply: 'Retried' })
  expect(await generate()).toEqual({ reply: output.reply, replyImage: true })
  expect(keyChanging).toHaveBeenCalledOnce()
})

test('API disconnect preserves an active ChatGPT reply and a completed image awaiting save retry', async () => {
  const { bridge, apiRequest, input, output, chatGPTSignIn } = openAIImageBridge()
  apiRequest.mockResolvedValueOnce({ data: output }).mockResolvedValueOnce({ error: 'Failed save' })
  const answer = await bridge.generateOpenAIImage(turn, input)
  const save = () => bridge.desktopChats.save(chat, turn, input.prompt, answer.reply, model,
    undefined, undefined, { connection: 'openai-api', previousTurnId: fileId, replyImage: true })
  expect(await save()).toEqual({ error: 'Failed save' })

  const plan = Promise.withResolvers()
  chatGPTSignIn.requestText.mockReturnValueOnce(plan.promise)
  const pending = bridge.askChatGPT(documentId, { chatId: projectId, accountKey: chat, model, prompt: 'Hello' })
  await vi.waitFor(() => expect(chatGPTSignIn.requestText).toHaveBeenCalledOnce())
  apiRequest.mockResolvedValueOnce({ data: { key_suffix: null } })
  await bridge.openAISettings.disconnect()
  expect(chatGPTSignIn.requestText.mock.calls[0][1].signal.aborted).toBe(false)
  plan.resolve({ text: 'Hello' })
  expect(await pending).toMatchObject({ reply: 'Hello' })
  apiRequest.mockResolvedValueOnce({ data: { title: 'Fox' } })
  expect(await save()).toEqual({ title: 'Fox' })
})

test('API image results stay in Electron until a matching save and can retry storage without regenerating', async () => {
  const { bridge, apiRequest, input, output, runtime, chatGPTSignIn } = openAIImageBridge()
  apiRequest.mockResolvedValueOnce({ data: output })
  const answer = await bridge.generateOpenAIImage(turn, input)
  expect(answer).toEqual({ reply: output.reply, replyImage: true })
  const [path, request] = apiRequest.mock.calls[0]
  expect(path).toBe(`desktop/chats/${chat}/generate-image`)
  expect(JSON.parse(request.body)).toEqual({ model, prompt: input.prompt, previousTurnId: fileId })
  const save = (changes = {}) => bridge.desktopChats.save(chat, turn, input.prompt, answer.reply, model,
    undefined, undefined, { connection: 'openai-api', previousTurnId: fileId, replyImage: true, ...changes })
  for (const changes of [{ previousTurnId: undefined }, { connection: 'chatgpt' }, { accountKey: projectId },
    { workspace: 'coding' }, { replyImage: 'spoof' }]) {
    expect(await save(changes)).toHaveProperty('error')
  }
  expect(apiRequest).toHaveBeenCalledOnce()
  apiRequest.mockResolvedValueOnce({ error: 'Failed save' }).mockResolvedValueOnce({ data: { title: 'Fox' } })
  expect(await save()).toEqual({ error: 'Failed save' })
  expect(await bridge.generateOpenAIImage(documentId, input)).toHaveProperty('error')
  expect(await save()).toEqual({ title: 'Fox' })
  expect(apiRequest.mock.lastCall[0]).toBe(`desktop/chats/${chat}/turns/${turn}`)
  expect(JSON.parse(apiRequest.mock.lastCall[1].body)).toMatchObject({ replyImage: output.image, previousTurnId: fileId })
  expect(await save()).toHaveProperty('error')
  expect(apiRequest).toHaveBeenCalledTimes(3)
  expect(runtime.chat).not.toHaveBeenCalled()
  expect(chatGPTSignIn.requestText).not.toHaveBeenCalled()
})

test('Stop between image generation and saving discards the result and releases the chat', async () => {
  const { bridge, apiRequest, input, output } = openAIImageBridge()
  apiRequest.mockResolvedValue({ data: output })
  const answer = await bridge.generateOpenAIImage(turn, input)
  expect(answer).toMatchObject({ replyImage: true })
  await bridge.stopRedstein(turn)
  expect(await bridge.desktopChats.save(chat, turn, input.prompt, answer.reply, model,
    undefined, undefined, { connection: 'openai-api', previousTurnId: fileId, replyImage: true })).toHaveProperty('error')
  expect(await bridge.generateOpenAIImage(documentId, input)).toEqual(answer)
  expect(apiRequest).toHaveBeenCalledTimes(2)
})

test('API images reject other frames and unexpected inputs, and Stop discards late output', async () => {
  const { bridge, apiRequest, input, output, handlers } = openAIImageBridge()
  expect(await handlers.get('generate-openai-image')({ senderFrame: {} }, turn, input)).toHaveProperty('error')
  for (const changes of [{ workspace: 'coding' }, { accountKey: projectId }, { chatId: '../' }, { prompt: '' }]) {
    expect(await bridge.generateOpenAIImage(turn, { ...input, ...changes })).toHaveProperty('error')
  }
  expect(apiRequest).not.toHaveBeenCalled()
  const pending = Promise.withResolvers()
  apiRequest.mockReturnValueOnce(pending.promise)
  const result = bridge.generateOpenAIImage(turn, input)
  const stopped = bridge.stopRedstein(turn)
  expect(apiRequest.mock.calls[0][1].signal.aborted).toBe(true)
  pending.resolve({ data: output })
  await stopped
  expect(await result).toHaveProperty('error')
  expect(await bridge.desktopChats.save(chat, turn, input.prompt, output.reply, model,
    undefined, undefined, { connection: 'openai-api', replyImage: true })).toHaveProperty('error')
  expect(apiRequest).toHaveBeenCalledOnce()
})

test('database and folder stores both copies at a native pick and remembers it across launches', async () => {
  const profile = mkdtempSync(join(tmpdir(), 'redstein-images-'))
  onTestFinished(() => rmSync(profile, { recursive: true, force: true }))
  const folder = join(profile, 'My pictures')
  mkdirSync(folder)
  const { bridge, event, webContents, dialog, input, generate, image, apiRequest } = imageBridge(profile)
  const settings = bridge.localImages
  event.senderFrame = {}
  expect(await settings.chooseOutputFolder()).toHaveProperty('error')
  expect(await settings.setStorageMode('both')).toHaveProperty('error')
  expect(dialog.showOpenDialog).not.toHaveBeenCalled()
  event.senderFrame = webContents.mainFrame
  expect(await settings.setStorageMode('elsewhere')).toHaveProperty('error')
  expect(await settings.getOutputFolder()).toEqual({ mode: 'database', folder: '', custom: false })
  expect(await settings.setStorageMode('both')).toEqual({ mode: 'both', folder: '', custom: false })
  dialog.showOpenDialog.mockResolvedValueOnce({ canceled: false, filePaths: [folder] })
  const picked = { mode: 'both', folder: await fsPromises.realpath(folder), custom: true }
  expect(await settings.chooseOutputFolder('../ignored')).toEqual(picked)
  const reopened = setupBridge(undefined, undefined, undefined, profile).bridge.localImages
  expect(await reopened.getOutputFolder()).toEqual(picked)
  dialog.showOpenDialog.mockResolvedValueOnce({ canceled: true })
  expect(await settings.chooseOutputFolder()).toEqual(picked)
  const answer = await bridge.askLlama(turn, input)
  expect(answer).toMatchObject({ replyImage: true })
  apiRequest.mockResolvedValueOnce({ data: { title: 'Sunset' } })
  await bridge.desktopChats.save(chat, turn, input.prompt, answer.reply, fileId, undefined, undefined, {
    connection: input.connection,
  })
  expect(JSON.parse(apiRequest.mock.lastCall[1].body).replyImage).toBe(image)
  expect(generate).toHaveBeenCalledWith(expect.objectContaining({ preview: true }))
  const files = await fsPromises.readdir(folder)
  expect(files).toEqual([expect.stringMatching(/^Redstein_[a-f0-9-]{36}\.png$/)])
  expect(readFileSync(join(folder, files[0])).toString('base64')).toBe(image)
  expect(await reopened.resetOutputFolder()).toEqual({ mode: 'both', folder: '', custom: false })
  expect(await fsPromises.readdir(folder)).toEqual(files)
})

test('a missing custom folder warns without losing the generated chat image', async () => {
  const profile = mkdtempSync(join(tmpdir(), 'redstein-missing-'))
  onTestFinished(() => rmSync(profile, { recursive: true, force: true }))
  const { dialog, bridge, input } = imageBridge(profile)
  dialog.showMessageBox = vi.fn()
  writeFileSync(join(profile, 'image-folder.json'), JSON.stringify({ mode: 'both', folder: join(profile, 'unavailable') }))
  expect(await bridge.askLlama(turn, input)).toMatchObject({ replyImage: true })
  expect(dialog.showMessageBox).toHaveBeenCalledWith(expect.anything(), expect.objectContaining({
    type: 'warning', detail: expect.stringContaining('Canvas'),
  }))
})

test('database only remembers the previous path but never writes to it or asks ComfyUI for permanent output', async () => {
  const profile = mkdtempSync(join(tmpdir(), 'redstein-database-'))
  onTestFinished(() => rmSync(profile, { recursive: true, force: true }))
  const folder = join(profile, 'Output')
  mkdirSync(folder)
  writeFileSync(join(profile, 'image-folder.json'), JSON.stringify(folder))
  const { bridge, generate, input } = imageBridge(profile)
  expect(await bridge.localImages.getOutputFolder()).toEqual({ mode: 'database', folder, custom: true })
  expect(await bridge.askLlama(turn, input)).toMatchObject({ replyImage: true })
  expect(generate).toHaveBeenCalledWith(expect.objectContaining({ preview: true }))
  expect(await fsPromises.readdir(folder)).toEqual([])
})

test.each([512, 1024])('folder only verifies the original %dpx PNG after retries and a mode change', async size => {
  const profile = mkdtempSync(join(tmpdir(), 'redstein-folder-'))
  onTestFinished(() => rmSync(profile, { recursive: true, force: true }))
  const folder = join(profile, 'Output')
  mkdirSync(folder)
  const sealed = Buffer.alloc(64, 17)
  const safeStorage = {
    isAsyncEncryptionAvailable: async () => true,
    encryptStringAsync: vi.fn(async () => sealed),
    decryptStringAsync: async bytes => {
      expect(bytes).toEqual(sealed)
      return { result: safeStorage.encryptStringAsync.mock.calls[0][0] }
    },
  }
  const { bridge, dialog, generate, input, apiRequest } = imageBridge(profile, safeStorage)
  dialog.showOpenDialog.mockResolvedValueOnce({ canceled: true }).mockResolvedValueOnce({ canceled: false, filePaths: [folder] })
  expect(await bridge.localImages.setStorageMode('folder')).toMatchObject({ mode: 'database' })
  expect(await bridge.localImages.setStorageMode('folder')).toMatchObject({ mode: 'folder', custom: true, canReset: false })
  const original = png(false, size, size === 1024)
  if (size === 1024) {
    input.imageCheckpoint = 'sd_xl_base_1.0.safetensors'
    expect(original.length).toBeGreaterThan(2 * 1024 * 1024)
  }
  generate.mockResolvedValueOnce(original)
  const answer = await bridge.askLlama(turn, input)
  expect(answer).toMatchObject({ replyImage: true })
  expect(generate).toHaveBeenCalledWith(expect.objectContaining({ preview: true }))
  const [name] = await fsPromises.readdir(folder)
  const file = join(folder, name)
  expect(readFileSync(file).equals(original)).toBe(true)
  await bridge.localImages.setStorageMode('database')
  const save = () => bridge.desktopChats.save(chat, turn, input.prompt, answer.reply, fileId, undefined, undefined,
    { connection: input.connection, replyImageRef: 'forged' })
  apiRequest.mockResolvedValueOnce({ error: 'busy' }).mockResolvedValueOnce({ data: { replyImage: true } })
  expect(await save()).toEqual({ error: 'busy' })
  expect(await save()).toEqual({ replyImage: true })
  expect(apiRequest.mock.calls[0][1].body).toBe(apiRequest.mock.calls[1][1].body)
  const { replyImageRef, replyImage } = JSON.parse(apiRequest.mock.lastCall[1].body)
  expect(replyImageRef).toBe(sealed.toString('base64'))
  expect(replyImage).toBeUndefined()
  const read = setupBridge(vi.fn().mockResolvedValue({ data: { imageRef: replyImageRef } }),
    undefined, undefined, profile, safeStorage).bridge.localImages.read
  expect(await read(chat, turn)).toEqual({ image: original.toString('base64') })
  expect(await read(projectId, turn)).toHaveProperty('error')
  expect(await read(chat, fileId)).toHaveProperty('error')
  writeFileSync(file, png(true))
  expect(await read(chat, turn)).toHaveProperty('error')
  await fsPromises.unlink(file)
  expect(await read(chat, turn)).toEqual({ error: expect.stringMatching(/original PNG/) })
})

test('folder only stops before generation when the destination disappears', async () => {
  const profile = mkdtempSync(join(tmpdir(), 'redstein-gone-'))
  onTestFinished(() => rmSync(profile, { recursive: true, force: true }))
  const { bridge, input, generate } = imageBridge(profile, { isAsyncEncryptionAvailable: async () => true })
  writeFileSync(join(profile, 'image-folder.json'), JSON.stringify({ mode: 'folder', folder: join(profile, 'missing') }))
  expect(await bridge.askLlama(turn, input)).toEqual({ error: expect.stringMatching(/Settings/) })
  expect(generate).not.toHaveBeenCalled()
})

test('folder only never falls back to saving PNG bytes when secure storage fails', async () => {
  const profile = mkdtempSync(join(tmpdir(), 'redstein-secure-'))
  onTestFinished(() => rmSync(profile, { recursive: true, force: true }))
  const safeStorage = {
    isAsyncEncryptionAvailable: vi.fn().mockResolvedValueOnce(false).mockResolvedValue(true),
    encryptStringAsync: vi.fn().mockRejectedValue(new Error('private details')),
  }
  const { bridge, input, dialog, apiRequest } = imageBridge(profile, safeStorage)
  expect(await bridge.localImages.setStorageMode('folder')).toMatchObject({ mode: 'database', error: expect.any(String) })
  dialog.showOpenDialog.mockResolvedValueOnce({ canceled: false, filePaths: [profile] })
  expect(await bridge.localImages.setStorageMode('folder')).toMatchObject({ mode: 'folder' })
  expect(await bridge.askLlama(turn, input)).toEqual({ error: expect.stringMatching(/Could not save the PNG/) })
  expect(await fsPromises.readdir(profile)).toEqual(['image-folder.json'])
  expect(await bridge.desktopChats.save(chat, turn, input.prompt, 'Created an image locally with ' + input.imageCheckpoint + '.',
    fileId, undefined, undefined, { connection: input.connection })).toHaveProperty('error')
  expect(apiRequest).not.toHaveBeenCalled()
})
