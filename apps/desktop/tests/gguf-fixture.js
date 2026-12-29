export function uint(value, bytes = 4) {
  const buffer = Buffer.alloc(bytes)
  if (bytes === 8) buffer.writeBigUInt64LE(BigInt(value))
  else buffer.writeUIntLE(value, 0, bytes)
  return buffer
}

export function string(value) {
  const bytes = Buffer.from(value)
  return Buffer.concat([uint(bytes.length, 8), bytes])
}

export function entry(key, type, data) {
  return Buffer.concat([string(key), uint(type), data])
}

export function ggufFixture({
  version = 3, architecture = 'gemma4', name = 'Tiny Gemma', template = '{{ messages }}',
  fields = [], tensorName = 'token_embd.weight', width = 256, tensorType = 12, offset = 0,
} = {}) {
  const metadata = [
    entry('general.architecture', 8, string(architecture)),
    entry('general.name', 8, string(name)),
    entry('general.file_type', 4, uint(15)),
    ...fields,
  ]
  if (template !== null) metadata.push(entry('tokenizer.chat_template', 8, string(template)))
  const header = Buffer.concat([
    Buffer.from('GGUF'), uint(version), uint(1, 8), uint(metadata.length, 8), ...metadata,
    string(tensorName), uint(2), uint(width, 8), uint(2, 8), uint(tensorType), uint(offset, 8),
  ])
  return Buffer.concat([header, Buffer.alloc((32 - header.length % 32) % 32), Buffer.alloc(288)])
}

export function layerFixture(names) {
  const header = Buffer.concat([
    Buffer.from('GGUF'), uint(3), uint(names.length, 8), uint(1, 8),
    entry('general.architecture', 8, string('gemma4')),
    ...names.flatMap((name, i) => [
      string(name), uint(1), uint(32, 8), uint(name === 'output.weight' ? 6 : 2), uint(i * 32, 8),
    ]),
  ])
  return Buffer.concat([header, Buffer.alloc((32 - header.length % 32) % 32), Buffer.alloc(names.length * 32)])
}
