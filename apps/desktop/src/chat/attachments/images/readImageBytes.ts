export async function readImageBytes(file: Blob, signal?: AbortSignal) {
  signal?.throwIfAborted()
  const reader = new FileReader()
  const cancel = () => reader.abort()
  signal?.addEventListener('abort', cancel, { once: true })
  try {
    return await new Promise<ArrayBuffer>((resolve, reject) => {
      reader.onload = () => resolve(reader.result as ArrayBuffer)
      reader.onerror = reader.onabort = () => reject(reader.error)
      reader.readAsArrayBuffer(file)
    })
  } catch {
    signal?.throwIfAborted()
    throw new Error('Could not read the image. Select the file again.')
  } finally {
    signal?.removeEventListener('abort', cancel)
  }
}
