import { useEffect, useState } from 'react'
import type { RepositoryTrust } from '../bridge/projects'

export function ProjectTrust({ projectId, busy }: { projectId: string; busy: boolean }) {
  const [trust, setTrust] = useState<RepositoryTrust | null>()
  const [error, setError] = useState('')
  const [revoking, setRevoking] = useState(false)

  useEffect(() => {
    let active = true
    window.codingRepository.trust(projectId).then(result => {
      if (!active) return
      if ('error' in result) setError(result.error)
      else setTrust(result.trust)
    }).catch(() => { if (active) setError('Could not check project trust.') })
    return () => { active = false }
  }, [projectId])

  async function revoke() {
    setRevoking(true)
    setError('')
    const result = await window.codingRepository.revokeTrust(projectId)
      .catch(() => ({ error: 'Could not revoke trust. Try again.' }))
    if ('error' in result) setError(result.error)
    else setTrust(null)
    setRevoking(false)
  }

  return (
    <section className="coding-trust">
      <h3>Repository access</h3>
      {trust === null && <p>No saved trust. Review files by default.</p>}
      {trust && <>
        <p>Saved permission to share without file review · {trust.label}</p>
        <ul>{trust.sources.map(source => <li key={source}><bdi>{source}</bdi></li>)}</ul>
        <p>Changing source folders clears trust. Revoking takes effect immediately.</p>
        <button type="button" disabled={busy || revoking} onClick={revoke}>Revoke trust</button>
      </>}
      {error && <p role="alert">{error}</p>}
    </section>
  )
}
