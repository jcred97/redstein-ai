import { execFileSync } from 'node:child_process'
import { readFile, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { pythonTarget } from '../electron/python-runtime.cjs'
import { verifiedFile, verify } from './release-files.mjs'

const windows = pythonTarget('win32', 'x64')
const name = `python-${windows.version}-embed-amd64.zip`
const windowsArchive = {
  name, url: `https://www.python.org/ftp/python/${windows.version}/${name}`,
  sha256: '52b9775fe08eb7344068fb2ea161482cd78fdccbbe921603271cd60aaaec5964',
}
const windowsPackages = 'Lib/site-packages'
const windowsPaths = `python314.zip\n.\n${windowsPackages}\n../../services/api\n`

async function stageWindows(directory, cache) {
  const archive = await verifiedFile(cache, windowsArchive)
  execFileSync(join(process.env.SystemRoot, 'System32', 'tar.exe'),
    ['-xf', archive, '-C', directory], { windowsHide: true })
  await writeFile(join(directory, 'python314._pth'), windowsPaths)
}

async function verifyWindows(directory) {
  await verify(join(directory, windows.executable), 'fc50e7da042c5afdf66de615ddeb8aeea12bbfe098edd81b82340dbd9d8d0da6')
  await verify(join(directory, 'python314.dll'), 'b197419fe856549a3615d2040de386aca089b8c4a76905079dd2fed2bad528b4')
  if (await readFile(join(directory, 'python314._pth'), 'utf8') !== windowsPaths) {
    throw new Error('Unexpected embedded Python import paths.')
  }
}

export function pythonRelease() {
  const target = pythonTarget()
  if (target.name === windows.name) {
    return { ...target, packages: windowsPackages, stage: stageWindows, verify: verifyWindows }
  }
  throw new Error(`No Python packaging recipe for ${target.name}.`)
}

export async function checkPythonBundle(resources, { packaged = false } = {}) {
  const target = pythonRelease()
  const directory = join(resources, 'python')
  const python = join(directory, target.executable)
  await target.verify(directory)
  const { SystemRoot, TEMP, TMP } = process.env
  const args = ['-B', join(import.meta.dirname, 'check-python.py'), target.version]
  if (packaged) args.push('--packaged')
  execFileSync(python, args, {
    cwd: directory, windowsHide: true, timeout: 30000, stdio: 'inherit',
    env: { SystemRoot, WINDIR: SystemRoot, TEMP, TMP, PYTHON_DOTENV_DISABLED: '1' },
  })
}
