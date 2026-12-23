import { useEffect, useRef, useState } from 'react'
import type { LocalBackend, LocalModelLibrary, RuntimeStatus } from '../../bridge/localModels'

export function useLocalModelRuntime(library: LocalModelLibrary) {
  const [status, setStatus] = useState<RuntimeStatus>()
  const revision = useRef(0)

  useEffect(() => {
    if (status?.phase === 'idle') return
    const current = revision.current
    let disposed = false
    async function read() {
      const snapshot = await library.runtimeStatus().catch(() => ({
        ...status, phase: status?.phase ?? 'idle', error: 'Could not check the model. Reopen Local settings to retry.',
      }))
      if (disposed || current !== revision.current) return
      if (snapshot.phase === 'idle') revision.current++
      setStatus({ ...snapshot })
    }
    const timer = status ? window.setTimeout(read, 1000) : undefined
    if (!status) void read()
    return () => {
      disposed = true
      window.clearTimeout(timer)
    }
  }, [library, status])

  async function run(next: RuntimeStatus, request: () => Promise<RuntimeStatus>) {
    const current = ++revision.current
    setStatus(next)
    const result = await request().catch(async () => {
      const snapshot = await library.runtimeStatus().catch(() => status)
      return { ...snapshot, phase: snapshot?.phase ?? 'idle', error: 'Could not confirm the model change. Try again.' }
    })
    if (current !== revision.current) return
    revision.current++
    setStatus(result)
  }

  return {
    status,
    load: (id: string, backend: LocalBackend) =>
      run({ phase: 'loading', id, backend }, () => library.load(id, backend)),
    unload: () => run({ ...status, phase: 'unloading' }, () => library.unload()),
  }
}
