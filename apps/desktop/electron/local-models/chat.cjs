const interrupted = { error: 'llama.cpp did not finish the reply. Check the loaded model and try again.' }
const overflow = { error: 'This model cannot fit the conversation. Shorten your message or start a new chat.' }
const historyOverflow = {
  error: 'The saved history leaves too little room for a reply. Start a new local chat with the details you need.',
}
const replyOverflow = {
  error: 'The reply reached the model’s context limit and wasn’t saved. Ask for a shorter answer or one part at a time.',
}
const minimumReplyTokens = 512

function isContextError(error) {
  const details = [error?.type, error?.message].join(' ')
  return /context[ _](size|length|window)|too many tokens/i.test(details)
}

function messageOverflow(excess, hasFiles) {
  const amount = excess ? ` by at least ${excess.toLocaleString('en-US')} ${excess === 1 ? 'token' : 'tokens'}` : ''
  if (hasFiles) {
    return { error: `Your message and files are too long for this chat. Remove files, choose a smaller file or shorten the text${amount}.` }
  }
  return { error: `Your message is too long for this chat. Shorten it${amount} to leave room for a reply.` }
}

async function* dataLines(body) {
  let buffer = ''
  for await (const chunk of body.pipeThrough(new TextDecoderStream('utf-8', { fatal: true }))) {
    const lines = (buffer + chunk).split('\n')
    buffer = lines.pop()
    for (const line of lines) {
      if (line.startsWith('data:')) yield line.slice(5).trim()
    }
  }
  if (buffer.startsWith('data:')) yield buffer.slice(5).trim()
}

function usageStats(usage, timings) {
  const count = usage?.completion_tokens ?? timings?.predicted_n
  if (!Number.isSafeInteger(count) || count < 0) return {}
  const duration = timings?.predicted_ms
  const generationNs = Math.round(duration * 1_000_000)
  if (timings?.predicted_n !== count || !Number.isFinite(duration) || !Number.isSafeInteger(generationNs) || generationNs <= 0) {
    return { outputTokens: count }
  }
  return { outputTokens: count, generationNs }
}

async function streamChat({ url, key, fetchRequest, ending, contextSize, vision }, turn) {
  const { signal, onDelta, budgetContext, hasFiles, baseSystem } = turn
  let messages = turn.messages
  const current = messages.at(-1)
  if (Array.isArray(current?.content) && (!vision || !budgetContext || !hasFiles || current.role !== 'user')) return interrupted
  if (messages.some((item, index) => index < messages.length - 1 && typeof item.content !== 'string')) return interrupted
  const request = AbortSignal.any([signal, ending, AbortSignal.timeout(600000)])
  const payload = {
    model: 'local', messages, stream: true, stream_options: { include_usage: true },
    chat_template_kwargs: { enable_thinking: false },
  }

  function post(suffix, body) {
    request.throwIfAborted()
    return fetchRequest(url + '/v1/chat/completions' + suffix, {
      method: 'POST', redirect: 'error', signal: request,
      headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + key },
      body: JSON.stringify(body),
    })
  }

  async function checkInput(input) {
    const count = await post('/input_tokens', { ...payload, messages: input })
    const { input_tokens: inputTokens, error } = await count.json()
    request.throwIfAborted()
    if (!count.ok || error) {
      if (isContextError(error)) return { tooLong: true }
      throw new Error()
    }
    if (!Number.isSafeInteger(inputTokens) || inputTokens < 1) throw new Error()
    const remaining = contextSize - inputTokens
    if (remaining < minimumReplyTokens) return { tooLong: true, excess: minimumReplyTokens - remaining }
    return { remaining }
  }

  async function inputOverflow(excess) {
    const warning = messageOverflow(excess, hasFiles)
    if (messages.at(-2)?.role === 'assistant') {
      const shortFollowUp = [...messages.slice(0, -1), { role: 'user', content: '?' }]
      try {
        if ((await checkInput(shortFollowUp)).tooLong) return historyOverflow
      } catch {
        if (request.aborted) return interrupted
        return hasFiles ? { error: warning.error + ' You can also start a new local chat.' } : overflow
      }
    }
    return warning
  }

  function failure(error, hasReply = false) {
    if (request.aborted || !isContextError(error)) return interrupted
    if (!budgetContext) return overflow
    return hasReply ? replyOverflow : inputOverflow()
  }

  try {
    let completion = payload
    if (budgetContext) {
      let budget = await checkInput(messages)
      if (budget.tooLong && baseSystem !== undefined) {
        messages = [{ role: 'system', content: baseSystem }, ...messages.slice(1)]
        budget = await checkInput(messages)
      }
      if (budget.tooLong) return inputOverflow(budget.excess)
      completion = { ...payload, messages, max_tokens: budget.remaining }
    }
    const response = await post('', completion)
    if (!response.ok) return failure((await response.json()).error)
    let reply = ''
    let stopped = false
    let usage
    let timings
    for await (const data of dataLines(response.body)) {
      request.throwIfAborted()
      if (data === '[DONE]') {
        return stopped && reply.trim() ? { reply, ...usageStats(usage, timings) } : interrupted
      }
      const record = JSON.parse(data)
      if (record.error) return failure(record.error, !!reply)
      if (record.usage) usage = record.usage
      if (record.timings) timings = record.timings
      if (!Array.isArray(record.choices)) return interrupted
      if (!record.choices.length && record.usage) continue
      if (stopped || record.choices.length !== 1) return interrupted
      const { delta, finish_reason: finish } = record.choices[0]
      if (finish === 'length') return budgetContext ? replyOverflow : overflow
      if ((finish != null && finish !== 'stop') || delta?.tool_calls?.length) return interrupted
      if (delta?.content != null && typeof delta.content !== 'string') return interrupted
      if (delta?.content) {
        reply += delta.content
        onDelta(delta.content)
      }
      stopped = finish === 'stop'
    }
    return interrupted
  } catch {
    return interrupted
  }
}

module.exports = { streamChat }
