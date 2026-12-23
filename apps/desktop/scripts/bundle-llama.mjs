import { execFileSync } from 'node:child_process'
import { copyFile, mkdir } from 'node:fs/promises'
import { join, resolve } from 'node:path'
import { archives, checkLlamaBundle, checkLlamaVersion, notices, version } from './llama-release.mjs'
import { stageBundle, verifiedFile } from './release-files.mjs'

if (process.platform !== 'win32' || process.arch !== 'x64') {
  throw new Error('The pinned llama.cpp bundle requires Windows x64.')
}

const cache = resolve('build', 'downloads', 'llama-' + version)
const resources = resolve('build', 'resources')
const destination = await stageBundle(resources, 'llama', async (directory, staging) => {
  for (const asset of archives) {
    const file = await verifiedFile(cache, asset)
    const target = join(directory, asset.backend)
    await mkdir(target, { recursive: true })
    execFileSync(join(process.env.SystemRoot, 'System32', 'tar.exe'),
      ['-xf', file, '-C', target, ...asset.members], { windowsHide: true })
  }
  for (const notice of notices) {
    await copyFile(await verifiedFile(cache, notice), join(directory, notice.name))
  }
  await checkLlamaBundle(staging)
  checkLlamaVersion(staging)
})
console.log(`Verified llama.cpp ${version} in ${destination}`)
