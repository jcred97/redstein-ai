import { useImageManager } from './useImageManager'

const packages = [
  ['comfy', 'ComfyUI 0.50.0', 'Windows · NVIDIA'],
  ['sdxl', 'SDXL Base 1.0', '1024 × 1024'],
  ['sd15', 'Stable Diffusion 1.5', '512 × 512'],
] as const

function size(bytes: number) {
  return (bytes / 1e9).toFixed(2) + ' GB'
}

export function ImageModelManager({ images }: { images: NonNullable<Window['localImages']> }) {
  const { state, busy, error, run } = useImageManager(images)

  const active = state?.active
  const remaining = state && packages.reduce((sum, [id]) =>
    sum + (state.installed[id] ? 0 : state.downloadBytes[id]), 0)

  return (
    <div className="provider-row">
      <h2>Image model manager</h2>
      <p>Install from GitHub and Hugging Face. Redstein verifies each download before installing it.
        Each model includes ComfyUI if needed.</p>
      {state && <>
        <div className="provider-details">
          <strong>Installation folder</strong>
          <p className="image-output-path">{state.directory}</p>
          {state.external && !state.restartRequired && <p>Installing here switches Redstein to this folder after restart. Your manual installation stays in place.</p>}
        </div>
        {packages.map(([id, name, detail]) => (
          <div className="provider-row-main" key={id}>
            <div><strong>{name}</strong><p>{detail}</p></div>
            <span className="provider-status" data-state={state.installed[id] ? 'connected' : 'idle'}>
              {state.installed[id] ? 'Installed' : size(state.downloadBytes[id])}
            </span>
            <div className="provider-actions">
              {!state.installed[id] && <button type="button" disabled={busy || !!active}
                aria-label={'Install ' + name} onClick={() => void run(id)}>Install</button>}
            </div>
          </div>
        ))}
        {active ? <>
          <div role="status">{active.phase}… {active.total > 0 && size(active.received) + ' / ' + size(active.total)}</div>
          <progress aria-label="Installation progress" max={active.total || 1} value={active.total ? active.received : undefined} />
          <div className="provider-actions">
            <button type="button" disabled={busy} onClick={() => void run('cancel')}>Cancel installation</button>
          </div>
        </> : !!remaining && <div className="provider-actions">
          <button type="button" className="provider-save" disabled={busy} onClick={() => void run('all')}>
            Install all · {size(remaining)}
          </button>
        </div>}
        {state.restartRequired && <p role="status">Restart Redstein to start ComfyUI, then check the connection and select a checkpoint below.</p>}
      </>}
      {(error || state?.error) && <p role="alert">{error || state?.error}</p>}
    </div>
  )
}
