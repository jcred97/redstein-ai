import { crc32, deflateSync } from 'node:zlib'
import { randomBytes } from 'node:crypto'

function chunk(type, bytes) {
  const data = Buffer.alloc(bytes.length + 12)
  data.writeUInt32BE(bytes.length)
  data.write(type, 4)
  bytes.copy(data, 8)
  data.writeUInt32BE(crc32(data.subarray(4, -4)), data.length - 4)
  return data
}

export function png(metadata = false, size = 512, noisy = false) {
  const header = Buffer.from('00000000000000000802000000', 'hex')
  header.writeUInt32BE(size, 0)
  header.writeUInt32BE(size, 4)
  const stride = size * 3 + 1
  const pixels = noisy ? randomBytes(stride * size) : Buffer.alloc(stride * size)
  for (let row = 0; row < size; row++) pixels[row * stride] = 0
  return Buffer.concat([
    Buffer.from('89504e470d0a1a0a', 'hex'),
    chunk('IHDR', header),
    ...(metadata ? [chunk('tEXt', Buffer.from('prompt\0private workflow'))] : []),
    chunk('IDAT', deflateSync(pixels)),
    chunk('IEND', Buffer.alloc(0)),
  ])
}
