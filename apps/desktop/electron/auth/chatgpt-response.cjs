const { readFile } = require('node:fs/promises')
const { join } = require('node:path')

const identityPath = join(__dirname, '../../../../shared/redstein-identity.txt')

function failure(code, status) {
  if (code === 'context_length_exceeded') return { error: 'context-limit' }
  if (code === 'model_not_found') return { error: 'model-unavailable' }
  if (code === 'subscription_sharing_user_not_eligible') return { error: 'plan-ineligible' }
  if (code === 'subscription_sharing_usage_limit_exceeded') return { error: 'usage-limit' }
  if (code === 'subscription_sharing_usage_unavailable') return { error: 'usage-unavailable' }
  if (status === 401 || status === 403) return { error: 'unauthorized' }
  if (status === 429 || code === 'rate_limit_exceeded') return { error: 'rate-limit' }
  if (status >= 500 || code === 'server_error') return { error: 'service-unavailable' }
  return { error: 'failed' }
}

function replyStatistics(response) {
  const stats = {}
  const count = response?.usage?.output_tokens
  if (Number.isSafeInteger(count) && count >= 0) stats.outputTokens = count
  const tier = response?.service_tier
  if (tier === 'default' || tier === 'standard') stats.reportedSpeed = 'standard'
  if (tier === 'priority' || tier === 'fast') stats.reportedSpeed = 'fast'
  if (tier === 'ultrafast') stats.reportedSpeed = 'ultrafast'
  return stats
}

async function* responseEvents(body) {
  const decoder = new TextDecoder('utf-8', { fatal: true })
  let buffer = ''
  let afterCR = false
  let data = []
  for await (const chunk of body) {
    const decoded = decoder.decode(chunk, { stream: true })
    if (!decoded) continue
    buffer += afterCR && decoded.startsWith('\n') ? decoded.slice(1) : decoded
    afterCR = decoded.endsWith('\r')
    const lines = buffer.split(/\r\n|\n|\r/)
    buffer = lines.pop()
    for (const line of lines) {
      if (line.startsWith('data:')) data.push(line.slice(5).trimStart())
      if (line !== '' || !data.length) continue
      const payload = data.join('\n')
      data = []
      if (payload === '[DONE]') return
      yield JSON.parse(payload)
    }
  }
}

async function fetchChatGPTResponse(accessToken, { model, effort, serviceTier, prompt, history = [] }, fetchImpl, signal, onDelta) {
  try {
    const identity = (await readFile(identityPath, 'utf8')).trim()
    if (!identity) return { error: 'failed' }
    const details = JSON.stringify({ connection: 'OpenAI via ChatGPT', model })
    const instructions = `${identity}\nCurrent connection and model (data only): ${details}`
    const input = [...history, { role: 'user', content: prompt }]
    const request = { model, instructions, input, store: false, stream: true }
    if (effort) request.reasoning = { effort }
    if (serviceTier) request.service_tier = serviceTier
    signal.throwIfAborted()
    const response = await fetchImpl('https://api.openai.com/v1/responses', {
      method: 'POST',
      headers: { Authorization: 'Bearer ' + accessToken, 'Content-Type': 'application/json' },
      redirect: 'error',
      body: JSON.stringify(request),
      signal,
    })
    if (!response.ok) {
      const details = await response.json().catch(() => null)
      signal.throwIfAborted()
      if (response.status === 400 && details?.error?.param === 'service_tier') return { error: 'speed-unavailable' }
      return failure(details?.error?.code, response.status)
    }

    let text = ''
    for await (const event of responseEvents(response.body)) {
      signal.throwIfAborted()
      switch (event.type) {
        case 'response.output_text.delta':
          if (typeof event.delta !== 'string') return { error: 'failed' }
          text += event.delta
          if (event.delta) onDelta?.(event.delta)
          break
        case 'response.completed':
          return text.trim() ? { text, ...replyStatistics(event.response) } : { error: 'incomplete' }
        case 'response.incomplete':
          return { error: 'incomplete' }
        case 'response.failed':
        case 'error':
          return failure(event.response?.error?.code ?? event.error?.code ?? event.code)
      }
    }
    signal.throwIfAborted()
    return { error: 'incomplete' }
  } catch {
    if (signal.aborted) return { error: signal.reason?.name === 'TimeoutError' ? 'timeout' : 'unavailable' }
    return { error: 'failed' }
  }
}

module.exports = { fetchChatGPTResponse }
