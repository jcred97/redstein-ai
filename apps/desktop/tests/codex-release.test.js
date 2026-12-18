import { createHash } from 'node:crypto'
import { mkdtempSync, readdirSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { expect, onTestFinished, test, vi } from 'vitest'
import { archive, checkBundle, notices, verifiedFile, version } from '../scripts/codex-release.mjs'

function fixture() {
  const root = mkdtempSync(join(tmpdir(), 'redstein-release-'))
  onTestFinished(() => rmSync(root, { recursive: true, force: true }))
  const asset = {
    name: 'fixture', url: 'https://example.invalid/fixture',
    sha256: createHash('sha256').update('verified').digest('hex'),
  }
  const fetch = vi.fn()
  vi.stubGlobal('fetch', fetch)
  return { root, asset, fetch }
}

test('Codex downloads and notices have fixed HTTPS sources and SHA-256 pins', () => {
  expect(archive.url).toContain('/rust-v' + version + '/')
  for (const asset of [archive, ...notices]) {
    expect(new URL(asset.url).protocol).toBe('https:')
    expect(asset.sha256).toMatch(/^[a-f0-9]{64}$/)
  }
})

test('rechecks cached inputs offline and rejects a modified cache entry', async () => {
  const { root, asset, fetch } = fixture()
  fetch.mockResolvedValueOnce(new Response('verified'))
  const path = await verifiedFile(root, asset)
  expect(await verifiedFile(root, asset)).toBe(path)
  writeFileSync(path, 'changed')
  await expect(verifiedFile(root, asset)).rejects.toThrow('SHA-256 mismatch')
  expect(fetch).toHaveBeenCalledTimes(1)
})

test('failed and corrupt downloads leave no archive to extract', async () => {
  const { root, asset, fetch } = fixture()
  fetch.mockResolvedValueOnce(new Response('', { status: 404 })).mockResolvedValueOnce(new Response('wrong'))
  await expect(verifiedFile(root, asset)).rejects.toThrow('HTTP 404')
  await expect(verifiedFile(root, asset)).rejects.toThrow('SHA-256 mismatch')
  expect(readdirSync(root)).toEqual([])
  await expect(checkBundle(root)).rejects.toMatchObject({ code: 'ENOENT' })
})
