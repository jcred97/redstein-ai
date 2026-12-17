import { useEffect, useState } from 'react'
import type { ChatGPTModel } from '../../bridge/models'

const unavailable = 'Could not load ChatGPT models. Try again.'

export function useChatGPTModels(active: boolean) {
  const [models, setModels] = useState<ChatGPTModel[] | null>(null)
  const [error, setError] = useState('')
  const [refreshCount, setRefreshCount] = useState(0)

  useEffect(() => {
    setError('')
    if (!active) {
      setRefreshCount(0)
      return
    }

    let cancelled = false
    function fail(message: string) {
      setModels(null)
      setError(message)
    }

    async function load() {
      try {
        const account = await window.chatGPTSignIn.account()
        if (cancelled) return
        if (!account) return fail('Sign in to ChatGPT in Settings → AI connections.')
        if ('status' in account) return fail('Sign in again in Settings → AI connections.')
        if (!account.planAccess) return fail('ChatGPT plan access not granted. Check Settings → AI connections.')

        const catalog = await window.listChatGPTModels(refreshCount > 0)
        if (cancelled) return
        if ('error' in catalog) fail(unavailable)
        else setModels(catalog.models)
      } catch {
        if (!cancelled) fail(unavailable)
      }
    }

    void load()
    return () => { cancelled = true }
  }, [active, refreshCount])

  return {
    models, error,
    loading: active && models === null && !error,
    refresh: () => {
      setModels(null)
      setRefreshCount(count => count + 1)
    },
  }
}
