import { createHash } from 'node:crypto'
import { createReadStream, createWriteStream } from 'node:fs'
import { mkdir, mkdtemp, rename, rm } from 'node:fs/promises'
import { join } from 'node:path'
import { pipeline } from 'node:stream/promises'

export async function verify(file, expected) {
  const hash = createHash('sha256')
  for await (const chunk of createReadStream(file)) hash.update(chunk)
  if (hash.digest('hex') !== expected) throw new Error(`SHA-256 mismatch for ${file}`)
}

export async function verifiedFile(cache, { name, url, sha256 }) {
  await mkdir(cache, { recursive: true })
  const file = join(cache, name)
  try {
    await verify(file, sha256)
  } catch (error) {
    if (error.code !== 'ENOENT') throw error
    const temporary = file + '.' + process.pid
    try {
      const response = await fetch(url, { signal: AbortSignal.timeout(600000) })
      if (!response.ok) throw new Error(`Download failed for ${name}: HTTP ${response.status}`)
      await pipeline(response.body, createWriteStream(temporary, { flags: 'wx' }))
      await verify(temporary, sha256)
      await rename(temporary, file)
    } finally {
      await rm(temporary, { force: true })
    }
  }
  return file
}

export async function stageBundle(resources, name, populate) {
  const destination = join(resources, name)
  await mkdir(resources, { recursive: true })
  const staging = await mkdtemp(join(resources, 'stage-'))
  const directory = join(staging, name)
  const prior = join(staging, 'previous')
  let preservePrevious = false
  try {
    await mkdir(directory)
    await populate(directory, staging)
    try {
      await rename(destination, prior)
      preservePrevious = true
    } catch (error) {
      if (error.code !== 'ENOENT') throw error
    }
    try {
      await rename(directory, destination)
      preservePrevious = false
    } catch (error) {
      if (preservePrevious) {
        await rename(prior, destination)
        preservePrevious = false
      }
      throw error
    }
    return destination
  } finally {
    if (!preservePrevious) await rm(staging, { recursive: true, force: true })
  }
}
