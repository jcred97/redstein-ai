import type { Worker as ReceiptWorker } from 'tesseract.js'
import workerPath from 'tesseract.js/dist/worker.min.js?url'
import corePath from 'tesseract.js-core/tesseract-core-simd-lstm.wasm.js?url'
import english from '@tesseract.js-data/eng/4.0.0_best_int/eng.traineddata.gz?url'

type ReceiptText = { text: string; shopFooter?: string }

export async function readReceiptText(
  image: Blob, { width, height }: { width: number; height: number }, signal: AbortSignal,
): Promise<ReceiptText> {
  signal.throwIfAborted()
  const controller = new AbortController()
  let worker: ReceiptWorker | undefined
  let primary: ReceiptText | undefined
  const cancel = () => controller.abort(signal.reason)
  signal.addEventListener('abort', cancel, { once: true })
  const timer = window.setTimeout(() => {
    controller.abort(new Error('Reading the receipt took too long. Try a smaller image.'))
  }, 45_000)
  const interrupted = new Promise<never>((_, reject) => {
    controller.signal.addEventListener('abort', () => reject(controller.signal.reason), { once: true })
  })

  async function recognize(): Promise<ReceiptText> {
    const { default: ocr } = await import('tesseract.js')
    controller.signal.throwIfAborted()
    const langPath = new URL('.', new URL(english, document.baseURI)).href
    const initialized = await ocr.createWorker('eng', ocr.OEM.LSTM_ONLY, {
      workerPath, corePath, langPath, workerBlobURL: false, cacheMethod: 'none',
      errorHandler: () => controller.abort(new Error('The receipt reader could not process this image.')),
    })
    if (controller.signal.aborted) {
      await initialized.terminate()
      throw controller.signal.reason
    }
    worker = initialized
    const { data: result } = await worker.recognize(image, {}, { text: true, blocks: true })
    primary = { text: result.text }
    if (!/\border total\b/i.test(result.text) || !/\bmerchandise subtotal\b/i.test(result.text)) return primary

    const shop = result.blocks?.flatMap(block => block.paragraphs.flatMap(paragraph => paragraph.lines))
      .find(line => /\bview shop\b/i.test(line.text))
    if (!shop) return primary
    const { y0, y1 } = shop.bbox
    const top = Math.max(0, y0 - (y1 - y0))
    if (top >= height) return primary
    await worker.setParameters({ tessedit_pageseg_mode: ocr.PSM.SPARSE_TEXT })
    controller.signal.throwIfAborted()
    const footer = await worker.recognize(image, { rectangle: { left: 0, top, width, height: height - top } })
    return { ...primary, shopFooter: footer.data.text }
  }

  try {
    return await Promise.race([interrupted, recognize()])
  } catch (error) {
    if (primary && !signal.aborted) return primary
    throw error
  } finally {
    window.clearTimeout(timer)
    signal.removeEventListener('abort', cancel)
    await worker?.terminate()
  }
}
