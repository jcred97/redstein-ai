import type { CSSProperties, ReactNode } from 'react'
import { PaneDivider, usePaneSize, usePaneWidth } from '../../shared/ui/PaneDivider'

type ChatPanesProps = {
  active: boolean
  sidebarOpen: boolean
  canvasOpen: boolean
  children: ReactNode
}

export function ChatPanes({ active, sidebarOpen, canvasOpen, children }: ChatPanesProps) {
  const { pane, viewport, layout } = usePaneSize(active)
  const docked = canvasOpen && viewport >= 980
  const showHistory = sidebarOpen && viewport > 720 && (!canvasOpen || docked)
  const historyDefault = docked ? Math.min(270, viewport * .18) : Math.min(280, viewport * .19)
  const canvasDefault = showHistory ? Math.min(640, viewport * .38) : Math.min(680, viewport * .45)
  const available = layout - 400
  const canvas = usePaneWidth('redstein.chat.canvasWidth', Math.round(canvasDefault), 390,
    available - (showHistory ? 190 : 0), 680)
  const history = usePaneWidth('redstein.chat.sidebarWidth', Math.round(historyDefault), 190,
    available - (docked ? canvas.width : 0))

  return (
    <div ref={pane} className="chat-layout" hidden={!active}
      style={{ '--history-width': history.width + 'px', '--canvas-width': canvas.width + 'px' } as CSSProperties}>
      {active && showHistory && <PaneDivider pane={history} label="Resize chat sidebar" controls="chat-history" />}
      {children}
      {active && docked && <PaneDivider pane={canvas} right label="Resize Canvas" controls="chat-canvas" />}
    </div>
  )
}
