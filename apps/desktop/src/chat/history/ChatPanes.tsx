import type { CSSProperties, ReactNode } from 'react'
import { PaneDivider, usePaneSize, usePaneWidth } from '../../shared/ui/PaneDivider'

type ChatPanesProps = {
  active: boolean
  sidebarOpen: boolean
  children: ReactNode
}

export function ChatPanes({ active, sidebarOpen, children }: ChatPanesProps) {
  const { pane, viewport, layout } = usePaneSize(active)
  const showHistory = sidebarOpen && viewport > 720
  const historyDefault = Math.min(280, viewport * .19)
  const history = usePaneWidth('redstein.chat.sidebarWidth', Math.round(historyDefault), 190, layout - 400)

  return (
    <div ref={pane} className="chat-layout" hidden={!active}
      style={{ '--history-width': history.width + 'px' } as CSSProperties}>
      {active && showHistory && <PaneDivider pane={history} label="Resize chat sidebar" controls="chat-history" />}
      {children}
    </div>
  )
}
