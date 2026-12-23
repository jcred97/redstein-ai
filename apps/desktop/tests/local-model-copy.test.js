import { createHash, randomUUID } from 'node:crypto'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, renameSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { tmpdir } from 'node:os'
import { basename, dirname, join } from 'node:path'
import { expect, onTestFinished, test, vi } from 'vitest'
import { copyModel, CopyError } from '../electron/local-models/copy.cjs'
import { displayModel, fileStamp, inspectModel, readLibrary, saveLibrary } from '../electron/local-models/library.cjs'
import { ggufFixture } from './gguf-fixture'

async function fixture() {
  const directory = mkdtempSync(join(tmpdir(), 'redstein-copy-'))
  onTestFinished(() => rmSync(directory, { recursive: true, force: true }))
  const folder = join(directory, 'My models')
  const blobs = join(directory, 'ollama', 'blobs')
  mkdirSync(folder)
  mkdirSync(blobs, { recursive: true })
  const bytes = Buffer.concat([ggufFixture(), Buffer.alloc(1024 * 1024)])
  const sha256 = createHash('sha256').update(bytes).digest('hex')
  const path = join(blobs, 'sha256-' + sha256)
  writeFileSync(path, bytes)
  const controller = new AbortController()
  const { signal } = controller
  const model = await inspectModel(path, signal, sha256)
  const row = { ...model, id: randomUUID(), category: 'uncensored', name: '../aux:Test/Name' }
  await saveLibrary(directory, [row], signal)
  const commit = vi.fn(updated => saveLibrary(directory, [updated], signal))
  const progress = vi.fn()
  const copy = () => copyModel(row, folder, signal, progress, commit)
  return { directory, folder, bytes, row, controller, copy, signal, commit, progress }
}

test('copies verified weights independently, preserving identity, category and name after restart', async () => {
  const { directory, folder, bytes, row, copy, commit, progress } = await fixture()
  const updated = await copy()
  expect(commit).toHaveBeenCalledExactlyOnceWith(updated)
  expect(updated).toEqual({ ...row, path: expect.any(String), stamp: expect.any(String) })
  expect(dirname(updated.path)).toBe(folder)
  expect(basename(updated.path)).toBe('redstein-aux-Test-Name-' + row.sha256.slice(0, 12) + '.gguf')
  expect(readFileSync(updated.path).equals(bytes)).toBe(true)
  expect(readFileSync(row.path).equals(bytes)).toBe(true)
  expect(await fileStamp(row.path)).toBe(row.stamp)
  expect(updated.stamp).not.toEqual(row.stamp)
  expect(progress.mock.calls.flat()).toEqual([0, 49, 50, 99, 100])
  rmSync(row.path)
  const [loaded] = await readLibrary(directory)
  expect(loaded).toEqual(updated)
  expect((await displayModel(loaded)).status).toBe('available')
})

test('rejects an occupied path, linked folder, local GGUF and the Ollama store without writing over anything', async () => {
  const { directory, folder, row, copy, commit, progress, signal } = await fixture()
  const updated = await copy()
  commit.mockClear()
  writeFileSync(updated.path, 'unrelated')
  await expect(copy()).rejects.toThrow(/already exists/)
  const link = join(directory, 'junction')
  symlinkSync(folder, link, 'junction')
  for (const target of [link, dirname(row.path), dirname(dirname(row.path)), 'relative']) {
    await expect(copyModel(row, target, signal, progress, commit)).rejects.toThrow(CopyError)
  }
  await expect(copyModel(updated, folder, signal, progress, commit)).rejects.toThrow(CopyError)
  expect(readFileSync(updated.path, 'utf8')).toBe('unrelated')
  expect(commit).not.toHaveBeenCalled()
})

test('checks available bytes before creating a destination', async () => {
  const { folder, copy, commit } = await fixture()
  const fs = createRequire(import.meta.url)('node:fs/promises')
  const space = vi.spyOn(fs, 'statfs').mockResolvedValueOnce({ bavail: 1n, bsize: 4096n })
  onTestFinished(() => space.mockRestore())
  await expect(copy()).rejects.toThrow(/free space/)
  expect(readdirSync(folder)).toEqual([])
  expect(commit).not.toHaveBeenCalled()
})

test.each([0, 49, 50, 99])('cancels at %i percent and removes only the incomplete copy', async percent => {
  const { directory, folder, row, controller, copy, progress, commit } = await fixture()
  const unrelated = join(folder, 'keep.gguf')
  writeFileSync(unrelated, 'keep')
  progress.mockImplementation(value => { if (value === percent) controller.abort() })
  await expect(copy()).rejects.toMatchObject({ name: 'AbortError' })
  expect(readdirSync(folder)).toEqual(['keep.gguf'])
  expect(await readLibrary(directory)).toEqual([row])
  expect(await fileStamp(row.path)).toBe(row.stamp)
  expect(commit).not.toHaveBeenCalled()
})

test('rejects source digest mismatch even with a matching file stamp', async () => {
  const { bytes, row, folder, copy, commit } = await fixture()
  bytes[0] ^= 1
  writeFileSync(row.path, bytes)
  await expect(copy()).rejects.toThrow(/changed/)
  row.stamp = await fileStamp(row.path)
  await expect(copy()).rejects.toThrow(/verification failed/)
  expect(commit).not.toHaveBeenCalled()
  expect(readdirSync(folder)).toEqual([])
})

test('independently verifies the destination before saving', async () => {
  const { bytes, folder, copy, progress, commit } = await fixture()
  progress.mockImplementation(value => {
    if (value === 50) {
      bytes[0] ^= 1
      writeFileSync(join(folder, readdirSync(folder)[0]), bytes)
    }
  })
  await expect(copy()).rejects.toThrow(/verification failed/)
  expect(commit).not.toHaveBeenCalled()
  expect(readdirSync(folder)).toEqual([])
})

test('a failed save rolls back the copy and hides paths', async () => {
  const { directory, folder, row, copy, commit } = await fixture()
  commit.mockRejectedValueOnce(new Error(directory))
  await expect(copy()).rejects.toThrow(/^Could not copy the model\./)
  expect(readdirSync(folder)).toEqual([])
  expect(await readLibrary(directory)).toEqual([row])
})

test('keeps a committed copy if its final progress listener disappears', async () => {
  const { directory, copy, progress } = await fixture()
  progress.mockImplementation(percent => {
    if (percent === 100) throw new Error('Renderer closed')
  })
  const updated = await copy()
  expect(await readLibrary(directory)).toEqual([updated])
  expect(await fileStamp(updated.path)).toBe(updated.stamp)
})

test('does not delete a substituted file on rollback', async () => {
  const { directory, folder, copy, commit } = await fixture()
  commit.mockImplementationOnce(async updated => {
    renameSync(updated.path, join(directory, 'moved'))
    writeFileSync(updated.path, 'unrelated')
    throw new CopyError('Save cancelled.')
  })
  await expect(copy()).rejects.toThrow('Save cancelled.')
  const path = join(folder, readdirSync(folder)[0])
  expect(existsSync(path)).toBe(true)
  expect(readFileSync(path, 'utf8')).toBe('unrelated')
})
