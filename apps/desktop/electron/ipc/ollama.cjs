const { readFile } = require('node:fs/promises')
const { join } = require('node:path')
const { replyInstructions } = require('./coding-instructions.cjs')

const identityPath = join(__dirname, '../../../../shared/redstein-identity.txt')
const benchmarkModel = 'hf.co/HauhauCS/Qwen3.6-35B-A3B-Uncensored-HauhauCS-Aggressive:Q4_K_M'

function isOllamaConnection(connection) {
  return connection === 'ollama' || connection === 'ollama-uncensored'
}

function modelCategory(name) {
  return /uncensored|abliterated/i.test(name) ? 'uncensored' : 'standard'
}

function validOllamaModel(name, connection) {
  return typeof name === 'string' && !!name.trim() && !/embed|[:-]cloud$/i.test(name)
    && modelCategory(name) === (connection === 'ollama-uncensored' ? 'uncensored' : 'standard')
}

async function listOllamaModels(signal) {
  const unreadable = { error: 'Could not read installed Ollama models. Try again.' }
  let response
  try {
    const deadline = AbortSignal.timeout(5000)
    response = await fetch('http://127.0.0.1:11434/api/tags', {
      method: 'GET', redirect: 'error', signal: signal ? AbortSignal.any([signal, deadline]) : deadline,
    })
  } catch {
    return { error: 'Could not reach Ollama. Start Ollama and try again.' }
  }
  if (!response.ok) return unreadable
  try {
    const data = await response.json()
    if (!Array.isArray(data?.models)) return unreadable
    const models = []
    for (const entry of data.models) {
      const { name, size, details } = entry ?? {}
      if (typeof name !== 'string' || !name.trim()) return unreadable
      if (entry.remote_host || entry.remote_model || /[:-]cloud$/i.test(name)) continue
      if (!Number.isSafeInteger(size) || size < 0) return unreadable
      const category = modelCategory(name)
      const model = { name, size, category }
      const { quantization_level, parameter_size } = details ?? {}
      if (typeof quantization_level === 'string' && quantization_level.trim()) model.quantization = quantization_level
      if (typeof parameter_size === 'string' && parameter_size.trim()) model.parameterSize = parameter_size
      models.push(model)
    }
    return { models }
  } catch {
    return unreadable
  }
}

async function* readRecords(body) {
  let buffer = ''
  for await (const chunk of body.pipeThrough(new TextDecoderStream())) {
    const lines = (buffer + chunk).split('\n')
    buffer = lines.pop()
    for (const line of lines) {
      if (line.trim()) yield JSON.parse(line)
    }
  }
  if (buffer.trim()) yield JSON.parse(buffer)
}

async function requestOllama({ model, connection, prompt, history, signal, onDelta, coding }) {
  const catalog = await listOllamaModels(signal)
  if (catalog.error) return catalog
  if (!catalog.models.some(entry => entry.name === model)) {
    return { error: 'This model is not installed locally. Refresh the Ollama model list.' }
  }

  const post = (endpoint, body, timeout) => fetch(`http://127.0.0.1:11434/api/${endpoint}`, {
    method: 'POST', redirect: 'error', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body), signal: AbortSignal.any([signal, AbortSignal.timeout(timeout)]),
  })
  const check = await post('show', { model }, 10000)
  const info = check.ok ? await check.json() : null
  if (info?.remote_host || info?.remote_model || !Array.isArray(info?.capabilities)
      || !info.capabilities.includes('completion')) {
    return { error: 'Select an installed local model that supports chat.' }
  }

  const identity = (await readFile(identityPath, 'utf8')).trim()
  if (!identity) return { error: 'Could not load the Redstein identity.' }
  const messages = [
    { role: 'system', content: replyInstructions(identity, coding, { connection, model }) },
    ...history,
    { role: 'user', content: prompt },
  ]
  const body = { model, messages, stream: true, truncate: false }
  if (model === benchmarkModel) {
    body.think = false
    body.options = { num_gpu: 12, num_batch: 128, num_ctx: 4096, use_mmap: true }
  }
  const overflow = { error: 'This model cannot fit the conversation. Shorten your message or start a new chat.' }
  const failed = { error: 'Ollama did not finish the reply. Try again.' }
  const failure = error => /context|too long|too large/i.test(error) ? overflow : failed
  const response = await post('chat', body, 600000)
  if (!response.ok) return failure((await response.json())?.error)
  if (!response.body) return failed
  let reply = ''
  for await (const record of readRecords(response.body)) {
    if (signal.aborted) return failed
    if (record.error) return failure(record.error)
    const delta = record.message?.content
    if (typeof delta === 'string' && delta) {
      reply += delta
      onDelta(delta)
    }
    if (record.done_reason === 'length') return overflow
    if (record.done === true) {
      if (!reply.trim()) return failed
      const { eval_count: outputTokens, eval_duration: generationNs } = record
      return {
        reply,
        ...(Number.isSafeInteger(outputTokens) && outputTokens >= 0 && { outputTokens }),
        ...(Number.isSafeInteger(generationNs) && generationNs > 0 && { generationNs }),
      }
    }
  }
  return failed
}

module.exports = { listOllamaModels, requestOllama, isOllamaConnection, validOllamaModel }
