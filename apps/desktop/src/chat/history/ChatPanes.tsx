import type { CSSProperties, ReactNode } from 'react'
import { PaneDivider, usePaneSize, usePaneWidth } from '../../shared/ui/PaneDivider'
import type { HistoryLayout } from './ChatHistory'

type ChatPanesProps = {
  active: boolean
  sidebarOpen: boolean
  canvasOpen: boolean
  imageOpen?: boolean
  renderHistory: (layout: HistoryLayout) => ReactNode
  children: ReactNode
}

export function ChatPanes({ active, sidebarOpen, canvasOpen, imageOpen, renderHistory, children }: ChatPanesProps) {
  const { pane, viewport, layout } = usePaneSize(active)
  const docked = canvasOpen && viewport >= 980
  let historyLayout: HistoryLayout = 'hidden'
  if (!canvasOpen || docked) {
    if (viewport <= 720) historyLayout = 'compact'
    else if (sidebarOpen) historyLayout = 'sidebar'
  }
  const showSidebar = historyLayout === 'sidebar'
  const historyDefault = docked ? Math.min(270, viewport * .18) : Math.min(280, viewport * .19)
  const canvasDefault = showSidebar ? Math.min(640, viewport * .38) : Math.min(680, viewport * .45)
  const available = layout - 400
  const canvas = usePaneWidth('redstein.chat.canvasWidth', Math.round(canvasDefault), 390,
    available - (showSidebar ? 190 : 0), 680)
  const image = usePaneWidth('redstein.chat.imageWidth', Math.round(layout * .62), 390,
    available - (showSidebar ? 190 : 0), 2400)
  const right = imageOpen ? image : canvas
  const history = usePaneWidth('redstein.chat.sidebarWidth', Math.round(historyDefault), 190,
    available - (docked ? right.width : 0))

  return (
    <div ref={pane} className="chat-layout" hidden={!active}
      style={{ '--history-width': history.width + 'px', '--canvas-width': right.width + 'px' } as CSSProperties}>
      {active && showSidebar && <PaneDivider pane={history} label="Resize chat sidebar" controls="chat-history" />}
      {active && renderHistory(historyLayout)}
      {children}
      {active && docked && <PaneDivider pane={right} right label="Resize Canvas" controls="chat-canvas" />}
    </div>
  )
}
