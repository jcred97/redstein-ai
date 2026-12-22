import { EventEmitter } from 'node:events'
import { linkSync, mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import fs from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { expect, onTestFinished, test, vi } from 'vitest'
import { registerRepositoryHandlers } from '../electron/ipc/repository-handlers.cjs'

const windowsTest = test.runIf(process.platform === 'win32')
const projectId = '00000000-0000-4000-8000-000000000001'
const chatId = '00000000-0000-4000-8000-000000000002'
const requestId = '00000000-0000-4000-8000-000000000003'
const prompt = 'Where is calculateTotal defined?'
const rootArgs = { source: 1, path: '' }
const fileArgs = { source: 1, path: 'src/main.ts' }
const code = 'export const rate = 2\r\nexport function calculateTotal() {\r\n  return rate\r\n}'
const trusted = () => true

async function setup(mode = 'once', extraFiles = []) {
  const root = mkdtempSync(join(tmpdir(), 'redstein-tools-'))
  onTestFinished(() => rmSync(root, { recursive: true, force: true }))
  const source = join(root, 'app')
  const other = join(root, 'unapproved')
  mkdirSync(join(source, 'src'), { recursive: true })
  mkdirSync(other)
  writeFileSync(join(source, fileArgs.path), code)
  for (const path of extraFiles) writeFileSync(join(source, path), 'export const item = "' + path + '"')
  writeFileSync(join(source, 'secrets.ts'), 'calculateTotal private')
  writeFileSync(join(source, 'config.ts'), 'const password = "calculateTotal"')
  writeFileSync(join(other, 'outside.ts'), 'calculateTotal outside')
  symlinkSync(other, join(source, 'linked'), 'junction')
  linkSync(join(other, 'outside.ts'), join(source, 'alias.ts'))

  const handlers = new Map()
  const ipcMain = { handle: (name, handler) => handlers.set(name, handler) }
  const webContents = Object.assign(new EventEmitter(), { mainFrame: {}, send: vi.fn() })
  const window = { webContents, isDestroyed: () => false }
  const project = { id: projectId, name: 'Sample', paths: [source, other] }
  let trust = null
  async function desktopRequest(route, options) {
    if (route === 'projects/' + projectId + '/repository?workspace=coding') return project
    expect(route).toBe('projects/' + projectId + '/repository/trust?workspace=coding')
    if (options?.method === 'PUT') trust = JSON.parse(options.body)
    if (options?.method === 'DELETE') trust = null
    return { trust }
  }
  const repository = registerRepositoryHandlers({
    ipcMain, window, desktopRequest, isChatId: id => [projectId, chatId, requestId].includes(id),
  })
  const invoke = (action, ...args) => handlers.get('coding-repository-' + action)(
    { senderFrame: webContents.mainFrame }, projectId, ...args)
  const destination = { connection: 'ollama' }
  const { identity } = await invoke('access', destination)
  const result = await invoke('agent-explore', requestId, [source], prompt, [], {
    mode, chatId, destination, identity, cloudConsent: false,
  })
  expect(result.files).toHaveLength(Math.min(10, extraFiles.length + 1))
  const input = { chatId, projectId, workspace: 'coding', ...destination, prompt, contextFiles: result.files }
  async function claim() {
    const result = await repository.context(input, trusted)
    expect(result).toHaveProperty('context')
    expect(result.executeTool).toBeTypeOf('function')
    return result.executeTool
  }
  return { source, input, claim, invoke, repository }
}

windowsTest('an approved turn lists, searches and reads numbered lines without returning the local root', async () => {
  const { source, claim } = await setup()
  const execute = await claim()
  const listing = await execute('list_directory', rootArgs)
  expect(listing.entries).toContainEqual({ name: 'src', kind: 'directory' })
  expect(JSON.stringify(listing)).not.toMatch(/secrets\.ts|linked/)
  const search = await execute('search_code', { ...rootArgs, query: 'calculateTotal' })
  expect(search.matches).toMatchObject([{ path: fileArgs.path, line: 2, text: 'export function calculateTotal() {' }])
  const read = await execute('read_file', { ...fileArgs, startLine: 3, endLine: 3 })
  expect(read).toMatchObject({ path: fileArgs.path, startLine: 3, endLine: 3, text: '  return rate' })
  expect(JSON.stringify([listing, search, read])).not.toContain(JSON.stringify(source).slice(1, -1))
})

windowsTest('search and read can follow a match beyond the initial ten discovered files', async () => {
  const files = Array.from({ length: 12 }, (_, index) => 'src/item' + index + '.ts')
  const { input, claim } = await setup('once', files)
  const path = files.find(path => !input.contextFiles.some(file => file.path === path))
  const execute = await claim()
  const { matches } = await execute('search_code', { source: 1, path: 'src', query: path })
  expect(matches).toMatchObject([{ path, line: 1 }])
  const result = await execute('read_file', { source: 1, path: matches[0].path })
  expect(result.text).toBe('export const item = "' + path + '"')
})

windowsTest('wide folders report partial listings and the file browser still returns all names', async () => {
  const { claim, invoke, source } = await setup()
  mkdirSync(join(source, 'wide'))
  for (let i = 0; i < 155; i++) writeFileSync(join(source, 'wide', i + '.ts'), '')
  const execute = await claim()
  const result = await execute('list_directory', { source: 1, path: 'wide' })
  expect(result.limited).toBe(true)
  expect(result.entries).toHaveLength(150)
  expect((await invoke('list', source, 'wide')).entries).toHaveLength(155)
})

windowsTest('tools reject unapproved sources, links, sensitive files, edits and commands', async () => {
  const { source, claim } = await setup()
  const execute = await claim()
  for (const path of ['../unapproved/outside.ts', 'linked/outside.ts', 'alias.ts', 'secrets.ts', 'config.ts']) {
    expect(await execute('read_file', { source: 1, path })).toHaveProperty('error')
  }
  expect(await execute('list_directory', { ...rootArgs, source: 2 })).toHaveProperty('error')
  expect(await execute('search_code', { source: 1, path: 'linked', query: 'outside' })).toHaveProperty('error')
  expect(await execute('write_file', { ...fileArgs, text: 'changed' })).toHaveProperty('error')
  expect(await execute('run_command', { command: 'echo test' })).toHaveProperty('error')
  expect(readFileSync(join(source, fileArgs.path), 'utf8')).toBe(code)
})

windowsTest('tools require a successful claim in the same chat and expire when the request ends', async () => {
  const { repository, input, claim, source } = await setup()
  async function denied(request) {
    const result = await repository.context(request, trusted)
    expect(result).toHaveProperty('error')
    expect(result.executeTool).toBeUndefined()
  }
  const manual = await repository.context({ ...input, contextFiles: [
    { source, path: fileArgs.path, reviewedText: code },
  ] }, trusted)
  expect(manual).toHaveProperty('context')
  expect(manual.executeTool).toBeUndefined()
  await denied({ ...input, chatId: requestId })
  await denied({ ...input, connection: 'openai-api' })
  await denied({ ...input, contextFiles: [] })
  const execute = await claim()
  await denied(input)
  expect(await execute('list_directory', rootArgs)).toHaveProperty('entries')
  repository.discard(input)
  expect(await execute('read_file', fileArgs)).toHaveProperty('error')
})

windowsTest('revocation while a read is in flight discards its text and blocks later calls', async () => {
  const { claim, invoke } = await setup('trust')
  const execute = await claim()
  const original = fs.open
  const open = vi.spyOn(fs, 'open').mockImplementationOnce(async (...args) => {
    await invoke('revoke-trust')
    return original(...args)
  })
  onTestFinished(() => open.mockRestore())
  const result = await execute('read_file', fileArgs)
  expect(open).toHaveBeenCalledTimes(1)
  expect(result).toHaveProperty('error')
  expect(result).not.toHaveProperty('text')
  expect(await execute('list_directory', rootArgs)).toHaveProperty('error')
})
