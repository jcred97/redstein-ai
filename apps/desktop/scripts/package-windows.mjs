import { cp, lstat, mkdir, mkdtemp, readFile, rename, writeFile } from 'node:fs/promises'
import { basename, dirname, join, resolve } from 'node:path'
import electron from 'electron'
import { Data, NtExecutable, NtExecutableResource, Resource } from 'resedit'
import { checkBundle } from './codex-release.mjs'
import { checkLlamaBundle, checkLlamaVersion } from './llama-release.mjs'
import { checkPythonBundle } from './python-release.mjs'

const desktop = JSON.parse(await readFile('package.json', 'utf8'))
const output = await mkdtemp(resolve('build/Redstein-win-x64-'))
const resources = join(output, 'resources')
const app = join(resources, 'app')

await cp(dirname(electron), output, {
  recursive: true,
  filter: file => basename(file) !== 'default_app.asar',
})
const executable = join(output, 'Redstein.exe')
await rename(join(output, 'electron.exe'), executable)
const exe = NtExecutable.from(await readFile(executable))
const resourcesTable = NtExecutableResource.from(exe)
const [group] = Resource.IconGroupEntry.fromEntries(resourcesTable.entries)
if (!group) throw new Error('Electron executable is missing its icon group')
const icon = Data.IconFile.from(await readFile('electron/redstein.ico'))
Resource.IconGroupEntry.replaceIconsForResource(
  resourcesTable.entries, group.id, group.lang, icon.icons.map(frame => frame.data)
)
resourcesTable.outputResource(exe)
await writeFile(executable, new Uint8Array(exe.generate()))

await mkdir(app, { recursive: true })
const { name, productName, main, version } = desktop
await writeFile(join(app, 'package.json'), JSON.stringify({ name, productName, main, version }))
for (const folder of ['electron', 'out', 'node_modules/jose']) {
  await cp(folder, join(app, folder), { recursive: true })
}

await cp('../../shared/redstein-identity.txt', join(output, 'shared/redstein-identity.txt'))
await cp('../../shared/ask-instructions.txt', join(output, 'shared/ask-instructions.txt'))
await cp('../../services/api/app', join(output, 'services/api/app'), {
  recursive: true,
  filter: async file => (await lstat(file)).isDirectory() ? basename(file) !== '__pycache__' : file.endsWith('.py'),
})

await cp('build/resources/python', join(resources, 'python'), { recursive: true })
await checkPythonBundle(resources, { packaged: true })
await cp('build/resources/codex', join(resources, 'codex'), { recursive: true })
await checkBundle(resources)
await cp('build/resources/llama', join(resources, 'llama'), { recursive: true })
await checkLlamaBundle(resources)
checkLlamaVersion(resources)
console.log(`Windows preview ready in ${output}`)
