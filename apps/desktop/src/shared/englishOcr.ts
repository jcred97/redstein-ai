import type { PSM, Worker } from 'tesseract.js'
import workerPath from 'tesseract.js/dist/worker.min.js?url'
import corePath from 'tesseract.js-core/tesseract-core-simd-lstm.wasm.js?url'
import english from '@tesseract.js-data/eng/4.0.0_best_int/eng.traineddata.gz?url'

const unreadable = 'Could not read this image. Crop around the printed text and try again.'

export async function withEnglishOcr<T>(
  signal: AbortSignal,
  read: (worker: Worker, reading: AbortSignal, modes: typeof PSM) => Promise<T>,
): Promise<T> {
  signal.throwIfAborted()
  const controller = new AbortController()
  let worker: Worker | undefined
  const cancel = () => controller.abort(signal.reason)
  signal.addEventListener('abort', cancel, { once: true })
  const timer = window.setTimeout(() => {
    controller.abort(new Error('Reading the image took too long. Try a smaller image.'))
  }, 45_000)
  const interrupted = new Promise<never>((_, reject) => {
    controller.signal.addEventListener('abort', () => reject(controller.signal.reason), { once: true })
  })

  async function recognize() {
    const { default: ocr } = await import('tesseract.js')
    controller.signal.throwIfAborted()
    const langPath = new URL('.', new URL(english, document.baseURI)).href
    const initialized = await ocr.createWorker('eng', ocr.OEM.LSTM_ONLY, {
      workerPath, corePath, langPath, workerBlobURL: false, cacheMethod: 'none',
      errorHandler: () => controller.abort(new Error(unreadable)),
    })
    if (controller.signal.aborted) {
      await initialized.terminate()
      throw controller.signal.reason
    }
    worker = initialized
    return read(worker, controller.signal, ocr.PSM)
  }

  try {
    return await Promise.race([interrupted, recognize()])
  } catch {
    controller.signal.throwIfAborted()
    throw new Error(unreadable)
  } finally {
    window.clearTimeout(timer)
    signal.removeEventListener('abort', cancel)
    await worker?.terminate()
  }
}
