import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { existsSync } from 'node:fs'
import { cp, readFile, writeFile } from 'node:fs/promises'
import { join, resolve } from 'node:path'
import { pythonExecutable } from '../electron/python-runtime.cjs'
import { checkPythonBundle, pythonRelease } from './python-release.mjs'
import { stageBundle } from './release-files.mjs'

const target = pythonRelease()
const cache = resolve('build/downloads', 'python-' + target.version)
const resources = resolve('build/resources')
const builder = pythonExecutable({ root: resolve('../..') })
if (!existsSync(builder)) throw new Error('Set up the development Python environment before packaging.')

async function installDependencies(directory, staging) {
  const lock = resolve(`scripts/python-${target.name}.txt`)
  const digest = createHash('sha256').update(await readFile(lock)).digest('hex')
  const wheels = join(cache, 'wheels')
  const downloaded = join(wheels, target.name + '-' + digest + '.complete')
  const requirements = ['--only-binary=:all:', '--require-hashes', '-r', lock]
  function pip(...args) {
    execFileSync(builder, [
      '-I', '-m', 'pip', '--isolated', '--disable-pip-version-check', '--quiet', ...args, ...requirements,
    ], { stdio: 'inherit', windowsHide: true })
  }
  if (!existsSync(downloaded)) {
    pip('download', '--dest', wheels)
    await writeFile(downloaded, '')
  }

  const packages = join(staging, 'packages')
  pip('install', '--no-index', '--find-links', wheels, '--no-compile', '--target', packages)
  await cp(packages, join(directory, target.packages), {
    recursive: true,
    filter: file => file !== join(packages, 'Scripts') && file !== join(packages, 'bin'),
  })
}

const destination = await stageBundle(resources, 'python', async (directory, staging) => {
  await target.stage(directory, cache)
  await installDependencies(directory, staging)
  await checkPythonBundle(staging)
})
console.log(`Verified Python ${target.version} for ${target.name} in ${destination}`)
