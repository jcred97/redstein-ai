const { createHash } = require('node:crypto')
const fs = process.versions.electron ? require('original-fs').promises : require('node:fs/promises')
const { homedir } = require('node:os')
const { isAbsolute, join, normalize } = require('node:path')
const { inspectModel, previewOllama, validName } = require('./library.cjs')

const maxManifestBytes = 256 * 1024
const modelType = 'application/vnd.ollama.image.model'

function defaultOllamaRoot() {
  return process.env.OLLAMA_MODELS?.trim() || join(homedir(), '.ollama', 'models')
}

async function originalPath(path) {
  const real = await fs.realpath(path)
  return process.platform === 'win32' ? real.toLowerCase() === path.toLowerCase() : real === path
}

async function readManifest(file) {
  const info = await fs.lstat(file, { bigint: true })
  if (!info.isFile() || info.size > maxManifestBytes || !await originalPath(file)) return
  const handle = await fs.open(file, 'r')
  try {
    const current = await handle.stat({ bigint: true })
    if (current.dev !== info.dev || current.ino !== info.ino || current.size !== info.size) return
    const data = Buffer.alloc(Number(info.size) + 1)
    const { bytesRead } = await handle.read(data, 0, data.length, 0)
    if (bytesRead !== Number(info.size)) return
    const manifest = JSON.parse(data.toString('utf8', 0, bytesRead))
    if (manifest.schemaVersion !== 2 || !Array.isArray(manifest.layers) ||
        manifest.remote_host || manifest.remote_model) return
    if (manifest.layers.some(layer => layer.mediaType === 'application/vnd.ollama.image.adapter')) return
    const models = manifest.layers.filter(layer => layer.mediaType === modelType)
    if (models.length !== 1) return
    const { digest, size } = models[0]
    if (typeof digest !== 'string' || !/^sha256:[a-f0-9]{64}$/.test(digest) ||
        !Number.isSafeInteger(size) || size <= 0) return
    const fingerprint = createHash('sha256').update(data.subarray(0, bytesRead)).digest('hex')
    return { sha256: digest.slice(7), size, fingerprint }
  } finally {
    await handle.close()
  }
}

function tagName([registry, namespace, model, tag]) {
  const local = registry === 'registry.ollama.ai'
  const prefix = local ? (namespace === 'library' ? '' : namespace + '/') : registry + '/' + namespace + '/'
  return prefix + model + ':' + tag
}

async function discoverOllama(root, signal) {
  signal.throwIfAborted()
  if (!isAbsolute(root) || (process.platform === 'win32' && (!/^[a-z]:\\/i.test(root) || root.slice(2).includes(':')))) {
    throw new Error('Expected a local Ollama model directory')
  }
  const manifests = join(normalize(root), 'manifests')
  const found = new Map()
  let remaining = 4096

  async function scan(directory, parts) {
    if (!await originalPath(directory)) return
    for await (const entry of await fs.opendir(directory)) {
      signal.throwIfAborted()
      if (--remaining < 0 || found.size >= 256) break
      if (!/^[a-z0-9_][a-z0-9_.-]*$/i.test(entry.name)) continue
      const file = join(directory, entry.name)
      const next = [...parts, entry.name]
      try {
        if (next.length < 4) {
          if (entry.isDirectory()) await scan(file, next)
          continue
        }
        const name = tagName(next)
        if (!entry.isFile() || !validName(name) || /[:-]cloud$/i.test(name)) continue
        const layer = await readManifest(file)
        if (!layer || found.has(layer.sha256)) continue
        const path = join(root, 'blobs', 'sha256-' + layer.sha256)
        const preview = await previewOllama(path, signal, layer.sha256)
        if (preview.error || preview.size !== layer.size) continue
        found.set(layer.sha256, { ...preview, name, path, sha256: layer.sha256, manifest: file, fingerprint: layer.fingerprint })
      } catch {
        signal.throwIfAborted()
      }
    }
  }

  try {
    await scan(manifests, [])
  } catch (error) {
    if (error.code !== 'ENOENT') throw error
  }
  signal.throwIfAborted()
  return [...found.values()].sort((a, b) => a.name.localeCompare(b.name))
}

async function verifyOllama(candidate, signal) {
  const stale = { error: 'The Ollama model changed or is unavailable. Scan again.' }
  try {
    signal.throwIfAborted()
    const { manifest, fingerprint, path, sha256, stamp, name } = candidate
    if ((await readManifest(manifest))?.fingerprint !== fingerprint) return stale
    const model = await inspectModel(path, signal, sha256)
    if (model.error) return model
    if (model.stamp !== stamp || (await readManifest(manifest))?.fingerprint !== fingerprint) return stale
    return { ...model, name }
  } catch {
    signal.throwIfAborted()
    return stale
  }
}

module.exports = { defaultOllamaRoot, discoverOllama, verifyOllama }
