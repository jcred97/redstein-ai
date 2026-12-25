import { useState } from 'react'

const key = 'redstein.localImageCheckpoint'

export function LocalImagesCard({ images }: { images: NonNullable<Window['localImages']> }) {
  const [selected, setSelected] = useState(() => localStorage.getItem(key) || '')
  const [checkpoints, setCheckpoints] = useState<string[]>()
  const [checking, setChecking] = useState(false)
  const [error, setError] = useState('')

  function choose(name: string) {
    if (name) localStorage.setItem(key, name)
    else localStorage.removeItem(key)
    setSelected(name)
    window.dispatchEvent(new Event('local-image-settings'))
  }

  async function check() {
    setChecking(true)
    setError('')
    setCheckpoints(undefined)
    try {
      const result = await images.listCheckpoints()
      if ('error' in result) setError(result.error)
      else setCheckpoints(result.checkpoints)
    } catch {
      setError('Could not reach ComfyUI. Check the installation and try again.')
    } finally {
      setChecking(false)
    }
  }

  return (
    <section className="provider-card connection-rows" aria-labelledby="local-images-title">
      <div className="provider-row">
        <h2 id="local-images-title">Local image generation</h2>
        <p>Generate 512 by 512 pixel images in Ask Redstein with Local or Uncensored models only.
          Redstein connects to ComfyUI on this PC at http://127.0.0.1:8188 and uses no cloud service.</p>
        <p>Check the connection, then choose a Stable Diffusion 1.5 compatible checkpoint.
          Redstein cannot verify compatibility from the filename.</p>
        <div className="provider-actions">
          <button type="button" disabled={checking} onClick={check}>
            {checking ? 'Checking connection...' : 'Check connection'}
          </button>
        </div>
        {error && <p role="alert">{error}</p>}
        {checkpoints && (
          <p role="status">{!checkpoints.length
            ? 'Connected. Add a .safetensors file directly to ComfyUI/models/checkpoints and check again.'
            : selected && !checkpoints.includes(selected)
              ? 'The saved checkpoint is unavailable. Choose another checkpoint or turn off image generation.'
              : 'Connected to ComfyUI.'}</p>
        )}
        <label>Image checkpoint
          <select value={selected} disabled={!selected && !checkpoints?.length}
            onChange={event => choose(event.target.value)}>
            <option value="">Off</option>
            {selected && !checkpoints?.includes(selected) && <option disabled value={selected}>{selected}</option>}
            {checkpoints?.map(name => <option key={name} value={name}>{name}</option>)}
          </select>
        </label>
      </div>
    </section>
  )
}
