import { cp, lstat, mkdir, mkdtemp, readFile, rename, writeFile } from 'node:fs/promises'
import { basename, dirname, join, resolve } from 'node:path'
import electron from 'electron'
import { checkBundle } from './codex-release.mjs'

const desktop = JSON.parse(await readFile('package.json', 'utf8'))
const output = await mkdtemp(resolve('build/Redstein-win-x64-'))
const resources = join(output, 'resources')
const app = join(resources, 'app')

await cp(dirname(electron), output, {
  recursive: true,
  filter: file => basename(file) !== 'default_app.asar',
})
await rename(join(output, 'electron.exe'), join(output, 'Redstein.exe'))
await mkdir(app, { recursive: true })
const { name, productName, main, version } = desktop
await writeFile(join(app, 'package.json'), JSON.stringify({ name, productName, main, version }))
for (const folder of ['electron', 'out', 'node_modules/jose']) {
  await cp(folder, join(app, folder), { recursive: true })
}

await cp('../../shared/redstein-identity.txt', join(output, 'shared/redstein-identity.txt'))
await cp('../../services/api/requirements.txt', join(output, 'services/api/requirements.txt'))
await cp('../../services/api/app', join(output, 'services/api/app'), {
  recursive: true,
  filter: async file => (await lstat(file)).isDirectory() ? basename(file) !== '__pycache__' : file.endsWith('.py'),
})

await cp('build/resources/codex', join(resources, 'codex'), { recursive: true })
await checkBundle(resources)
console.log(`Windows preview ready in ${output}`)
