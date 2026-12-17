import { useEffect, useState } from 'react'
import type { ChatGPTAccount } from '../../bridge/providers'

type Discovery = { account: ChatGPTAccount; count: number | null }

export function ChatGPTModelCount({ account }: { account: ChatGPTAccount }) {
  const [result, setResult] = useState<Discovery>()
  const [retry, setRetry] = useState(0)

  useEffect(() => {
    let active = true
    async function discover() {
      let count = null
      try {
        const catalog = await window.listChatGPTModels()
        if ('models' in catalog) count = catalog.models.length
      } catch {
        count = null
      }
      if (active) setResult({ account, count })
    }
    void discover()
    return () => { active = false }
  }, [account, retry])

  const count = result?.account === account ? result.count : undefined
  return (
    <div>
      <dt>Available models</dt>
      <dd aria-live="polite">
        {count === undefined && 'Loading…'}
        {count === null && (
          <>
            Could not load models.{' '}
            <button className="retry-models" type="button" onClick={() => {
              setResult(undefined)
              setRetry(value => value + 1)
            }}>Retry</button>
          </>
        )}
        {count === 0 && 'None available'}
        {!!count && `${count} ${count === 1 ? 'model' : 'models'}`}
      </dd>
    </div>
  )
}
