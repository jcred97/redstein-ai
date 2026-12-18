const { execFile } = require('node:child_process')
const { promisify } = require('node:util')
const { findCodexExecutable } = require('./executable.cjs')

const runFile = promisify(execFile)

async function detectCodexCli(options, run = runFile) {
  try {
    const executable = await findCodexExecutable(options)
    if (!executable) return { status: 'missing' }

    const { stdout } = await run(executable, ['--version'], {
      windowsHide: true, timeout: 5000, maxBuffer: 4096,
    })
    const version = /^codex-cli (\d+\.\d+\.\d+(?:-[\w.-]+)?(?:\+[\w.-]+)?)$/.exec(stdout.trim())?.[1]
    return version ? { status: 'available', version } : { status: 'unreadable' }
  } catch (error) {
    if (error.code === 'ERR_CHILD_PROCESS_STDIO_MAXBUFFER') return { status: 'unreadable' }
    if (error.killed) return { status: 'timeout' }
    return { status: 'unavailable' }
  }
}

module.exports = { detectCodexCli }
