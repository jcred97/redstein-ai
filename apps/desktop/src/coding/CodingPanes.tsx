import type { CSSProperties, ReactNode } from 'react'
import { PaneDivider, usePaneSize, usePaneWidth } from '../shared/ui/PaneDivider'

const sidebarMinimum = 190
const filesMinimum = 250

export function CodingPanes({ active, sidebarOpen, filesOpen, sidebar, children, explorer }: {
  active: boolean
  sidebarOpen: boolean
  filesOpen: boolean
  sidebar: ReactNode
  children: ReactNode
  explorer: ReactNode
}) {
  const size = usePaneSize(active)
  const leftOpen = sidebarOpen && size.viewport > 720
  const overlay = size.viewport <= 960
  const available = size.layout - 400
  const files = usePaneWidth('redstein.coding.filesWidth', overlay ? 300 : Math.min(336, Math.round(size.viewport * .24)),
    filesMinimum, overlay ? size.layout - 20 : available - (leftOpen ? sidebarMinimum : 0))
  const left = usePaneWidth('redstein.coding.sidebarWidth', Math.min(280, Math.round(size.viewport * .19)),
    sidebarMinimum, available - (filesOpen && !overlay ? files.width : 0))
  return (
    <div className="coding-sidebar-pane" ref={size.pane}
      style={{ '--sidebar-width': left.width + 'px', '--files-width': files.width + 'px' } as CSSProperties}>
      {active && sidebar}
      {active && leftOpen && <PaneDivider pane={left} label="Resize Coding sidebar" controls="coding-sidebar" />}
      {children}
      {filesOpen && (!overlay || size.layout > filesMinimum + 20) && <PaneDivider pane={files} right label="Resize file explorer" controls="coding-file-explorer" />}
      {explorer}
    </div>
  )
}
