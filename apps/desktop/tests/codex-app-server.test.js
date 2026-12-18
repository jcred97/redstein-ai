import { EventEmitter } from 'node:events'
import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { PassThrough } from 'node:stream'
import { expect, onTestFinished, test, vi } from 'vitest'
import { createCodexServerCheck } from '../electron/codex/app-server.cjs'

function fixture({ installed = true, timeoutMs = 3000 } = {}) {
  const resourcesPath = mkdtempSync(join(tmpdir(), 'redstein-check-'))
  const bin = join(resourcesPath, 'codex', 'bin')
  const executable = join(bin, 'codex.exe')
  if (installed) {
    mkdirSync(bin, { recursive: true })
    writeFileSync(executable, '')
  }
  const child = new EventEmitter()
  child.stdin = new PassThrough()
  child.stdout = new PassThrough()
  child.kill = vi.fn(() => child.emit('close', null))
  const messages = []
  const started = new Promise(resolve => {
    child.stdin.on('data', data => {
      expect(data.toString()).toMatch(/\n$/)
      messages.push(JSON.parse(data.toString()))
      resolve()
    })
  })
  const launch = vi.fn(() => child)
  const engine = createCodexServerCheck({ resourcesPath, isPackaged: true, version: '0.1.0' }, { launch, timeoutMs })
  onTestFinished(async () => {
    await engine.stop()
    rmSync(resourcesPath, { recursive: true, force: true })
  })
  return { engine, child, messages, started, launch, executable }
}

const reply = JSON.stringify({ id: 1, result: { userAgent: 'codex-test', codexHome: 'private' } }) + '\n'

test('initializes over isolated stdio, ignores notifications and waits for exit before reporting success', async () => {
  const { engine, child, started, messages, launch, executable } = fixture()
  expect(launch).not.toHaveBeenCalled()
  const pending = engine.test()
  await started
  expect(await engine.test()).toEqual({ status: 'busy' })
  expect(launch).toHaveBeenCalledExactlyOnceWith(executable, ['app-server', '--stdio'], expect.objectContaining({
    windowsHide: true, stdio: ['pipe', 'pipe', 'ignore'],
  }))
  const { env, cwd } = launch.mock.calls[0][2]
  expect(env.CODEX_HOME).toBe(cwd)
  expect(env.USERPROFILE).toBe(cwd)
  expect(env.OPENAI_API_KEY).toBeUndefined()
  expect(existsSync(cwd)).toBe(true)
  expect(messages).toEqual([{ id: 1, method: 'initialize',
    params: { clientInfo: { name: 'redstein', title: 'Redstein', version: '0.1.0' } } }])
  child.stdout.write('{"method":"remoteControl/status/changed"}\r\n' + reply.slice(0, 8))
  expect(messages).toHaveLength(1)
  child.stdout.write(reply.slice(8))
  expect(messages.slice(1)).toEqual([{ method: 'initialized', params: {} }])
  expect(child.stdin.writableEnded).toBe(true)
  child.emit('close', 0)
  expect(await pending).toEqual({ status: 'success' })
  expect(existsSync(cwd)).toBe(false)
  expect(child.kill).not.toHaveBeenCalled()
})

test.each([
  ['not JSON\n', 'invalid'],
  ['{"id":2,"result":{"userAgent":"wrong"}}\n', 'invalid'],
  ['{"id":1,"result":{}}\n', 'invalid'],
  ['{"id":1,"error":{"message":"private"}}\n', 'failed'],
  ['X'.repeat(65537), 'invalid'],
])('rejects an invalid response without forwarding details (case %#)', async (data, status) => {
  const { engine, child, started, messages } = fixture()
  const pending = engine.test()
  await started
  child.stdout.write(data)
  expect(await pending).toEqual({ status })
  expect(messages).toHaveLength(1)
  expect(child.kill).toHaveBeenCalledOnce()
})

test('a missing packaged CLI starts nothing', async () => {
  const { engine, launch } = fixture({ installed: false })
  expect(await engine.test()).toEqual({ status: 'missing' })
  expect(launch).not.toHaveBeenCalled()
})

test('a launch error is private, cleans up and allows another check', async () => {
  const { engine, launch, child, started } = fixture()
  launch.mockImplementationOnce(() => { throw new Error('private') })
  expect(await engine.test()).toEqual({ status: 'failed' })
  expect(existsSync(launch.mock.calls[0][2].cwd)).toBe(false)
  const retry = engine.test()
  await started
  child.emit('close', 0)
  expect(await retry).toEqual({ status: 'failed' })
})

test('a stalled handshake times out and terminates the child', async () => {
  const { engine, child } = fixture({ timeoutMs: 30 })
  expect(await engine.test()).toEqual({ status: 'timeout' })
  expect(child.kill).toHaveBeenCalledOnce()
})

test('quitting terminates the running check and prevents new launches', async () => {
  const { engine, child, started, launch } = fixture()
  const pending = engine.test()
  await started
  await engine.stop()
  expect(await pending).toEqual({ status: 'failed' })
  expect(await engine.test()).toEqual({ status: 'failed' })
  expect(child.kill).toHaveBeenCalledOnce()
  expect(launch).toHaveBeenCalledOnce()
})
