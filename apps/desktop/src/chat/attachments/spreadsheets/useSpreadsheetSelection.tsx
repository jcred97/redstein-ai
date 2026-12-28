import { useState, type ComponentProps } from 'react'
import type { AttachmentInfo, SheetDraft } from '../../../bridge/attachments'
import type { Workbook } from './types'
import { SpreadsheetDialog } from './SpreadsheetDialog'

export type SelectRange = (file: AttachmentInfo, workbook: Workbook, signal: AbortSignal) => Promise<SheetDraft | null>

export function useSpreadsheetSelection() {
  const [pending, setPending] = useState<ComponentProps<typeof SpreadsheetDialog> | null>(null)

  const selectRange: SelectRange = (file, workbook, signal) => new Promise(resolve => {
    function finish(result: SheetDraft | null) {
      signal.removeEventListener('abort', cancel)
      setPending(null)
      resolve(result)
    }
    function cancel() { finish(null) }
    signal.throwIfAborted()
    signal.addEventListener('abort', cancel, { once: true })
    setPending({
      file, workbook, onCancel: cancel,
      onSelect: (selection, preview) => finish({ ...file, selection, preview }),
    })
  })

  return {
    selectRange,
    dialog: pending && <SpreadsheetDialog key={pending.file.name} {...pending} />,
  }
}
