async function readReplyStream(response, onUpdate) {
  let buffer = ''
  let reply = ''
  for await (const chunk of response.body.pipeThrough(new TextDecoderStream())) {
    const lines = (buffer + chunk).split('\n')
    buffer = lines.pop()
    for (const line of lines) {
      if (!line.trim()) continue
      let record
      try {
        record = JSON.parse(line)
      } catch {
        return { error: 'The local API returned an invalid reply stream. Try again.' }
      }
      if (typeof record?.error === 'string') return { error: record.error }
      if (['thinking', 'compacting', 'searching'].includes(record?.status)) {
        onUpdate({ status: record.status })
        continue
      }
      if (record?.done === true) {
        const { outputTokens, reportedSpeed } = record
        return { data: { reply: record.reply ?? reply, outputTokens, reportedSpeed } }
      }
      if (typeof record?.delta !== 'string') return { error: 'Unexpected reply from the local API.' }
      reply += record.delta
      onUpdate({ delta: record.delta })
    }
  }
  return { error: 'The reply was interrupted. Try again.' }
}

function createApiClient(localApi) {
  let startup
  function startLocalApi() {
    startup ??= localApi.ensureReady().then(() => null, error => {
      startup = undefined
      return error.message
    })
    return startup
  }

  async function apiRequest(route, options, timeout = 15000, onUpdate) {
    const startupError = await startLocalApi()
    if (startupError) return { error: startupError }
    try {
      const deadline = AbortSignal.timeout(timeout)
      const signal = options?.signal ? AbortSignal.any([deadline, options.signal]) : deadline
      const response = await fetch(`http://127.0.0.1:8000/api/${route}`, {
        ...options, redirect: 'error', signal
      })
      if (response.ok && onUpdate && response.headers.get('content-type')?.includes('application/x-ndjson')) {
        return await readReplyStream(response, onUpdate)
      }
      if (response.ok) return { data: await response.json() }
      const data = await response.json().catch(() => null)
      return { error: typeof data?.detail === 'string' ? data.detail : 'The local API could not complete the request.' }
    } catch (error) {
      if (options?.signal?.aborted) return { error: 'Reply stopped.' }
      if (error.name === 'TimeoutError') return { error: 'The request timed out. Try again.' }
      if (error.name === 'SyntaxError') return { error: 'The local API returned an unreadable response. Try again.' }
      startup = undefined
      return { error: 'The connection to the local API was interrupted. Try again.' }
    }
  }

  return { startLocalApi, apiRequest }
}

module.exports = { createApiClient }
