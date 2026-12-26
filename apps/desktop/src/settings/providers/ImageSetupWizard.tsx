import { useState } from 'react'
import type { ImageManagerStatus, ImagePackage } from '../../bridge/window'
import { Dialog } from '../../shared/ui/Dialog'
import './ImageSetupWizard.css'

type Props = {
  status: ImageManagerStatus
  onInstall: (target: ImagePackage | 'all') => void
  onDismiss: () => void
  onCancel: () => void
  busy: boolean
  error: string
}

const choices = [
  ['sdxl', 'SDXL Base 1.0', '1024 × 1024 · More detail'],
  ['sd15', 'Stable Diffusion 1.5', '512 × 512 · Lower GPU memory use'],
  ['comfy', 'ComfyUI only', 'Add image models later in Settings'],
] as const

function size(bytes: number) {
  return (bytes / 1e9).toFixed(2) + ' GB'
}

export function ImageSetupWizard({ status, onInstall, onDismiss, onCancel, busy, error }: Props) {
  const [selected, setSelected] = useState<ImagePackage[]>([])
  const { active, installed, downloadBytes } = status
  const finished = !active && status.restartRequired
  const model = installed.sdxl ? 'SDXL Base 1.0' : installed.sd15 ? 'Stable Diffusion 1.5' : ''
  const packages = new Set(selected)
  if (packages.size) packages.add('comfy')
  const total = [...packages].reduce((sum, id) => sum + (installed[id] ? 0 : downloadBytes[id]), 0)

  function toggle(id: ImagePackage) {
    setSelected(previous => {
      if (previous.includes(id)) return previous.filter(item => item !== id)
      if (id === 'comfy') return [id]
      return [...previous.filter(item => item !== 'comfy'), id]
    })
  }

  return (
    <Dialog className="image-setup" aria-labelledby="image-setup-title"
      busy={busy || !!active} onCancel={onDismiss}>
      <h2 id="image-setup-title">Set up local image generation</h2>
      {active ? <>
        <div role="status">{active.phase}…</div>
        <progress aria-label="Installation progress" max={active.total || 1}
          value={active.total ? active.received : undefined} />
        {active.total > 0 && <p>{size(active.received)} / {size(active.total)}</p>}
      </> : finished ? (
        <p role="status">Installation complete. Restart Redstein to start ComfyUI. {model
          ? `${model} will be selected automatically.`
          : 'Image generation stays off until you add a model in Settings.'}</p>
      ) : <>
        <p>Choose one or both models for your NVIDIA GPU. They share one ComfyUI download
          ({size(downloadBytes.comfy)}). Redstein verifies all files from GitHub and Hugging Face.</p>
        <div className="image-setup-choices">
          {choices.map(([id, name, detail]) => (
            <label key={id}>
              <input type="checkbox" aria-label={name} aria-describedby={'detail-' + id}
                checked={selected.includes(id)} disabled={busy || installed[id]} onChange={() => toggle(id)} />
              <span><strong>{name}</strong><small id={'detail-' + id}>{detail}</small></span>
              <span>{installed[id] ? 'Installed' : size(downloadBytes[id])}</span>
            </label>
          ))}
        </div>
        <div className="image-setup-total"><span>Download size</span><strong>{size(total)}</strong></div>
        <p>You can also install these later in Settings → AI connections → Local → Image tools.</p>
      </>}
      <div className="image-setup-folder">
        <strong>Installation folder</strong>
        <p>{status.directory}</p>
      </div>
      {(error || status.error) && <p role="alert">{error || status.error}</p>}
      <footer>
        {active ? <button disabled={busy} onClick={onCancel}>Cancel installation</button>
          : finished ? <button className="image-setup-primary" disabled={busy} onClick={onDismiss}>Done</button>
          : <>
            <button disabled={busy} onClick={onDismiss}>Skip for now</button>
            <button className="image-setup-primary" disabled={busy || !selected.length}
              onClick={() => onInstall(selected.length === 2 ? 'all' : selected[0])}>Install selected</button>
          </>}
      </footer>
    </Dialog>
  )
}
