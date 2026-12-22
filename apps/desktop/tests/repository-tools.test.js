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
  expect(listFolder).toHaveBeenLastCalledWith('D:\\app', 'src', 3998, expect.any(Function))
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
  for (let i = 0; i < 20; i++) expect(await execute('list_directory', root)).toHaveProperty('entries')
  expect(await execute('list_directory', root)).toMatchObject({ error: expect.any(String), limited: true })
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

test.each([-1, 0, 1])('accounts for errors and escaped text at the 48,000 character boundary (%i)', async extra => {
  const { execute, previewFile } = setup()
  const invalid = await execute('read_file', { ...file, source: 1 })
  expect(invalid).toHaveProperty('error')
  let remaining = 48000 - JSON.stringify(invalid).length
  previewFile.mockResolvedValue({ text: '"'.repeat(6000) })
  for (let i = 0; i < 3; i++) remaining -= JSON.stringify(await execute('read_file', file)).length
  const overhead = JSON.stringify({ path: file.path, startLine: 1, endLine: 1, text: '', limited: false }).length
  previewFile.mockResolvedValue({ text: 'x'.repeat(remaining - overhead + extra) })
  const result = await execute('read_file', file)
  if (extra > 0) {
    expect(result).toMatchObject({ error: expect.any(String), limited: true })
    expect(result).not.toHaveProperty('text')
  } else {
    expect(JSON.stringify(result)).toHaveLength(remaining + extra)
    if (extra < 0) expect(await execute('read_file', { ...file, source: 1 })).toBeNull()
    expect(await execute('read_file', file)).toBeNull()
    expect(previewFile).toHaveBeenCalledTimes(4)
  }
  expect(await setup().execute('read_file', file)).toHaveProperty('text')
})

test.each(['deadline', 'transport'])('%s invalidates a pending search and stops the next file', async reason => {
  const clock = vi.spyOn(Date, 'now').mockReturnValue(1000)
  try {
    const { execute, listFolder, previewFile } = setup()
    let connected = true
    clock.mockReturnValue(60999)
    listFolder.mockImplementationOnce(async (_, __, ___, isActive) => {
      expect(isActive()).toBe(true)
      return { entries: ['first.ts', 'second.ts'].map(name => ({ name, kind: 'file' })) }
    })
    previewFile.mockImplementationOnce(async () => {
      if (reason === 'deadline') clock.mockReturnValue(61000)
      else connected = false
      return { text: 'a.b private' }
    })
    const result = await execute('search_code', query, () => connected)
    expect(result).toHaveProperty('error')
    expect(result).not.toHaveProperty('matches')
    expect(previewFile).toHaveBeenCalledOnce()
    expect(previewFile.mock.calls[0][2]()).toBe(false)
    expect(await execute('read_file', file, () => connected)).toHaveProperty('error')
    expect(previewFile).toHaveBeenCalledOnce()
  } finally {
    clock.mockRestore()
  }
})
