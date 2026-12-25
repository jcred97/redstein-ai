import { useEffect, useState } from 'react'
import type { ImageManagerStatus, ImagePackage } from '../../bridge/window'

export function useImageManager(images: NonNullable<Window['localImages']>) {
  const [state, setState] = useState<ImageManagerStatus>()
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')

  useEffect(() => {
    let disposed = false
    let timer: ReturnType<typeof setTimeout>
    async function refresh() {
      try {
        const next = await images.managerStatus()
        if (disposed) return
        setState(next)
        if (next.active) timer = setTimeout(refresh, 750)
      } catch {
        if (!disposed) setError('Could not read installation status. Reopen Redstein to retry.')
      }
    }
    if (!busy) void refresh()
    return () => { disposed = true; clearTimeout(timer) }
  }, [images, busy, !!state?.active])

  async function run(target: ImagePackage | 'all' | 'cancel') {
    setBusy(true)
    setError('')
    try {
      if (target === 'cancel') {
        await images.cancelInstall()
        setState(await images.managerStatus())
      } else setState(await images.install(target))
    } catch {
      setError('Could not update the installation. Check the app folder and retry.')
    } finally {
      setBusy(false)
    }
  }

  return { state, busy, error, run }
}
