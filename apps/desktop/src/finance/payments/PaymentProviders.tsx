import { useId, useLayoutEffect, useRef, useState, type FormEvent } from 'react'
import { useSampleExpenses } from '../sample/sampleExpenses'
import { bankMethods } from '../sample/sampleProviders'
import '../ui/FinanceDialog.css'
import './PaymentProviders.css'

const logos = import.meta.glob<string>('./providers/*.{png,svg}', {
  eager: true, query: '?no-inline', import: 'default',
})

type Provider = { name: string; methods: string[] } | { name: string; enabled: boolean }

function displayName(name: string) {
  return name === 'SPayLater' ? 'Shopee' : name
}

function ProviderLogo({ name }: { name: string }) {
  const slug = name === 'BDO' ? 'bdo-unibank' : name.toLowerCase().replaceAll(' ', '-')
  const src = logos[`./providers/${slug}.${name === 'Shopee' ? 'svg' : 'png'}`]
  const [failed, setFailed] = useState(false)
  return (
    <span className="provider-logo" aria-hidden="true">
      {src && !failed
        ? <img src={src} alt="" width={name === 'Atome' ? 44 : 32} onError={() => setFailed(true)} />
        : name.slice(0, 2).toUpperCase()}
    </span>
  )
}

type SettingsProps = {
  groupId: string
  provider: Provider
  onClose: () => void
}

function ProviderSettings({ groupId, provider, onClose }: SettingsProps) {
  const { saveBank, savePayLater } = useSampleExpenses()
  const id = useId()
  const dialog = useRef<HTMLDialogElement>(null)
  const [error, setError] = useState('')
  const bank = 'methods' in provider

  useLayoutEffect(() => {
    const modal = dialog.current!
    modal.showModal()
    return () => modal.close()
  }, [])

  function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const form = new FormData(event.currentTarget)
    try {
      if (bank) saveBank(groupId, provider.name, bankMethods.filter(method => form.has(method)))
      else savePayLater(groupId, provider.name, form.has('product'))
    } catch {
      setError(bank ? 'Unable to save bank settings. Please try again.'
        : 'Unable to save Pay Later provider settings. Please try again.')
      return
    }
    onClose()
  }

  return (
    <dialog ref={dialog} className="expense-editor provider-settings" aria-labelledby={id}
      aria-describedby={bank ? id + '-description' : undefined} onCancel={onClose}
      onClick={event => { if (event.target === event.currentTarget) onClose() }}>
      <form onSubmit={save} onChange={() => setError('')}>
        <h2 id={id}>{displayName(provider.name)}</h2>
        {bank && <p id={id + '-description'}>Choose how you use this bank in this expense group.</p>}
        <fieldset>
          <legend>{bank ? 'Payment Methods' : 'Pay Later Products'}</legend>
          {bank ? bankMethods.map(method => (
            <label key={method}>
              <input type="checkbox" name={method} defaultChecked={provider.methods.includes(method)} />
              {method}
            </label>
          )) : (
            <label>
              <input type="checkbox" name="product" defaultChecked={provider.enabled} />
              {provider.name}
            </label>
          )}
        </fieldset>
        {error && <p role="alert">{error}</p>}
        <footer>
          <button type="button" onClick={onClose}>Cancel</button>
          <button type="submit">Save changes</button>
        </footer>
      </form>
    </dialog>
  )
}

export function PaymentProviders({ groupId, startOnPayLater }: { groupId: string; startOnPayLater?: boolean }) {
  const { banksFor, payLaterFor } = useSampleExpenses()
  const [view, setView] = useState(startOnPayLater ? 'Pay Later' : 'Banks')
  const [selected, setSelected] = useState<string | null>(null)
  const id = useId()
  const providers: Provider[] = view === 'Banks' ? banksFor(groupId) : payLaterFor(groupId)
  const active = providers.find(provider => provider.name === selected)

  return (
    <div className="payment-providers">
      <nav aria-label="Payment Provider views">
        {['Banks', 'Pay Later'].map(label => (
          <button key={label} aria-current={view === label ? 'page' : undefined}
            onClick={() => setView(label)}>{label}</button>
        ))}
      </nav>
      <section aria-labelledby={id}>
        <h2 id={id}>{view}</h2>
        <ul>
          {providers.map(provider => {
            const name = displayName(provider.name)
            const enabled = 'methods' in provider ? provider.methods.length > 0 : provider.enabled
            return (
              <li key={provider.name}>
                <button aria-haspopup="dialog" onClick={() => setSelected(provider.name)}>
                  <ProviderLogo name={name} />
                  <span>
                    <strong>{name}</strong>{' '}
                    <span className={enabled ? 'provider-enabled' : undefined}>{enabled ? 'Enabled' : 'Not enabled'}</span>
                  </span>
                </button>
              </li>
            )
          })}
        </ul>
      </section>
      {active && <ProviderSettings key={groupId} groupId={groupId} provider={active} onClose={() => setSelected(null)} />}
    </div>
  )
}
