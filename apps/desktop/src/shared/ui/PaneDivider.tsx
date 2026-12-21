import { useLayoutEffect, useRef, useState } from 'react'
import './PaneDivider.css'

export function usePaneSize(active: boolean) {
  const pane = useRef<HTMLDivElement>(null)
  const [size, setSize] = useState({ viewport: window.innerWidth, layout: window.innerWidth })
  useLayoutEffect(() => {
    if (!active) return
    function measure() {
      setSize({ viewport: window.innerWidth, layout: pane.current?.parentElement?.clientWidth || window.innerWidth })
    }
    measure()
    window.addEventListener('resize', measure)
    return () => window.removeEventListener('resize', measure)
  }, [active])
  return { pane, ...size }
}

export function usePaneWidth(preference: string, initial: number, minimum: number, available: number, maximum = 480) {
  const [preferred, setPreferred] = useState(() => {
    const saved = Number(localStorage.getItem(preference))
    return saved >= minimum && saved <= maximum ? saved : null
  })
  const limit = Math.max(minimum, Math.min(maximum, available))
  const width = Math.max(minimum, Math.min(preferred ?? initial, limit))
  function resize(value: number | null, save = true) {
    const next = value === null ? null : Math.max(minimum, Math.min(limit, Math.round(value)))
    setPreferred(next)
    if (!save) return
    if (next === null) localStorage.removeItem(preference)
    else localStorage.setItem(preference, String(next))
  }

  return { width, minimum, limit, resize }
}

export function PaneDivider({ pane, label, controls, right = false }: {
  pane: ReturnType<typeof usePaneWidth>
  label: string
  controls: string
  right?: boolean
}) {
  const drag = useRef<{ x: number; width: number } | null>(null)
  const { width, minimum, limit, resize } = pane
  const direction = right ? -1 : 1
  return (
    <div className={right ? 'pane-divider pane-divider-right' : 'pane-divider'}
      role="separator" tabIndex={0} aria-orientation="vertical"
      aria-label={label}
      aria-controls={controls}
      aria-valuemin={minimum} aria-valuemax={limit} aria-valuenow={width} aria-valuetext={width + ' pixels'}
      title="Drag to resize. Double-click to reset."
      onPointerDown={event => {
        if (event.button !== 0 || !event.isPrimary) return
        event.currentTarget.setPointerCapture?.(event.pointerId)
        drag.current = { x: event.clientX, width }
      }}
      onPointerMove={event => {
        if (!drag.current || !event.currentTarget.hasPointerCapture(event.pointerId)) return
        resize(drag.current.width + direction * (event.clientX - drag.current.x), false)
      }}
      onPointerUp={event => {
        if (drag.current && event.isPrimary && event.clientX !== drag.current.x) {
          resize(drag.current.width + direction * (event.clientX - drag.current.x))
        }
      }}
      onLostPointerCapture={() => { drag.current = null }}
      onDoubleClick={() => resize(null)}
      onKeyDown={event => {
        const sizes: Record<string, number> = {
          ArrowLeft: width - 10 * direction, ArrowRight: width + 10 * direction, Home: minimum, End: limit,
        }
        if (!Object.hasOwn(sizes, event.key)) return
        event.preventDefault()
        resize(sizes[event.key])
      }} />
  )
}
