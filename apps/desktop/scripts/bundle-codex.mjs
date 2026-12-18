import { execFileSync } from 'node:child_process'
import { copyFile, mkdir, mkdtemp, rename, rm } from 'node:fs/promises'
import { join, resolve } from 'node:path'
import { archive, checkBundle, notices, verifiedFile, version } from './codex-release.mjs'

if (process.platform !== 'win32' || process.arch !== 'x64') {
  throw new Error('The pinned Redstein bundle requires Windows x64.')
}

const cache = resolve('build', 'downloads', version)
const resources = resolve('build', 'resources')
const destination = join(resources, 'codex')
const file = await verifiedFile(cache, archive)
await mkdir(resources, { recursive: true })
const staging = await mkdtemp(join(resources, 'stage-'))
const directory = join(staging, 'codex')
const prior = join(staging, 'previous')
let preservePrevious = false
try {
  await mkdir(directory)
  execFileSync(join(process.env.SystemRoot, 'System32', 'tar.exe'), ['-xf', file, '-C', directory])
  for (const notice of notices) {
    await copyFile(await verifiedFile(cache, notice), join(directory, notice.name))
  }
  await checkBundle(staging)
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
  console.log(`Verified Codex CLI ${version} in ${destination}`)
} finally {
  if (!preservePrevious) await rm(staging, { recursive: true, force: true })
}
