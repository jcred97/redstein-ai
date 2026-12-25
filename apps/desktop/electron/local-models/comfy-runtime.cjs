const { spawn: spawnChild } = require('node:child_process')
const fs = require('node:fs')
const net = require('node:net')
const path = require('node:path')
const { setTimeout: delay } = require('node:timers/promises')

const host = '127.0.0.1'
const port = 8188

function configuredRoot(directory) {
  if (process.platform !== 'win32' || !directory) return
  try {
    const { root } = JSON.parse(fs.readFileSync(path.join(directory, 'comfyui.json'), 'utf8'))
    if (typeof root === 'string' && /^[A-Za-z]:[\\/]/.test(root)) return path.resolve(root)
  } catch {
    return undefined
  }
}

function portAvailable() {
  return new Promise(resolve => {
    const probe = net.createServer()
    probe.once('error', () => resolve(false))
    probe.listen(port, host, () => probe.close(() => resolve(true)))
  })
}

async function waitForReady(signal) {
  const deadline = AbortSignal.any([signal, AbortSignal.timeout(90000)])
  while (!deadline.aborted) {
    try {
      const response = await fetch('http://' + host + ':' + port + '/api/system_stats', {
        signal: AbortSignal.any([deadline, AbortSignal.timeout(1500)]), redirect: 'error',
      })
      if (response.ok && Array.isArray((await response.json()).devices)) return true
    } catch {
      if (deadline.aborted) return false
    }
    await delay(350, undefined, { signal: deadline })
  }
  return false
}

function createComfyRuntime({
  directory, root = configuredRoot(directory), spawn = spawnChild, existsSync = fs.existsSync,
  portAvailable: available = portAvailable, waitForReady: ready = waitForReady,
} = {}) {
  let starting
  let stopping
  let owned

  function terminate() {
    if (!owned) return
    const { child, closed, controller } = owned
    if (!controller.signal.aborted) {
      controller.abort()
      child.kill()
    }
    return closed
  }

  async function launch() {
    if (!root) return false
    const python = path.join(root, 'python_embeded', 'python.exe')
    const main = path.join(root, 'ComfyUI', 'main.py')
    if (!existsSync(python) || !existsSync(main) || !await available() || stopping) return false
    const env = { HF_HUB_OFFLINE: '1', HF_HUB_DISABLE_TELEMETRY: '1', DO_NOT_TRACK: '1' }
    for (const key of ['SystemRoot', 'WINDIR', 'TEMP', 'TMP', 'USERPROFILE', 'LOCALAPPDATA', 'APPDATA', 'PATH']) {
      if (process.env[key]) env[key] = process.env[key]
    }
    const child = spawn(python, [
      '-s', main, '--listen', host, '--port', String(port), '--disable-auto-launch',
      '--offline', '--disable-all-custom-nodes', '--disable-metadata',
    ], { cwd: root, windowsHide: true, stdio: 'ignore', env })
    const controller = new AbortController()
    const closed = new Promise(resolve => child.once('close', () => {
      controller.abort()
      owned = undefined
      resolve(false)
    }))
    owned = { child, closed, controller }
    child.once('error', () => controller.abort())
    const connected = await Promise.race([ready(controller.signal), closed]).catch(() => false)
    if (connected && !controller.signal.aborted) return true
    await terminate()
    return false
  }

  return {
    async discardPreview(filename, data) {
      if (!owned || !/^ComfyUI_temp_[a-z]{5}_\d{5,10}_\.png$/.test(filename)) return
      const file = path.join(await fs.promises.realpath(root), 'ComfyUI', 'temp', filename)
      if (await fs.promises.realpath(file) !== file) return
      const info = await fs.promises.lstat(file)
      if (info.isFile() && info.size === data.length && (await fs.promises.readFile(file)).equals(data)) {
        await fs.promises.unlink(file)
      }
    },
    start() {
      if (stopping) return Promise.resolve(false)
      starting ??= launch().catch(() => false)
      return starting
    },
    stop() {
      stopping ??= Promise.resolve(terminate())
      return stopping
    },
  }
}

module.exports = { createComfyRuntime, configuredRoot }
