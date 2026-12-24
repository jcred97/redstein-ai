const { execFile, spawn } = require('node:child_process')
const { existsSync } = require('node:fs')
const path = require('node:path')
const { setTimeout: delay } = require('node:timers/promises')
const { promisify } = require('node:util')
const { pythonExecutable } = require('./python-runtime.cjs')

function createLocalApi({
  root = path.resolve(__dirname, '../../..'), port = 8000, isPackaged = false, resourcesPath,
} = {}) {
  const healthUrl = `http://127.0.0.1:${port}/api/health`
  let owned
  let starting
  let stopping

  async function isHealthy() {
    let health
    try {
      const response = await fetch(healthUrl, { redirect: 'error', signal: AbortSignal.timeout(1500) })
      if (response.ok) health = await response.json()
    } catch (error) {
      if (error.cause?.code === 'ECONNREFUSED') return false
    }
    if (health?.ok === true && health.service === 'redstein-api') return true
    throw new Error(`Port ${port} is in use, but the Redstein API health check failed.`)
  }

  function launch(module) {
    const python = pythonExecutable({ root, isPackaged, resourcesPath })
    if (!existsSync(python)) {
      if (isPackaged) throw new Error('Bundled Python is missing. Restore the complete Redstein folder.')
      throw new Error('Set up the Python virtual environment and backend requirements, then reopen Redstein.')
    }

    const args = ['-m', module, String(port)]
    if (isPackaged) args.unshift('-B')
    const child = spawn(python, args, {
      cwd: path.join(root, 'services', 'api'), windowsHide: true,
      stdio: ['pipe', module === 'app.desktop_api_watch' ? 'pipe' : 'ignore', 'inherit']
    })
    const server = { module, child, closed: new Promise(resolve => child.once('close', resolve)) }
    child.once('error', error => console.error('Could not start the Redstein API:', error.message))
    child.stdin.on('error', error => {
      if (error.code !== 'EPIPE') console.error('Redstein API control pipe:', error.message)
    })
    owned = server
    server.closed.then(() => { if (owned === server) owned = undefined })
    return server
  }

  async function stopServer(server) {
    if (!server || owned !== server) return
    server.child.stdin.end()
    const closed = await Promise.race([server.closed.then(() => true), delay(8000, false, { ref: false })])
    if (closed || owned !== server) return
    if (process.platform === 'win32') {
      await promisify(execFile)('taskkill.exe', ['/PID', String(server.child.pid), '/T', '/F'], { windowsHide: true })
        .catch(error => { if (owned === server) throw error })
    } else {
      server.child.kill('SIGKILL')
    }
    await server.closed
  }

  async function start() {
    if (await isHealthy()) {
      if (!owned) {
        const watcher = launch('app.desktop_api_watch')
        const ready = new Promise(resolve => watcher.child.stdout.once('data', data => {
          resolve(data.toString().trim() === 'ready')
        }))
        if (!await Promise.race([ready, watcher.closed.then(() => false), delay(8000, false, { ref: false })])) {
          await stopServer(watcher)
          throw new Error('Could not verify the local Redstein API process. Check the backend requirements and port.')
        }
      }
      return
    }
    if (stopping) throw new Error('Redstein is closing.')
    if (owned?.module === 'app.desktop_api_watch') await stopServer(owned)
    if (stopping) throw new Error('Redstein is closing.')
    const server = owned ?? launch('app.desktop_server')
    const deadline = Date.now() + 20000
    try {
      do {
        await Promise.race([server.closed, delay(150)])
        if (stopping) throw new Error('Redstein is closing.')
        if (await isHealthy()) return
        if (owned !== server) {
          if (isPackaged) throw new Error('The bundled backend could not start. Check the Redstein folder and write access.')
          throw new Error('FastAPI exited during startup. Check that the backend requirements are installed.')
        }
      } while (Date.now() < deadline)
      throw new Error('FastAPI took too long to start. Try again.')
    } catch (error) {
      if (!stopping) await stopServer(server)
      throw error
    }
  }

  return {
    ensureReady() {
      if (stopping) return Promise.reject(new Error('Redstein is closing.'))
      starting ??= start().finally(() => { starting = undefined })
      return starting
    },
    stop() {
      stopping ??= (async () => {
        await starting?.catch(() => {})
        await stopServer(owned)
      })()
      return stopping
    }
  }
}

module.exports = { createLocalApi }
