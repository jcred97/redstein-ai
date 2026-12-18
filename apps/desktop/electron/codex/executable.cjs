const { access } = require('node:fs/promises')
const path = require('node:path')

async function exists(file) {
  try {
    await access(file)
    return true
  } catch (error) {
    if (error.code === 'ENOENT' || error.code === 'ENOTDIR') return false
    throw error
  }
}

async function npmExecutable(directory) {
  const target = process.arch === 'arm64' ? 'aarch64' : 'x86_64'
  const binary = path.join('vendor', `${target}-pc-windows-msvc`, 'codex', 'codex.exe')
  const scope = path.join(directory, 'node_modules', '@openai')
  const cli = path.join(scope, 'codex')
  const platformPackage = `codex-win32-${process.arch}`
  for (const root of [path.join(cli, 'node_modules', '@openai', platformPackage),
    path.join(scope, platformPackage), cli]) {
    const executable = path.join(root, binary)
    if (await exists(executable)) return executable
  }
}

async function findCodexExecutable({ resourcesPath, isPackaged, searchPath = process.env.PATH ?? '' }) {
  const bundled = path.join(resourcesPath, 'codex', 'bin', 'codex.exe')
  if (await exists(bundled)) return bundled
  if (isPackaged !== false) return

  for (const entry of searchPath.split(path.delimiter)) {
    const directory = entry.replace(/^"(.+)"$/, '$1')
    if (!path.isAbsolute(directory)) continue
    const executable = path.join(directory, 'codex.exe')
    if (await exists(executable)) return executable
    if (await exists(path.join(directory, 'codex.cmd'))) {
      const native = await npmExecutable(directory)
      if (native) return native
    }
  }
}

module.exports = { findCodexExecutable }
