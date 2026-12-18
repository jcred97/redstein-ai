import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { expect, onTestFinished, test, vi } from 'vitest'
import { detectCodexCli } from '../electron/codex/detection.cjs'

function fixture() {
  const root = mkdtempSync(join(tmpdir(), 'redstein codex '))
  onTestFinished(() => rmSync(root, { recursive: true, force: true }))
  const resourcesPath = join(root, 'resources')
  const searchPath = join(root, 'development')
  const bundled = join(resourcesPath, 'codex', 'bin', 'codex.exe')
  const local = join(searchPath, 'codex.exe')
  const run = vi.fn().mockResolvedValue({ stdout: 'codex-cli 0.123.0\r\n' })
  const detect = isPackaged => detectCodexCli({ resourcesPath, searchPath, isPackaged }, run)
  return { bundled, local, searchPath, run, detect }
}

function createFile(file) {
  mkdirSync(dirname(file), { recursive: true })
  writeFileSync(file, '')
}

test.each([true, false])('uses only the bundled version command when present (packaged: %s)', async packaged => {
  const { bundled, local, run, detect } = fixture()
  createFile(bundled)
  createFile(local)
  expect(await detect(packaged)).toEqual({ status: 'available', version: '0.123.0' })
  expect(run).toHaveBeenCalledExactlyOnceWith(bundled, ['--version'], {
    windowsHide: true, timeout: 5000, maxBuffer: 4096,
  })
})

test('only development can use an executable on PATH when the bundle is absent', async () => {
  const { local, run, detect } = fixture()
  expect(await detect(false)).toEqual({ status: 'missing' })
  createFile(local)
  expect(await detect(true)).toEqual({ status: 'missing' })
  expect(run).not.toHaveBeenCalled()
  run.mockResolvedValue({ stdout: 'codex-cli 0.179.0-alpha.5.1' })
  expect(await detect(false)).toEqual({ status: 'available', version: '0.179.0-alpha.5.1' })
  expect(run.mock.calls[0][0]).toBe(local)
})

test('uses the native npm package executable without running a command shim', async () => {
  const { searchPath, run, detect } = fixture()
  createFile(join(searchPath, 'codex.cmd'))
  const target = process.arch === 'arm64' ? 'aarch64' : 'x86_64'
  const binary = join(searchPath, 'node_modules', '@openai', 'codex', 'node_modules', '@openai',
    `codex-win32-${process.arch}`, 'vendor', `${target}-pc-windows-msvc`, 'codex', 'codex.exe')
  createFile(binary)
  expect(await detect(false)).toEqual({ status: 'available', version: '0.123.0' })
  expect(run.mock.calls[0][0]).toBe(binary)
})

test.each(['', 'codex-cli invalid', 'codex-cli 1.2.3\nprivate details'])(
  'rejects unreadable output without returning raw text (%s)', async stdout => {
    const { bundled, run, detect } = fixture()
    createFile(bundled)
    run.mockResolvedValue({ stdout })
    expect(await detect(true)).toEqual({ status: 'unreadable' })
  },
)

test.each([
  [{ killed: true }, 'timeout'],
  [{ code: 'ERR_CHILD_PROCESS_STDIO_MAXBUFFER', killed: true }, 'unreadable'],
  [{ code: 'EACCES' }, 'unavailable'],
])('reports %j without exposing diagnostic details or retrying another CLI', async (error, status) => {
  const { bundled, local, run, detect } = fixture()
  createFile(bundled)
  createFile(local)
  run.mockRejectedValue({ ...error, stderr: 'private details' })
  expect(await detect(false)).toEqual({ status })
  expect(run).toHaveBeenCalledTimes(1)
})
