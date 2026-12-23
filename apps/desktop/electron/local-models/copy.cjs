const { createHash } = require('node:crypto')
const fs = process.versions.electron ? require('original-fs').promises : require('node:fs/promises')
const { basename, dirname, isAbsolute, join, normalize, relative, sep } = require('node:path')
const { fileStamp } = require('./library.cjs')

class CopyError extends Error {}

function localPath(path) {
  return isAbsolute(path) && normalize(path) === path &&
    (process.platform !== 'win32' || (/^[a-z]:\\/i.test(path) && !path.slice(2).includes(':')))
}

async function destination(row, directory) {
  if (!localPath(row.path) || basename(dirname(row.path)) !== 'blobs' ||
      !/^[a-f0-9]{64}$/.test(row.sha256) || basename(row.path) !== 'sha256-' + row.sha256 ||
      !Number.isSafeInteger(row.size) || row.size <= 0 || await fileStamp(row.path) !== row.stamp) {
    throw new CopyError('The Ollama file changed or is unavailable. Refresh the library.')
  }
  if (!localPath(directory)) throw new CopyError('Choose a local folder for the copy.')
  const folder = await fs.realpath(directory)
  const same = process.platform === 'win32' ? directory.toLowerCase() === folder.toLowerCase() : directory === folder
  if (!same || !(await fs.lstat(folder)).isDirectory()) {
    throw new CopyError('Choose a local folder without links.')
  }
  const fromStore = relative(dirname(dirname(row.path)), folder)
  if (!isAbsolute(fromStore) && fromStore !== '..' && !fromStore.startsWith('..' + sep)) {
    throw new CopyError('Choose a folder outside the Ollama model store.')
  }
  const { bavail, bsize } = await fs.statfs(folder, { bigint: true })
  if (bavail * bsize < BigInt(row.size)) throw new CopyError('There is not enough free space for this model.')
  const label = row.name.replace(/[^a-z0-9_-]+/gi, '-').slice(0, 80).replace(/^-+|-+$/g, '') || 'model'
  return join(folder, 'redstein-' + label + '-' + row.sha256.slice(0, 12) + '.gguf')
}

async function transfer(input, output, row, signal, progress) {
  const hash = createHash('sha256')
  const buffer = Buffer.allocUnsafe(1024 * 1024)
  let position = 0
  while (position < row.size) {
    signal.throwIfAborted()
    const { bytesRead } = await input.read(buffer, 0, Math.min(buffer.length, row.size - position), position)
    if (!bytesRead) throw new CopyError('The model changed during copying. Try again.')
    hash.update(buffer.subarray(0, bytesRead))
    if (output) {
      let written = 0
      while (written < bytesRead) {
        const { bytesWritten } = await output.write(buffer, written, bytesRead - written, position + written)
        if (!bytesWritten) throw new CopyError('Could not finish writing the model copy.')
        written += bytesWritten
      }
    }
    position += bytesRead
    progress((output ? 0 : 50) + Math.floor(position / row.size * 50))
  }
  if (hash.digest('hex') !== row.sha256) throw new CopyError('Model verification failed. The file contents do not match.')
}

async function sameFile(path, created) {
  const info = await fs.lstat(path, { bigint: true })
  return info.isFile() && info.dev === created.dev && info.ino === created.ino && info.birthtimeNs === created.birthtimeNs
}

async function copyModel(row, directory, signal, reportProgress, commit) {
  let path
  let created
  let last = -1
  function progress(value) {
    const percent = Math.min(99, value)
    if (percent > last) reportProgress(percent)
    last = percent
  }

  try {
    signal.throwIfAborted()
    path = await destination(row, directory)
    progress(0)
    signal.throwIfAborted()
    const input = await fs.open(row.path, 'r')
    try {
      if (await fileStamp(row.path) !== row.stamp || await fs.realpath(dirname(path)) !== dirname(path)) {
        throw new CopyError('The source or destination changed. Choose the folder again.')
      }
      const output = await fs.open(path, 'wx', 0o600)
      try {
        created = await output.stat({ bigint: true })
        if (await fs.realpath(path) !== path) throw new CopyError('The destination folder changed. Choose it again.')
        await transfer(input, output, row, signal, progress)
        signal.throwIfAborted()
        await output.sync()
      } finally {
        await output.close()
      }
    } finally {
      await input.close()
    }

    const stamp = await fileStamp(path)
    if (!stamp || !await sameFile(path, created)) throw new CopyError('The destination changed during copying.')
    const copy = await fs.open(path, 'r')
    try {
      if ((await copy.stat()).size !== row.size) throw new CopyError('The copy has the wrong size.')
      await transfer(copy, null, row, signal, progress)
    } finally {
      await copy.close()
    }
    if (await fileStamp(row.path) !== row.stamp || await fileStamp(path) !== stamp) {
      throw new CopyError('A model file changed during verification. Try again.')
    }
    signal.throwIfAborted()
    const updated = { ...row, path, stamp }
    await commit(updated)
    try {
      reportProgress(100)
    } catch {}
    return updated
  } catch (error) {
    if (created) {
      try {
        if (await sameFile(path, created)) await fs.unlink(path)
      } catch (cleanup) {
        if (cleanup.code !== 'ENOENT') throw new CopyError('Could not remove the incomplete model copy. Check the destination folder.')
      }
    }
    if (signal.aborted) throw new DOMException('Model copy cancelled.', 'AbortError')
    if (error instanceof CopyError) throw error
    if (error?.code === 'EEXIST') throw new CopyError('A file with this name already exists. Choose another folder.')
    if (error?.code === 'ENOSPC') throw new CopyError('There is not enough free space for this model.')
    throw new CopyError('Could not copy the model. Check the source file and destination folder.')
  }
}

module.exports = { CopyError, copyModel }
