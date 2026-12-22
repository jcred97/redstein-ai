import { expect, test, vi } from 'vitest'
import { exploreRepository } from '../electron/ipc/repository-exploration.cjs'

const source = 'C:\\Project'
const directory = name => ({ name, kind: 'directory' })
const file = name => ({ name, kind: 'file' })

function fixture(entries) {
  return {
    sources: [source], savedPaths: [source], manual: [], question: 'Explain the repository',
    listFolder: vi.fn(async () => ({ entries })),
    previewFile: vi.fn(async (_, path) => ({ text: path })),
    active: () => true, progress: vi.fn(),
  }
}

test('prioritizes question matches, documentation, manifests and entry points across approved folders', async () => {
  const options = fixture(['style.css', 'index.ts', 'package.json', 'README.md'].map(file))
  options.sources = options.savedPaths = [source, 'D:\\Mobile']
  options.question = 'How does billing work?'
  options.listFolder.mockResolvedValueOnce({ entries: [directory('src')] })
    .mockResolvedValueOnce({ entries: [file('billing.dart')] })
  const result = await exploreRepository(options)
  expect(result.files.map(item => item.path)).toEqual(['billing.dart', 'src/README.md', 'src/package.json', 'src/index.ts', 'src/style.css'])
  expect(result.files[0]).toEqual({ source: 'D:\\Mobile', path: 'billing.dart', reviewedText: 'billing.dart' })
  expect(options.progress).toHaveBeenLastCalledWith({ selected: 5, skipped: 0, folders: 3 })
})

test('general questions prioritize project overview over accidental filename matches', async () => {
  const options = fixture(['repository.ts', 'cancel.ts', 'README.md', 'main.ts'].map(file))
  options.question = 'What can you say about this repo?'
  const result = await exploreRepository(options)
  expect(result.files.slice(0, 2).map(item => item.path)).toEqual(['README.md', 'main.ts'])
})

test('skips sensitive, unsupported and generated paths, manual duplicates and failed previews', async () => {
  const options = fixture([
    ...['.git', 'node_modules', 'dist', '..', 'secrets'].map(directory),
    ...['.env', 'password.py', 'binary.exe', 'bundle.min.js', '../escape.ts', 'README.md', 'main.ts', 'bad.py', 'app.ts'].map(file),
  ])
  options.manual = [{ source, path: 'readme.md' }]
  options.previewFile.mockResolvedValueOnce({ text: 'apiKey = "example-sensitive-value"' })
    .mockRejectedValueOnce(new Error('Unavailable'))
    .mockResolvedValueOnce({ error: 'Unsupported' })
  expect(await exploreRepository(options)).toMatchObject({ files: [], skipped: 14 })
  expect(options.listFolder).toHaveBeenCalledTimes(1)
  expect(options.previewFile).toHaveBeenCalledTimes(3)
})

test('counts escaped JSON characters and reserves slots for manual attachments', async () => {
  const options = fixture([file('README.md'), file('app.ts'), file('index.ts')])
  options.manual = Array.from({ length: 9 }, (_, i) => ({ source, path: i + '.ts' }))
  options.previewFile.mockResolvedValueOnce({ text: '"'.repeat(24000) })
  const result = await exploreRepository(options)
  expect(result).toMatchObject({ files: [{ path: 'app.ts' }], limited: true, skipped: 2 })
  expect(options.previewFile).toHaveBeenCalledTimes(2)
})

test('refuses unapproved sources and discards in-flight reads on cancellation', async () => {
  const options = fixture([file('README.md'), file('main.py')])
  expect(await exploreRepository({ ...options, savedPaths: [] })).toHaveProperty('error')
  expect(options.listFolder).not.toHaveBeenCalled()
  options.previewFile.mockImplementation(async () => {
    options.active = () => false
    return { text: 'late reply' }
  })
  const result = await exploreRepository({ ...options, active: () => options.active() })
  expect(result).toEqual({ error: expect.stringContaining('cancelled') })
  expect(options.previewFile).toHaveBeenCalledTimes(1)
})

test('limits traversal and candidate previews even if every file fails', async () => {
  const options = fixture([directory('more'), file('main.py')])
  options.previewFile.mockResolvedValue({ error: 'Too large' })
  expect(await exploreRepository(options)).toMatchObject({ files: [], limited: true, folders: 80 })
  expect(options.previewFile).toHaveBeenCalledTimes(32)
})
