import { join } from 'node:path'
import { expect, test, vi } from 'vitest'
import { createLocalApi } from '../electron/local-api.cjs'
import { pythonExecutable } from '../electron/python-runtime.cjs'

const root = join('development', 'Redstein')
const resourcesPath = join('Windows preview', 'resources')

test.each([
  ['win32', 'Scripts/python.exe'],
  ['darwin', 'bin/python'],
  ['linux', 'bin/python'],
])('development on %s keeps the project virtual environment', (platform, relative) => {
  expect(pythonExecutable({ root, resourcesPath, platform, isPackaged: false }))
    .toBe(join(root, '.venv', relative))
})

test('Windows x64 packages resolve Python only inside the Electron resources folder', () => {
  expect(pythonExecutable({ root, resourcesPath, platform: 'win32', arch: 'x64', isPackaged: true }))
    .toBe(join(resourcesPath, 'python', 'python.exe'))
})

test.each([['win32', 'arm64'], ['darwin', 'arm64'], ['linux', 'x64']])(
  'an unsupported %s-%s package cannot use a development interpreter', (platform, arch) => {
    expect(() => pythonExecutable({ root, resourcesPath, platform, arch, isPackaged: true }))
      .toThrow(`No bundled Python runtime for ${platform}-${arch}`)
  }
)

test.runIf(process.platform === 'win32' && process.arch === 'x64')(
  'a missing Python bundle prevents starting the server and watcher', async () => {
    const fetch = vi.fn()
      .mockRejectedValueOnce({ cause: { code: 'ECONNREFUSED' } })
      .mockResolvedValueOnce({ ok: true, json: async () => ({ ok: true, service: 'redstein-api' }) })
    vi.stubGlobal('fetch', fetch)
    const api = createLocalApi({ root, resourcesPath, isPackaged: true })
    await expect(api.ensureReady()).rejects.toThrow('Bundled Python is missing')
    await expect(api.ensureReady()).rejects.toThrow('Bundled Python is missing')
    await api.stop()
    expect(fetch).toHaveBeenCalledTimes(2)
  }
)
