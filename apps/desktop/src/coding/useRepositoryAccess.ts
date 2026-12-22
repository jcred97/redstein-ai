import { useEffect, useState } from 'react'
import type { RepositoryAccess, RepositoryDestination } from '../bridge/projects'

type Mode = 'review' | RepositoryAccess['mode']
type Scope = { identity: string; label: string; trusted: string[] }

export function useRepositoryAccess(projectId: string, chatId: string, connection: RepositoryDestination['connection'],
  accountKey: string | undefined, manual: boolean) {
  const [mode, setMode] = useState<Mode>('review')
  const [scope, setScope] = useState<Scope>()
  const [error, setError] = useState('')
  const [consent, setConsent] = useState(false)
  const cloud = connection === 'openai-api' || connection === 'chatgpt'
  const destination = accountKey ? { connection, accountKey } : { connection }

  useEffect(() => {
    if (manual) return
    let active = true
    window.codingRepository.access(projectId, accountKey ? { connection, accountKey } : { connection })
      .then(result => {
        if (!active) return
        if ('error' in result) setError(result.error)
        else setScope(result)
      })
      .catch(() => { if (active) setError('Could not verify repository access. You can still review files.') })
    return () => { active = false }
  }, [projectId, connection, accountKey, manual])

  function choose(next: Mode) {
    setMode(next)
    setConsent(false)
  }

  const needsConsent = cloud && (mode === 'once' || mode === 'trust')
  const grant: RepositoryAccess | undefined = mode !== 'review' && scope && !manual && (!needsConsent || consent)
    ? { mode, chatId, destination, identity: scope.identity, cloudConsent: needsConsent && consent }
    : undefined

  return { mode, scope, error, choose, consent, setConsent, needsConsent, grant }
}
