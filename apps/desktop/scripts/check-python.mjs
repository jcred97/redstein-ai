import { strict as assert } from 'node:assert'
import { once } from 'node:events'
import { cp, mkdtempDisposable, stat } from 'node:fs/promises'
import { createRequire } from 'node:module'
import { createServer } from 'node:net'
import { join, resolve } from 'node:path'
import { checkPythonBundle } from './python-release.mjs'

if (!process.argv[2]) throw new Error('Usage: npm run check:python -- <package-directory>')
const source = resolve(process.argv[2])
await using temporary = await mkdtempDisposable(resolve('build/Redstein Python check-'))
const resourcesPath = join(temporary.path, 'resources')
for (const file of ['resources/python', 'resources/app/electron/local-api.cjs',
  'resources/app/electron/python-runtime.cjs', 'services/api/app', 'shared']) {
  await cp(join(source, file), join(temporary.path, file), { recursive: true })
}
await checkPythonBundle(resourcesPath, { packaged: true })
const require = createRequire(import.meta.url)
const { createLocalApi } = require(join(resourcesPath, 'app/electron/local-api.cjs'))
process.env.PATH = ''
process.env.PYTHONHOME = join(temporary.path, 'missing-python')
process.env.PYTHONPATH = process.env.PYTHONHOME
delete process.env.PROVIDER_ENCRYPTION_KEY

async function availablePort(port = 0) {
  const probe = createServer()
  probe.listen(port, '127.0.0.1')
  await once(probe, 'listening')
  const assigned = probe.address().port
  probe.close()
  await once(probe, 'close')
  return assigned
}

const port = await availablePort()
const options = { isPackaged: true, resourcesPath, port }
const url = `http://127.0.0.1:${port}/api/desktop/canvas/documents`
const content = 'Local Python bundle check'
let id
const server = createLocalApi(options)
const watcher = createLocalApi(options)
try {
  await server.ensureReady()
  await watcher.ensureReady()
  const response = await fetch(url, {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, redirect: 'error',
    body: JSON.stringify({ title: 'Bundle check', content }), signal: AbortSignal.timeout(5000),
  })
  assert.ok(response.ok)
  id = (await response.json()).id
  assert.ok(id)
  assert.ok((await stat(join(temporary.path, 'data/sqlite/redstein.db'))).isFile())
} finally {
  await server.stop()
  await watcher.stop()
}
await availablePort(port)

const restarted = createLocalApi(options)
try {
  await restarted.ensureReady()
  const response = await fetch(url + '/' + id, { redirect: 'error', signal: AbortSignal.timeout(5000) })
  assert.ok(response.ok)
  assert.equal((await response.json()).content, content)
} finally {
  await restarted.stop()
}
await availablePort(port)
console.log('Verified bundled Python, API startup, watcher, SQLite persistence, restart and shutdown.')
