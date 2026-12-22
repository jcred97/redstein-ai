import { expect, test, vi } from 'vitest'
import { createRepositoryTools, repositoryTools } from '../electron/ipc/repository-tools.cjs'

const root = { source: 2, path: '' }
const file = { source: 2, path: 'src/index.ts' }
const query = { ...root, query: 'a.b' }

function setup() {
  const options = {
    sources: [null, 'D:\\app'],
    active: vi.fn(() => true),
    verify: vi.fn(async () => {}),
    listFolder: vi.fn(async (_, path) => ({ entries: path
      ? [{ name: 'index.ts', kind: 'file' }, { name: 'password.ts', kind: 'file' }]
      : [{ name: 'src', kind: 'directory' }, { name: '.env', kind: 'file' }] })),
    previewFile: vi.fn(async () => ({ text: 'aaa\r\na.b\r\naXb\r\nA.B' })),
  }
  return { ...options, execute: createRepositoryTools(options) }
}

test('the dispatcher lists, searches literally and reads the requested matching lines', async () => {
  const { execute, listFolder, previewFile, verify } = setup()
  expect(repositoryTools.map(tool => tool.name)).toEqual(['list_directory', 'read_file', 'search_code'])
  expect(await execute('list_directory', root)).toEqual({ entries: [{ name: 'src', kind: 'directory' }], limited: false })
  expect(previewFile).not.toHaveBeenCalled()
  expect(await execute('search_code', query)).toEqual({
    matches: [{ path: file.path, line: 2, text: 'a.b' }], limited: false,
  })
  expect(listFolder).toHaveBeenLastCalledWith('D:\\app', 'src', 3998)
  expect(previewFile).toHaveBeenCalledTimes(1)
  expect(await execute('read_file', { ...file, startLine: 2, endLine: 3 })).toEqual({
    path: file.path, text: 'a.b\naXb', startLine: 2, endLine: 3, limited: false,
  })
  expect(verify).toHaveBeenCalledTimes(6)
})

test('invalid paths, hidden ancestors, unapproved sources and extra arguments fail before IO', async () => {
  const { execute, listFolder, previewFile } = setup()
  for (const path of ['.git/a.ts', 'src//a.ts', '../outside.ts', 'src\\a.ts', '/root.ts', 'C:/a.ts', 'secrets.ts']) {
    expect(await execute('read_file', { ...file, path })).toHaveProperty('error')
  }
  for (const [name, args] of [
    ['run_command', root], ['write_file', file], ['read_file', { ...file, source: 1 }],
    ['read_file', { ...file, startLine: 2, endLine: 1 }], ['read_file', { ...file, startLine: 0 }],
    ['list_directory', { ...root, source: '2' }], ['list_directory', { ...root, extra: true }],
    ['search_code', { ...query, query: ' ' }], ['search_code', { ...query, query: 'x'.repeat(129) }],
  ]) expect(await execute(name, args)).toHaveProperty('error')
  expect(listFolder).not.toHaveBeenCalled()
  expect(previewFile).not.toHaveBeenCalled()
})

test('redacts internal failures and skips entire files containing likely secrets', async () => {
  const { execute, previewFile } = setup()
  previewFile.mockResolvedValue({ text: 'a.b\npassword = "private-example"' })
  expect(await execute('search_code', query)).toMatchObject({ matches: [] })
  expect(await execute('read_file', { ...file, endLine: 1 })).toHaveProperty('error')
  previewFile.mockRejectedValue(new Error('D:\\app'))
  expect(JSON.stringify(await execute('read_file', file))).not.toContain('app')
})

test('search skips inaccessible children, reports incomplete results and rejects unavailable roots', async () => {
  const { execute, listFolder } = setup()
  listFolder.mockResolvedValueOnce({ entries: ['denied', 'src'].map(name => ({ name, kind: 'directory' })) })
    .mockRejectedValueOnce(new Error('Access denied'))
  expect(await execute('search_code', query)).toEqual({
    matches: [{ path: file.path, line: 2, text: 'a.b' }], limited: true,
  })
  listFolder.mockResolvedValueOnce({ error: 'Access denied' })
  expect(await execute('search_code', query)).toHaveProperty('error')
})

test('rechecks access before delivery, discards cancelled work and stops the next read', async () => {
  const { execute, verify, active, listFolder, previewFile } = setup()
  verify.mockResolvedValueOnce(undefined).mockRejectedValueOnce(new Error())
  expect(await execute('read_file', file)).toEqual({ error: expect.any(String) })
  listFolder.mockImplementationOnce(async () => {
    active.mockReturnValue(false)
    return { entries: [{ name: 'sample.ts', kind: 'file' }] }
  })
  expect(await execute('search_code', query)).toEqual({ error: expect.any(String) })
  expect(previewFile).toHaveBeenCalledTimes(1)
})

test('caps listings, line ranges, long lines, search results and total response size', async () => {
  const { execute, listFolder, previewFile } = setup()
  listFolder.mockResolvedValueOnce({ entries: Array(200).fill({ name: 'x.ts', kind: 'file' }) })
  const listing = await execute('list_directory', root)
  expect(listing.entries).toHaveLength(150)
  expect(listing.limited).toBe(true)
  previewFile.mockResolvedValue({ text: 'a.b\n'.repeat(300) })
  expect(await execute('read_file', file)).toMatchObject({ endLine: 200, limited: true })
  const result = await execute('search_code', query)
  expect(result.matches).toHaveLength(30)
  expect(result.limited).toBe(true)
  previewFile.mockResolvedValue({ text: 'a'.repeat(15000) })
  const excerpt = await execute('read_file', file)
  expect(excerpt.text).toHaveLength(12000)
  expect(excerpt.limited).toBe(true)
  await execute('read_file', file)
  await execute('read_file', file)
  expect(await execute('read_file', file)).toHaveProperty('error')
})

test('limits calls and time within one turn', async () => {
  const { execute, listFolder } = setup()
  for (let i = 0; i < 20; i++) await execute('list_directory', root)
  expect(await execute('list_directory', root)).toHaveProperty('error')
  expect(listFolder).toHaveBeenCalledTimes(20)
  const next = setup()
  const now = vi.spyOn(Date, 'now').mockReturnValue(Date.now() + 61000)
  try {
    expect(await next.execute('read_file', file)).toHaveProperty('error')
    expect(next.previewFile).not.toHaveBeenCalled()
  } finally {
    now.mockRestore()
  }
})
