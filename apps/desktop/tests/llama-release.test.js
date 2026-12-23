import { mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { expect, onTestFinished, test, vi } from 'vitest'
import hashes from '../electron/local-models/llama-files.json'
import { archives, checkLlamaBundle, notices, version } from '../scripts/llama-release.mjs'
import * as release from '../scripts/release-files.mjs'

function fixture() {
  const root = mkdtempSync(join(tmpdir(), 'redstein-llama-'))
  onTestFinished(() => rmSync(root, { recursive: true, force: true }))
  for (const { backend, members } of archives) {
    const dir = join(root, 'llama', backend)
    mkdirSync(dir, { recursive: true })
    for (const name of members) writeFileSync(join(dir, name), 'fixture')
  }
  for (const { name } of notices) writeFileSync(join(root, 'llama', name), 'fixture')
  return root
}

test('only pinned server files and notices ship, with CUDA isolated from CPU', () => {
  for (const asset of [...archives, ...notices]) {
    expect(new URL(asset.url).protocol).toBe('https:')
    expect(asset.sha256).toMatch(/^[a-f0-9]{64}$/)
  }
  for (const asset of archives) {
    expect(asset.url).toContain('/releases/download/' + version + '/')
    for (const name of asset.members) {
      expect(name).toMatch(/^(llama-server\.exe|[\w.-]+\.dll|LICENSE-LLVM-OpenMP)$/)
      expect(hashes[name]).toMatch(/^[a-f0-9]{64}$/)
    }
  }
  const cpu = archives.filter(a => a.backend === 'cpu').flatMap(a => a.members)
  const cuda = archives.filter(a => a.backend === 'cuda').flatMap(a => a.members)
  expect(cpu).toEqual(expect.arrayContaining(['llama-server.exe', 'llama-server-impl.dll', 'LICENSE-LLVM-OpenMP']))
  expect(cpu.join(' ')).not.toMatch(/cuda|cublas/i)
  expect(cuda).toEqual(expect.arrayContaining([...cpu, 'ggml-cuda.dll', 'cudart64_13.dll', 'cublas64_13.dll', 'cublasLt64_13.dll']))
})

test('checks every packaged hash and rejects missing or unexpected files', async () => {
  const root = fixture()
  await expect(checkLlamaBundle(root)).rejects.toThrow('SHA-256 mismatch')
  const verify = vi.spyOn(release, 'verify').mockResolvedValue(undefined)
  onTestFinished(() => verify.mockRestore())
  await checkLlamaBundle(root)
  for (const { backend, members } of archives) {
    for (const name of members) expect(verify).toHaveBeenCalledWith(join(root, 'llama', backend, name), hashes[name])
  }
  const extra = join(root, 'llama', 'cpu', 'private.gguf')
  writeFileSync(extra, 'fixture')
  await expect(checkLlamaBundle(root)).rejects.toThrow('Unexpected llama.cpp')
  rmSync(extra)
  rmSync(join(root, 'llama', 'cuda', 'ggml-cuda.dll'))
  await expect(checkLlamaBundle(root)).rejects.toThrow('Unexpected llama.cpp')
})

test('failed staging preserves the working bundle and removes temporary files', async () => {
  const root = fixture()
  await expect(release.stageBundle(root, 'llama', async (dir, staging) => {
    writeFileSync(join(dir, 'partial'), 'partial')
    await checkLlamaBundle(staging)
  })).rejects.toThrow('Unexpected llama.cpp')
  expect(readdirSync(root)).toEqual(['llama'])
  expect(readFileSync(join(root, 'llama', 'cpu', 'llama-server.exe'), 'utf8')).toBe('fixture')
})
