const { createHash } = require('node:crypto')
const { createReadStream, createWriteStream } = require('node:fs')
const { pipeline } = require('node:stream/promises')
const { execFile } = require('node:child_process')
const { promisify } = require('node:util')
const path = require('node:path')

const hosts = new Set(['github.com', 'release-assets.githubusercontent.com', 'huggingface.co', 'cdn-lfs.huggingface.co'])

async function openDownload(source, signal) {
  let url = new URL(source)
  for (let hop = 0; hop < 6; hop++) {
    if (url.protocol !== 'https:' || url.port || url.username || url.password ||
        (!hosts.has(url.hostname) && !url.hostname.endsWith('.cdn.hf.co'))) break
    const response = await fetch(url, { signal, redirect: 'manual', credentials: 'omit' })
    if (response.status === 200 && response.body) return response
    await response.body?.cancel()
    const next = response.headers.get('location')
    if (!next || ![301, 302, 303, 307, 308].includes(response.status)) break
    url = new URL(next, url)
  }
  throw new Error('Download unavailable')
}

async function verifyFile(entry, file, signal) {
  const hash = createHash('sha256')
  let bytes = 0
  for await (const chunk of createReadStream(file, { signal, highWaterMark: 1024 * 1024 })) {
    bytes += chunk.length
    if (bytes > entry.bytes) return false
    hash.update(chunk)
  }
  return bytes === entry.bytes && hash.digest('hex') === entry.sha256
}

async function downloadVerified(entry, file, signal, progress) {
  const request = AbortSignal.any([signal, AbortSignal.timeout(2 * 60 * 60 * 1000)])
  const response = await openDownload(entry.url, request)
  const length = response.headers.get('content-length')
  if (length && Number(length) !== entry.bytes) {
    await response.body.cancel()
    throw new Error('Unexpected length')
  }
  let received = 0
  await pipeline(response.body, async function* (stream) {
    for await (const chunk of stream) {
      received += chunk.length
      if (received > entry.bytes) throw new Error('Download exceeds expected size')
      progress(received)
      yield chunk
    }
  }, createWriteStream(file, { flags: 'wx' }), { signal: request })
  if (received !== entry.bytes || !await verifyFile(entry, file, signal)) {
    throw Object.assign(new Error('Verification failed'), { code: 'INTEGRITY' })
  }
}

async function extractComfy(archive, destination, signal) {
  const executable = path.join(process.env.SystemRoot, 'System32', 'tar.exe')
  await promisify(execFile)(executable, ['-xf', archive, '-C', destination], {
    signal, windowsHide: true, cwd: destination,
    env: { SystemRoot: process.env.SystemRoot, TEMP: destination, TMP: destination },
  })
}

module.exports = { downloadVerified, verifyFile, extractComfy }
