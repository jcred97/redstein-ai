import type { Attachment } from '../../bridge/attachments'
import type { ChatSaveOptions, Exchange } from '../../bridge/chat'

type Turn = Exchange & ChatSaveOptions & { chatId: string; model: string }
export type CompletedTurn = Turn & { stage: 'completed'; files?: never }
export type SavedTurn = CompletedTurn | (Turn & {
  stage: 'question'
  connection: 'openai-api'
  reply: ''
  files?: Attachment[]
  workspace?: never
  mode?: never
  replyImage?: never
})

export function saveDesktopTurn(turn: SavedTurn & { projectId?: string }) {
  const { connection, workspace, mode, effort, previousTurnId, accountKey, replyImage } = turn
  const options: ChatSaveOptions = {
    connection,
    ...(workspace && { workspace }),
    ...(mode && { mode }),
    ...(effort && { effort }),
    ...(previousTurnId && { previousTurnId }),
    ...(accountKey && { accountKey }),
    ...(replyImage && connection === 'openai-api' && { replyImage: true }),
  }
  const plainAPI = connection === 'openai-api' && !workspace && !mode && !effort && !previousTurnId && !accountKey && !replyImage
  return window.desktopChats.save(
    turn.chatId, turn.id, turn.question, turn.reply, turn.model, turn.files, turn.projectId,
    plainAPI ? undefined : options,
  )
}
