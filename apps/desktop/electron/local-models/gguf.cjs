const fs = process.versions.electron ? require('original-fs').promises : require('node:fs/promises')
const { isAbsolute } = require('node:path')
const { TextDecoder } = require('node:util')

const maxHeader = 64 * 1024 * 1024
const scalarBytes = [1, 1, 2, 2, 4, 4, 4, 1, 0, 0, 8, 8, 8]
const stringType = 8
const arrayType = 9
const quantizations = {
  0: 'F32', 1: 'F16', 2: 'Q4_0', 3: 'Q4_1', 7: 'Q8_0', 8: 'Q5_0', 9: 'Q5_1',
  10: 'Q2_K', 11: 'Q3_K_S', 12: 'Q3_K_M', 13: 'Q3_K_L', 14: 'Q4_K_S', 15: 'Q4_K_M',
  16: 'Q5_K_S', 17: 'Q5_K_M', 18: 'Q6_K', 19: 'IQ2_XXS', 20: 'IQ2_XS', 21: 'Q2_K_S',
  22: 'IQ3_XS', 23: 'IQ3_XXS', 24: 'IQ1_S', 25: 'IQ4_NL', 26: 'IQ3_S', 27: 'IQ3_M',
  28: 'IQ2_S', 29: 'IQ2_M', 30: 'IQ4_XS', 31: 'IQ1_M', 32: 'BF16', 36: 'TQ1_0',
  37: 'TQ2_0', 38: 'MXFP4_MOE', 39: 'NVFP4', 40: 'Q1_0', 41: 'Q2_0', 42: 'F8_E4M3', 143: 'PTQ1_0',
}
const tensorBlocks = {
  0: [1, 4], 1: [1, 2], 2: [32, 18], 3: [32, 20], 6: [32, 22], 7: [32, 24],
  8: [32, 34], 9: [32, 36], 10: [256, 84], 11: [256, 110], 12: [256, 144], 13: [256, 176],
  14: [256, 210], 15: [256, 292], 16: [256, 66], 17: [256, 74], 18: [256, 98], 19: [256, 50],
  20: [32, 18], 21: [256, 110], 22: [256, 82], 23: [256, 136], 24: [1, 1], 25: [1, 2],
  26: [1, 4], 27: [1, 8], 28: [1, 8], 29: [256, 56], 30: [1, 2], 34: [256, 54],
  35: [256, 66], 39: [32, 17], 40: [64, 36], 41: [128, 18], 42: [64, 18], 43: [1, 1], 143: [128, 28],
}

function requireValid(condition) {
  if (!condition) throw new Error('Invalid or unsupported GGUF model.')
}

function headerReader(handle, size, signal) {
  const limit = Math.min(size, maxHeader)
  const decoder = new TextDecoder('utf-8', { fatal: true })
  const buffer = Buffer.allocUnsafe(64 * 1024)
  let position = 0
  let start = 0
  let end = 0

  function skip(length) {
    requireValid(length <= limit - position)
    position += length
  }

  async function take(length) {
    requireValid(length <= limit - position && length <= buffer.length)
    if (position + length > end) {
      start = end = position
      const capacity = Math.min(limit - start, buffer.length)
      while (end < position + length) {
        signal?.throwIfAborted()
        const used = end - start
        const { bytesRead } = await handle.read(buffer, used, capacity - used, end)
        requireValid(bytesRead > 0)
        end += bytesRead
      }
    }
    const offset = position - start
    position += length
    return buffer.subarray(offset, offset + length)
  }

  async function uint(width = 4) {
    const bytes = await take(width)
    if (width !== 8) return bytes.readUIntLE(0, width)
    const value = Number(bytes.readBigUInt64LE())
    requireValid(Number.isSafeInteger(value))
    return value
  }

  async function text(max) {
    const length = await uint(8)
    requireValid(length > 0 && length <= max)
    const value = decoder.decode(await take(length))
    requireValid(!/[\p{Cc}\p{Bidi_Control}]/u.test(value) && value.trim())
    return value
  }

  async function hasTemplate() {
    let length = await uint(8)
    requireValid(length <= limit - position)
    let present = false
    while (length) {
      const chunk = Math.min(buffer.length, length)
      const part = decoder.decode(await take(chunk), { stream: length > chunk })
      if (part.trim()) present = true
      length -= chunk
    }
    return present
  }

  async function skipValue(type) {
    const array = type === arrayType
    const element = array ? await uint() : type
    const count = array ? await uint(8) : 1
    requireValid(count <= 1_000_000)
    if (element === stringType) {
      for (let i = 0; i < count; i++) skip(await uint(8))
    } else {
      requireValid(scalarBytes[element])
      skip(scalarBytes[element] * count)
    }
  }

  return { uint, text, hasTemplate, skipValue, take, position: () => position }
}

