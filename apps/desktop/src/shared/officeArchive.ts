import { unzipSync, type Unzipped } from 'fflate'

const mib = 1024 * 1024
const compoundSignature = [0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1]
export class OfficeLimit extends Error {}
export class CompoundOfficeFile extends Error {}

export async function readOfficeParts(file: File, include: (name: string) => boolean, signal?: AbortSignal) {
  const bytes = await new Promise<Uint8Array>((resolve, reject) => {
    const reader = new FileReader()
    reader.onload = () => resolve(new Uint8Array(reader.result as ArrayBuffer))
    reader.onerror = () => reject(reader.error)
    reader.readAsArrayBuffer(file)
  })
  signal?.throwIfAborted()
  if (compoundSignature.every((byte, index) => bytes[index] === byte)) throw new CompoundOfficeFile()
  let total = 0
  let entries = 0
  const parts = new Set<string>()
  return unzipSync(bytes, {
    filter({ name, originalSize, size, compression }) {
      total += Math.max(size, originalSize)
      const needed = include(name)
      if (++entries > 2000 || total > 32 * mib || (needed && originalSize > 4 * mib)) {
        throw new OfficeLimit('This Office file is too large to preview after decompression.')
      }
      if (needed) {
        if (parts.has(name) || (compression === 0 && originalSize !== size)) throw new Error()
        parts.add(name)
      }
      return needed
    },
  })
}

export function xml(files: Unzipped, name: string, root: string) {
  if (!files[name]) throw new Error()
  const source = new TextDecoder('utf-8', { fatal: true }).decode(files[name])
  if (/<!DOCTYPE/i.test(source)) throw new Error()
  const document = new DOMParser().parseFromString(source, 'application/xml')
  if (document.documentElement.localName !== root || document.querySelector('parsererror')) throw new Error()
  return document
}
