import { withEnglishOcr } from '../../shared/englishOcr'

type ReceiptText = { text: string; shopFooter?: string }

export async function readReceiptText(
  image: Blob, { width, height }: { width: number; height: number }, signal: AbortSignal,
): Promise<ReceiptText> {
  let primary: ReceiptText | undefined
  try {
    return await withEnglishOcr(signal, async (worker, reading, modes) => {
      const { data: result } = await worker.recognize(image, {}, { text: true, blocks: true })
      reading.throwIfAborted()
      primary = { text: result.text }
      if (!/\border total\b/i.test(result.text) || !/\bmerchandise subtotal\b/i.test(result.text)) return primary

      const shop = result.blocks?.flatMap(block => block.paragraphs.flatMap(paragraph => paragraph.lines))
        .find(line => /\bview shop\b/i.test(line.text))
      if (!shop) return primary
      const { y0, y1 } = shop.bbox
      const top = Math.max(0, y0 - (y1 - y0))
      if (top >= height) return primary
      await worker.setParameters({ tessedit_pageseg_mode: modes.SPARSE_TEXT })
      reading.throwIfAborted()
      const footer = await worker.recognize(image, { rectangle: { left: 0, top, width, height: height - top } })
      return { ...primary, shopFooter: footer.data.text }
    })
  } catch (error) {
    if (primary && !signal.aborted) return primary
    throw error
  }
}