async function readMetadata(reader, count) {
  const keys = new Set()
  const model = { hasChatTemplate: false }
  let alignment = 32
  for (let i = 0; i < count; i++) {
    const key = await reader.text(65535)
    requireValid(!keys.has(key) && !key.startsWith('adapter.') && !key.startsWith('clip.'))
    keys.add(key)
    const type = await reader.uint()
    if (key === 'general.architecture') {
      requireValid(type === stringType)
      model.architecture = await reader.text(64)
      requireValid(/^[a-z0-9_-]+$/.test(model.architecture) &&
        !/clip|bert|projector|adapter|embedding|^unknown$/.test(model.architecture))
    } else if (key === 'general.type') {
      requireValid(type === stringType && await reader.text(64) === 'model')
    } else if (key === 'general.name') {
      requireValid(type === stringType)
      model.name = (await reader.text(1024)).trim().slice(0, 256)
    } else if (key === 'general.file_type') {
      requireValid(type === 4)
      const label = quantizations[await reader.uint()]
      if (label) model.quantization = label
    } else if (key === 'general.alignment') {
      requireValid(type === 4)
      alignment = await reader.uint()
      requireValid(alignment > 0 && alignment <= 65536 && (alignment & (alignment - 1)) === 0)
    } else if (key === 'split.count' || key === 'split.no') {
      requireValid((type === 2 || type === 4) && await reader.uint(scalarBytes[type]) === (key === 'split.count' ? 1 : 0))
    } else if (key === 'tokenizer.chat_template') {
      requireValid(type === stringType)
      model.hasChatTemplate = await reader.hasTemplate()
    } else {
      await reader.skipValue(type)
    }
  }
  requireValid(model.architecture)
  return { model, alignment }
}

async function tensorDataSize(reader, count, alignment, onTensor) {
  const names = new Set()
  let end = 0
  for (let i = 0; i < count; i++) {
    const name = await reader.text(63)
    requireValid(!names.has(name) && !/\.lora_[ab]$/i.test(name))
    names.add(name)
    const dimensions = await reader.uint()
    requireValid(dimensions >= 1 && dimensions <= 4)
    const width = await reader.uint(8)
    let elements = width
    for (let d = 1; d < dimensions; d++) elements *= await reader.uint(8)
    const block = tensorBlocks[await reader.uint()]
    requireValid(block && elements > 0 && Number.isSafeInteger(elements))
    const [blockSize, bytes] = block
    const offset = await reader.uint(8)
    requireValid(width % blockSize === 0 && offset === Math.ceil(end / alignment) * alignment)
    end = offset + elements / blockSize * bytes
    requireValid(Number.isSafeInteger(end))
    onTensor?.(name, end - offset)
  }
  return end
}

async function inspectGguf(handle, size, { onTensor, signal } = {}) {
  requireValid(Number.isSafeInteger(size) && size >= 24)
  const reader = headerReader(handle, size, signal)
  requireValid((await reader.take(4)).toString('latin1') === 'GGUF' && [2, 3].includes(await reader.uint()))
  const tensors = await reader.uint(8)
  const fields = await reader.uint(8)
  requireValid(tensors > 0 && tensors <= 100_000 && fields > 0 && fields <= 4096)
  const { model, alignment } = await readMetadata(reader, fields)
  const bytes = await tensorDataSize(reader, tensors, alignment, onTensor)
  requireValid(bytes <= size - Math.ceil(reader.position() / alignment) * alignment)
  return model
}

async function readLayerLayout(file, size, signal) {
  signal.throwIfAborted()
  requireValid(isAbsolute(file) && await fs.realpath(file) === file)
  const layers = []
  let embeddingBytes = 0
  let outputBytes = 0

  function onTensor(name, bytes) {
    if (name === 'token_embd.weight') embeddingBytes = bytes
    else if (name === 'output.weight') outputBytes = bytes
    else if (name.startsWith('blk.')) {
      const match = /^blk\.(0|[1-9]\d{0,3})\..+$/u.exec(name)
      requireValid(match && Number(match[1]) < 1024)
      const index = Number(match[1])
      layers[index] = (layers[index] ?? 0) + bytes
    }
  }

  const handle = await fs.open(file, 'r')
  try {
    const info = await handle.stat()
    requireValid(info.isFile() && info.size === size)
    await inspectGguf(handle, size, { onTensor, signal })
    signal.throwIfAborted()
    requireValid(embeddingBytes > 0 && layers.length >= 2 && !layers.includes(undefined))
    return { layers, embeddingBytes, outputBytes }
  } finally {
    await handle.close()
  }
}

module.exports = { inspectGguf, readLayerLayout }
