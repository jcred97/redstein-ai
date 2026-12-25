import { useEffect, useState } from 'react'
import { ImageModelManager } from './ImageModelManager'

const key = 'redstein.localImageCheckpoint'
type LocalImages = NonNullable<Window['localImages']>
type Storage = Awaited<ReturnType<LocalImages['getOutputFolder']>>

function checkpointLabel(name: string) {
  const workflow = name.toLowerCase() === 'sd_xl_base_1.0.safetensors'
    ? 'SDXL Base 1.0 · 1024 × 1024'
    : 'SD 1.5 · 512 × 512'
  return workflow + ' · ' + name
}

const descriptions = {
  database: 'Keep images in chat. Download a PNG from Canvas whenever you want a separate file.',
  both: 'Keep images in chat and save a PNG in your folder.',
  folder: 'Keep each PNG in place. Moving, renaming or deleting it prevents chat and Canvas from reopening the image.',
}

function ImageStorage({ images }: { images: LocalImages }) {
  const [storage, setStorage] = useState<Storage>()
  const [busy, setBusy] = useState(true)
  const [error, setError] = useState('')

  async function update(action: () => Promise<Storage>) {
    setBusy(true)
    setError('')
    try {
      const result = await action()
      setStorage(result)
      setError(result.error || '')
    } catch {
      setError('Could not access image storage settings. Try again.')
    } finally {
      setBusy(false)
    }
  }

  useEffect(() => { void update(images.getOutputFolder) }, [images])

  return (
    <div className="provider-row">
      <label>Image storage
        <select value={storage?.mode ?? ''} disabled={busy || !storage} aria-describedby="image-storage-hint"
          onChange={event => {
            const mode = event.target.value as Storage['mode']
            void update(() => images.setStorageMode(mode))
          }}>
          {!storage && <option value="">{busy ? 'Loading…' : 'Unavailable'}</option>}
          <option value="database">Database only</option>
          <option value="both">Database and folder</option>
          <option value="folder">Folder only</option>
        </select>
      </label>
      {storage && (
        <div className="provider-details" id="image-storage-hint">
          <p aria-live="polite">{descriptions[storage.mode]}</p>
          <small>Changes apply to new local images. Existing images stay where they are.</small>
        </div>
      )}
      {error && <p role="alert">{error}</p>}
      {!storage && !busy && (
        <div className="provider-actions">
          <button type="button" onClick={() => update(images.getOutputFolder)}>Retry</button>
        </div>
      )}
      {storage && storage.mode !== 'database' && (
        <>
          <div className="provider-details">
            <strong>Generated images folder</strong>
            <p className="image-output-path" aria-live="polite">
              {storage.folder || (storage.mode === 'folder' ? 'Choose a folder to save images.' : 'ComfyUI output folder')}
            </p>
          </div>
          <div className="provider-actions">
            {storage.custom && storage.canReset !== false && (
              <button type="button" disabled={busy} onClick={() => update(images.resetOutputFolder)}>
                Reset to default
              </button>
            )}
            <button type="button" disabled={busy} onClick={() => update(images.chooseOutputFolder)}>
              {storage.mode === 'folder' && !storage.folder ? 'Choose folder…' : 'Change folder…'}
            </button>
          </div>
        </>
      )}
    </div>
  )
}

export function LocalImagesCard({ images }: { images: LocalImages }) {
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
      {typeof images.managerStatus === 'function' && <ImageModelManager images={images} />}
      <div className="provider-row">
        <h2 id="local-images-title">Local image generation</h2>
        <p>Generate images in Local or Uncensored chats with ComfyUI on this PC at http://127.0.0.1:8188.</p>
        <p>Choose sd_xl_base_1.0.safetensors for SDXL Base 1.0. All other filenames use the SD 1.5 workflow.
          Check that your file is compatible before generating.</p>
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
            {selected && !checkpoints?.includes(selected) && <option disabled value={selected}>{checkpointLabel(selected)}</option>}
            {checkpoints?.map(name => <option key={name} value={name}>{checkpointLabel(name)}</option>)}
          </select>
        </label>
      </div>
      <ImageStorage images={images} />
    </section>
  )
}
