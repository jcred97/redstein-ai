const { createHash } = require('node:crypto')
const { createReadStream, promises: fs } = require('node:fs')
const { join } = require('node:path')
const hashes = require('./llama-files.json')

async function verifyBackend(resources, backend, signal) {
  signal.throwIfAborted()
  if (!['cpu', 'cuda'].includes(backend)) throw new Error('Unknown llama.cpp backend')
  const root = join(resources, 'llama')
  const directory = join(root, backend)
  if (!(await fs.lstat(root)).isDirectory() || !(await fs.lstat(directory)).isDirectory()) {
    throw new Error('Missing llama.cpp backend')
  }

  const files = Object.keys(hashes).filter(name =>
    backend === 'cuda' || !/^(ggml-cuda|cublas|cudart)/.test(name))
  const entries = await fs.readdir(directory, { withFileTypes: true })
  if (entries.length !== files.length || entries.some(entry => !entry.isFile() || !files.includes(entry.name))) {
    throw new Error('Unexpected llama.cpp files')
  }
  for (const name of files) {
    signal.throwIfAborted()
    const hash = createHash('sha256')
    for await (const chunk of createReadStream(join(directory, name), { signal })) hash.update(chunk)
    if (hash.digest('hex') !== hashes[name]) throw new Error('Invalid llama.cpp file')
  }
  return join(directory, 'llama-server.exe')
}

module.exports = { verifyBackend }
