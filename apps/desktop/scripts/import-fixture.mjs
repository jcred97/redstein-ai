import assert from 'node:assert/strict'
import { mkdir, readdir, readFile, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { exploreRepository } from '../electron/ipc/repository-exploration.cjs'

export async function createImportFixture(source, variant) {
  const markers = { alpha: 'ALPHA_EVIDENCE', beta: 'BETA_EVIDENCE' }
  assert(Object.hasOwn(markers, variant))
  const target = `lib/${variant}.ts`
  await mkdir(join(source, 'lib'))
  for (const [name, marker] of Object.entries(markers)) {
    await writeFile(join(source, 'lib', name + '.ts'), `\nexport const value = '${marker}'\n`)
  }
  await writeFile(join(source, 'main.ts'), `import { value } from './${target}'\nexport default value\n`)
  for (let i = 1; i <= 9; i++) {
    await writeFile(join(source, `module${i}.ts`), `export const index = ${i}\n`)
  }

  const question = 'Where is the value imported by main.ts defined?'
  const baseline = await exploreRepository({
    sources: [source], savedPaths: [source], manual: [], question,
    active: () => true, progress: () => {},
    async listFolder(dir, path) {
      const entries = await readdir(join(dir, path), { withFileTypes: true })
      return { entries: entries.map(entry => ({
        name: entry.name, kind: entry.isDirectory() ? 'directory' : 'file',
      })) }
    },
    async previewFile(dir, path) {
      return { text: await readFile(join(dir, path), 'utf8') }
    },
  })
  const paths = baseline.files.map(file => file.path)
  assert.equal(paths.length, 10)
  assert(baseline.limited && paths.includes('main.ts'))
  assert(!paths.includes('lib/alpha.ts') && !paths.includes('lib/beta.ts'))
  return { question, target, marker: markers[variant], otherMarker: variant === 'alpha' ? markers.beta : markers.alpha }
}
