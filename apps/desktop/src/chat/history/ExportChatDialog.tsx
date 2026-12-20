import { ExportDialog } from '../../documents/ExportDialog'
import { exportChat } from './exportChat'

export type ExportTarget = Parameters<typeof exportChat>[0]

export function ExportChatDialog({ target, onClose }: { target: ExportTarget; onClose: () => void }) {
  return (
    <ExportDialog target={target} onExport={exportChat} onClose={onClose}
      heading={'chat' in target ? 'Export chat' : 'Export reply'}
      summary={'chat' in target
        ? `Save all messages from “${target.chat.title}” locally. Attachments are listed by name.`
        : 'Save only this reply to your device.'} />
  )
}
