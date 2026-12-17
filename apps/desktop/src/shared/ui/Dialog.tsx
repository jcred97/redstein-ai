import { useLayoutEffect, useRef, type ReactNode, type RefObject } from 'react'
import './Dialog.css'
import './NameDialog.css'

type DialogProps = {
  className: string
  'aria-labelledby': string
  'aria-describedby'?: string
  dialogRef?: RefObject<HTMLDialogElement | null>
  initialFocus?: RefObject<HTMLInputElement | HTMLButtonElement | null>
  busy?: boolean
  onCancel: () => void
  children: ReactNode
}

export function Dialog({ className, dialogRef, initialFocus, busy, onCancel, children, ...labels }: DialogProps) {
  const localRef = useRef<HTMLDialogElement>(null)
  const dialog = dialogRef ?? localRef

  useLayoutEffect(() => {
    const modal = dialog.current!
    modal.showModal()
    const control = initialFocus?.current
    if (control instanceof HTMLInputElement) control.select()
    else control?.focus()
    return () => modal.close()
  }, [dialog, initialFocus])

  return (
    <dialog ref={dialog} className={`app-dialog ${className}`} {...labels}
      onCancel={event => {
        event.preventDefault()
        if (!busy) onCancel()
      }}>
      {children}
    </dialog>
  )
}
