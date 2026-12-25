import { crc32, deflateSync } from 'node:zlib'

function chunk(type, bytes) {
  const data = Buffer.alloc(bytes.length + 12)
  data.writeUInt32BE(bytes.length)
  data.write(type, 4)
  bytes.copy(data, 8)
  data.writeUInt32BE(crc32(data.subarray(4, -4)), data.length - 4)
  return data
}

export function png(metadata = false) {
  return Buffer.concat([
    Buffer.from('89504e470d0a1a0a', 'hex'),
    chunk('IHDR', Buffer.from('00000200000002000802000000', 'hex')),
    ...(metadata ? [chunk('tEXt', Buffer.from('prompt\0private workflow'))] : []),
    chunk('IDAT', deflateSync(Buffer.alloc((512 * 3 + 1) * 512))),
    chunk('IEND', Buffer.alloc(0)),
  ])
}
