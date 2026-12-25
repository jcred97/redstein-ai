import { EventEmitter } from 'node:events'
import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { expect, onTestFinished, test, vi } from 'vitest'
import { createComfyRuntime } from '../electron/local-models/comfy-runtime.cjs'

const root = resolve('private directory', 'ComfyUI_windows_portable')

function fixture({ installed = true, available = true, ready = true, directory = root } = {}) {
  const child = Object.assign(new EventEmitter(), { pid: 12345, exitCode: null, signalCode: null })
  child.kill = vi.fn(() => {
    child.signalCode = 'SIGTERM'
    queueMicrotask(() => {
      child.emit('exit', null, 'SIGTERM')
      child.emit('close', null, 'SIGTERM')
    })
    return true
  })
  const spawn = vi.fn(() => child)
  const existsSync = vi.fn(() => installed)
  const portAvailable = vi.fn(async () => available)
  const waitForReady = vi.fn(async () => ready)
  const runtime = createComfyRuntime({ root: directory, spawn, existsSync, portAvailable, waitForReady })
  return { runtime, child, spawn, portAvailable, waitForReady }
}

test('a missing portable installation leaves desktop startup and shutdown available', async () => {
  const { runtime, child, spawn, waitForReady } = fixture({ installed: false })
  expect(await runtime.start()).toBe(false)
  await runtime.stop()
  expect(spawn).not.toHaveBeenCalled()
  expect(waitForReady).not.toHaveBeenCalled()
  expect(child.kill).not.toHaveBeenCalled()
})

test('an occupied port is never taken over or stopped', async () => {
  const { runtime, child, spawn, portAvailable } = fixture({ available: false })
  await runtime.start()
  await runtime.stop()
  expect(portAvailable).toHaveBeenCalledOnce()
  expect(spawn).not.toHaveBeenCalled()
  expect(child.kill).not.toHaveBeenCalled()
})

test('concurrent starts launch one hidden offline process and repeated stops kill only that child once', async () => {
  const { runtime, child, spawn, waitForReady } = fixture()
  expect(await Promise.all([runtime.start(), runtime.start()])).toEqual([true, true])
  expect(await runtime.start()).toBe(true)
  expect(spawn).toHaveBeenCalledOnce()
  expect(waitForReady).toHaveBeenCalledOnce()
  const [python, args, options] = spawn.mock.calls[0]
  expect(python).toBe(join(root, 'python_embeded', 'python.exe'))
  expect(options).toMatchObject({ cwd: root, windowsHide: true })
  expect(options.shell).toBeFalsy()
  expect(args).toEqual(expect.arrayContaining(['--offline', '--disable-auto-launch', '--disable-all-custom-nodes']))
  expect(args.slice(args.indexOf('--listen'), args.indexOf('--listen') + 2)).toEqual(['--listen', '127.0.0.1'])
  expect(args.slice(args.indexOf('--port'), args.indexOf('--port') + 2)).toEqual(['--port', '8188'])
  expect(child.kill).not.toHaveBeenCalled()
  await Promise.all([runtime.stop(), runtime.stop()])
  await runtime.stop()
  expect(child.kill).toHaveBeenCalledOnce()
})

test('shutdown while checking the port prevents a late launch', async () => {
  const { runtime, spawn, portAvailable } = fixture()
  const check = Promise.withResolvers()
  portAvailable.mockReturnValueOnce(check.promise)
  const starting = runtime.start()
  await vi.waitFor(() => expect(portAvailable).toHaveBeenCalledOnce())
  const stopping = runtime.stop()
  check.resolve(true)
  await Promise.all([starting, stopping])
  expect(spawn).not.toHaveBeenCalled()
})

test('a failed readiness check releases the owned server', async () => {
  const { runtime, child } = fixture({ ready: false })
  expect(await runtime.start()).toBe(false)
  expect(child.kill).toHaveBeenCalledOnce()
  await runtime.stop()
  expect(child.kill).toHaveBeenCalledOnce()
})

test('only an owned server can discard a matching temporary image', async () => {
  const directory = mkdtempSync(join(tmpdir(), 'redstein-preview-'))
  onTestFinished(() => rmSync(directory, { recursive: true, force: true }))
  const temp = join(directory, 'ComfyUI', 'temp')
  mkdirSync(temp, { recursive: true })
  const name = 'ComfyUI_temp_abcde_00001_.png'
  const file = join(temp, name)
  const data = Buffer.from('preview')
  writeFileSync(file, data)
  const { runtime } = fixture({ directory })
  await runtime.discardPreview(name, data)
  expect(existsSync(file)).toBe(true)
  await runtime.start()
  await runtime.discardPreview(name, Buffer.from('changed'))
  await runtime.discardPreview('../temp/' + name, data)
  expect(existsSync(file)).toBe(true)
  await runtime.discardPreview(name, data)
  expect(existsSync(file)).toBe(false)
  await runtime.stop()
})
