import { mkdtemp, open, realpath, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { expect, onTestFinished, test, vi } from 'vitest'
import { inspectGguf, readLayerLayout } from '../electron/local-models/gguf.cjs'
import { entry, ggufFixture, layerFixture, string, uint } from './gguf-fixture'

function reader(buffer, chunk = buffer.length) {
  return {
    read: vi.fn(async (output, offset, length, position) => {
      const bytesRead = buffer.copy(output, offset, position, position + Math.min(chunk, length))
      return { bytesRead }
    }),
  }
}

test('reads a GGUF with positional reads and leaves the handle open at its starting position', async () => {
  const root = await mkdtemp(join(tmpdir(), 'redstein-gguf-'))
  try {
    const file = join(root, 'example.gguf')
    const buffer = ggufFixture()
    await writeFile(file, buffer)
    const handle = await open(file, 'r')
    try {
      expect(await inspectGguf(handle, buffer.length)).toEqual({
        name: 'Tiny Gemma', architecture: 'gemma4', quantization: 'Q4_K_M', hasChatTemplate: true,
      })
      const { buffer: magic } = await handle.read(Buffer.alloc(4), 0, 4, null)
      expect(magic.toString()).toBe('GGUF')
    } finally {
      await handle.close()
    }
  } finally {
    await rm(root, { recursive: true, force: true })
  }
})

test('supports version 2, short reads and missing chat templates', async () => {
  const buffer = ggufFixture({ version: 2, template: null, name: 'Café' })
  expect(await inspectGguf(reader(buffer, 3), buffer.length)).toMatchObject({
    name: 'Café', hasChatTemplate: false,
  })
})

test('checks long templates across UTF-8 boundaries without returning the template', async () => {
  const buffer = ggufFixture({ template: ' '.repeat(65535) + 'é{{ messages }}' })
  const result = await inspectGguf(reader(buffer), buffer.length)
  expect(result.hasChatTemplate).toBe(true)
  expect(JSON.stringify(result)).not.toContain('messages')
  const blank = ggufFixture({ template: ' \t\n' })
  expect((await inspectGguf(reader(blank), blank.length)).hasChatTemplate).toBe(false)
})

test('skips large vocabularies and numeric arrays with bounded reads', async () => {
  const count = 250000
  const tokens = Buffer.concat([uint(8), uint(count, 8), Buffer.alloc(count * 9, string('a'))])
  const scores = Buffer.concat([uint(6), uint(count, 8), Buffer.alloc(count * 4)])
  const buffer = ggufFixture({
    architecture: 'qwen35moe',
    fields: [entry('tokenizer.ggml.tokens', 9, tokens), entry('tokenizer.ggml.scores', 9, scores)],
  })
  const handle = reader(buffer)
  expect(await inspectGguf(handle, buffer.length)).toMatchObject({ architecture: 'qwen35moe', hasChatTemplate: true })
  expect(handle.read.mock.calls.length).toBeLessThan(50)
  expect(handle.read.mock.calls.every(([output]) => output.length <= 65536)).toBe(true)
})

test.each([
  ['version', { version: 1 }],
  ['missing architecture', { architecture: '' }],
  ['projector', { architecture: 'clip' }],
  ['control characters', { name: 'one\ntwo' }],
  ['adapter', { fields: [entry('general.type', 8, string('adapter'))] }],
  ['adapter tensor', { tensorName: 'blk.0.attn_q.weight.lora_a' }],
  ['split model', { fields: [entry('split.count', 2, uint(2, 2))] }],
  ['duplicate key', { fields: [entry('general.name', 8, string('other'))] }],
  ['invalid alignment', { fields: [entry('general.alignment', 4, uint(3))] }],
  ['unknown metadata', { fields: [entry('extra', 99, uint(0))] }],
  ['oversized array', { fields: [entry('extra', 9, Buffer.concat([uint(8), uint(1000001, 8)]))] }],
  ['oversized string', { fields: [entry('extra', 8, uint(2 ** 30, 8))] }],
  ['unsupported tensor type', { tensorType: 33 }],
  ['invalid block size', { width: 255 }],
  ['oversized tensor', { width: 512 }],
  ['out-of-range offset', { offset: 4096 }],
])('rejects %s', async (_, options) => {
  const bytes = ggufFixture(options)
  await expect(inspectGguf(reader(bytes), bytes.length)).rejects.toThrow()
})

test('rejects invalid magic, truncated tensors, short files and unsafe counters', async () => {
  const bytes = ggufFixture()
  const short = bytes.subarray(0, bytes.length - 1)
  await expect(inspectGguf(reader(short), short.length)).rejects.toThrow()
  await expect(inspectGguf(reader(bytes.subarray(0, 10)), bytes.length)).rejects.toThrow()
  await expect(inspectGguf(reader(Buffer.alloc(24)), 24)).rejects.toThrow()
  for (const count of [0n, 100001n, 2n ** 63n]) {
    bytes.writeBigUInt64LE(count, 8)
    await expect(inspectGguf(reader(bytes), bytes.length)).rejects.toThrow()
  }
})

async function layoutFile(buffer) {
  const root = await mkdtemp(join(tmpdir(), 'redstein-layout-'))
  onTestFinished(() => rm(root, { recursive: true, force: true }))
  const file = join(root, 'weights.gguf')
  await writeFile(file, buffer)
  return realpath(file)
}

const embedding = 'token_embd.weight'
const first = 'blk.0.attn_q.weight'
const second = 'blk.1.attn_q.weight'
const signal = new AbortController().signal

test.each([false, true])('sums layer payloads without padding, separate output = %s', async separate => {
  const names = [embedding, second, first, 'output_norm.weight', 'blk.0.attn_k.weight']
  if (separate) names.push('output.weight')
  const buffer = layerFixture(names)
  const file = await layoutFile(buffer)
  expect(await readLayerLayout(file, buffer.length, signal)).toEqual({
    layers: [36, 18], embeddingBytes: 18, outputBytes: separate ? 22 : 0,
  })
})

test('accepts 1,024 contiguous layers and respects the GGUF tensor name limit', async () => {
  const names = [embedding, ...Array.from({ length: 1024 }, (_, i) => `blk.${i}.weight`)]
  const buffer = layerFixture(names)
  const file = await layoutFile(buffer)
  expect((await readLayerLayout(file, buffer.length, signal)).layers).toEqual(Array(1024).fill(18))
  const invalid = layerFixture([embedding, first, second, 'blk.0.' + 'x'.repeat(58)])
  await writeFile(file, invalid)
  await expect(readLayerLayout(file, invalid.length, signal)).rejects.toThrow(/GGUF/)
})

test.each([
  ['missing embedding', [first, second]],
  ['one layer', [embedding, first]],
  ['missing first layer', [embedding, second, 'blk.2.weight']],
  ['gap', [embedding, first, 'blk.2.weight']],
  ['large index', [embedding, first, second, 'blk.1024.weight']],
  ['unsafe index', [embedding, first, second, 'blk.9007199254740993.weight']],
  ['invalid index', [embedding, first, second, 'blk.-1.weight']],
])('rejects a split with %s while ordinary inspection still works', async (_, names) => {
  const buffer = layerFixture(names)
  const file = await layoutFile(buffer)
  expect(await inspectGguf(reader(buffer), buffer.length)).toEqual({ architecture: 'gemma4', hasChatTemplate: false })
  await expect(readLayerLayout(file, buffer.length, signal)).rejects.toThrow(/GGUF/)
})

test('refuses a changed size, invalid tensor data and cancellation during layout inspection', async () => {
  const buffer = layerFixture([embedding, first, second])
  const file = await layoutFile(buffer)
  await expect(readLayerLayout(file, buffer.length + 1, signal)).rejects.toThrow(/GGUF/)
  const controller = new AbortController()
  const reading = readLayerLayout(file, buffer.length, controller.signal)
  controller.abort()
  await expect(reading).rejects.toMatchObject({ name: 'AbortError' })
  const short = buffer.subarray(0, buffer.length - 15)
  await writeFile(file, short)
  await expect(readLayerLayout(file, short.length, signal)).rejects.toThrow(/GGUF/)
})
