import { useEffect, useState } from 'react'
import { ImageSetupWizard } from './ImageSetupWizard'
import { useImageManager } from './useImageManager'

const complete = 'redstein.imageSetupComplete'
const checkpoint = 'redstein.localImageCheckpoint'

export function FirstLaunchSetup() {
  const images = window.localImages
  const [eligible] = useState(() => !localStorage.getItem(complete) && !localStorage.getItem(checkpoint))
  useEffect(() => {
    if (!eligible && localStorage.getItem(checkpoint)) localStorage.setItem(complete, '1')
  }, [eligible])
  if (!eligible || !images?.managerStatus) return null
  return <Setup images={images} />
}

function Setup({ images }: { images: NonNullable<Window['localImages']> }) {
  const [dismissed, setDismissed] = useState(false)
  const { state, busy, error, run } = useImageManager(images)
  const existing = state?.external || (state?.installed.comfy && !state.restartRequired)

  useEffect(() => {
    if (existing) {
      localStorage.setItem(complete, '1')
    } else if (state?.restartRequired && !state.active && !state.error) {
      const name = state.installed.sdxl ? 'sd_xl_base_1.0.safetensors'
        : state.installed.sd15 ? 'v1-5-pruned-emaonly.safetensors' : ''
      if (name) {
        localStorage.setItem(checkpoint, name)
        window.dispatchEvent(new Event('local-image-settings'))
      }
      localStorage.setItem(complete, '1')
    }
  }, [existing, state])

  if (!state || existing || dismissed) return null
  return <ImageSetupWizard status={state} busy={busy} error={error}
    onInstall={target => void run(target)} onCancel={() => void run('cancel')}
    onDismiss={() => {
      localStorage.setItem(complete, '1')
      setDismissed(true)
    }} />
}
