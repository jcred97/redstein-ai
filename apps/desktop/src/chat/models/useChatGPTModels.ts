import { useEffect, useState } from 'react'
import type { ChatGPTModel, ChatGPTModelPreference } from '../../bridge/models'

const unavailable = 'Could not load ChatGPT models. Try again.'

export function useChatGPTModels(active: boolean, selectable: boolean, linkedAccountKey?: string) {
  const [models, setModels] = useState<ChatGPTModel[] | null>(null)
  const [preference, setPreference] = useState<ChatGPTModelPreference>()
  const [error, setError] = useState('')
  const [refreshCount, setRefreshCount] = useState(0)

  useEffect(() => {
    setError('')
    setPreference(undefined)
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

        const saved = selectable && await window.chatGPTModelPreference.read()
        if (cancelled) return
        if (saved && 'error' in saved) return fail('Could not read your ChatGPT model preference. Try again.')
        if (saved && linkedAccountKey && saved.accountKey !== linkedAccountKey) {
          return fail('This chat uses another ChatGPT account. Sign back in to continue.')
        }
        const catalog = await window.listChatGPTModels(refreshCount > 0)
        if (cancelled) return
        if ('error' in catalog) return fail(unavailable)
        setModels(catalog.models)
        if (saved) setPreference(saved)
      } catch {
        if (!cancelled) fail(unavailable)
      }
    }

    void load()
    return () => { cancelled = true }
  }, [active, refreshCount, selectable, linkedAccountKey])

  return {
    models, error, preference,
    loading: active && models === null && !error,
    refresh: () => {
      setModels(null)
      setRefreshCount(count => count + 1)
    },
  }
}
