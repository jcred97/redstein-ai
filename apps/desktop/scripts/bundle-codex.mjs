import { execFileSync } from 'node:child_process'
import { copyFile } from 'node:fs/promises'
import { join, resolve } from 'node:path'
import { archive, checkBundle, notices, verifiedFile, version } from './codex-release.mjs'
import { stageBundle } from './release-files.mjs'

if (process.platform !== 'win32' || process.arch !== 'x64') {
  throw new Error('The pinned Redstein bundle requires Windows x64.')
}

const cache = resolve('build', 'downloads', version)
const resources = resolve('build', 'resources')
const file = await verifiedFile(cache, archive)
const destination = await stageBundle(resources, 'codex', async (directory, staging) => {
  execFileSync(join(process.env.SystemRoot, 'System32', 'tar.exe'), ['-xf', file, '-C', directory])
  for (const notice of notices) {
    await copyFile(await verifiedFile(cache, notice), join(directory, notice.name))
  }
  await checkBundle(staging)
})
console.log(`Verified Codex CLI ${version} in ${destination}`)
