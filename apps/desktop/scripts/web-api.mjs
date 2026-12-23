import { spawn } from 'node:child_process'
import { once } from 'node:events'
import { join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { readLibrary, displayModel } from '../electron/local-models/library.cjs'
import { createModelRuntime } from '../electron/local-models/runtime.cjs'
import { startServer } from '../electron/local-models/server.cjs'

const root = fileURLToPath(new URL('../../../', import.meta.url))
const backend = process.argv[2] ?? 'cpu'
if (!process.env.APPDATA || !['cpu', 'cuda'].includes(backend)) {
  throw new Error('Use npm run web:api -- cpu or cuda on Windows.')
}
const directory = join(process.env.APPDATA, 'Redstein')
const entries = await Promise.all((await readLibrary(directory)).map(displayModel))
const standard = entries.find(model => model.redsteinStandard)
if (!standard) throw new Error('Register Redstein Standard in the desktop library first.')

let connection
let server
const runtime = createModelRuntime({
  directory, resources: resolve(root, 'apps/desktop/build/resources'),
  async startServer(options) {
    server = await startServer(options, { onReady: endpoint => { connection = endpoint } })
    return server
  },
})

let api
let stopping = false
function stop() {
  stopping = true
  api?.kill()
  void runtime.unload()
}
process.once('SIGINT', stop)
process.once('SIGTERM', stop)

try {
  console.log('Loading Redstein Standard for browser chat on', backend)
  const status = await runtime.load(standard.id, backend)
  if (!stopping) {
    if (status.phase !== 'ready') throw new Error(status.error || 'Failed to load Redstein Standard.')
    api = spawn(join(root, '.venv/Scripts/python.exe'), [
      '-m', 'uvicorn', 'app.main:app', '--app-dir', 'services/api', '--host', '127.0.0.1', '--port', '8000',
    ], {
      cwd: root, windowsHide: true, stdio: 'inherit',
      env: {
        ...process.env, REDSTEIN_LLAMA_PORT: String(connection.port),
        REDSTEIN_LLAMA_API_KEY: connection.key, REDSTEIN_LLAMA_MODEL: 'local',
      },
    })
    server.closed.then(() => {
      if (!stopping) {
        console.error('The local chat engine stopped.')
        process.exitCode = 1
        api.kill()
      }
    })
    const [code] = await once(api, 'close')
    if (!stopping && code !== 0) process.exitCode = 1
  }
} finally {
  stopping = true
  await runtime.unload()
}
