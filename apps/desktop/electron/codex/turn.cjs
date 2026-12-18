const allowedItems = new Set(['userMessage', 'agentMessage', 'reasoning'])

function threadParams({ model, instructions }) {
  return {
    model,
    ephemeral: true,
    baseInstructions: instructions,
    developerInstructions: 'Reply with text only. You cannot access files, run commands or use tools.',
    isolatedDynamicTools: true,
    dynamicTools: [],
    environments: [],
    approvalPolicy: 'never',
    sandbox: 'read-only',
  }
}

function empty(items) {
  return Array.isArray(items) && !items.length
}

function isolatedThread(result, model, provider) {
  const thread = result?.thread
  return result?.isolatedDynamicTools === true && thread?.ephemeral === true &&
    typeof thread.id === 'string' && thread.id.trim() && empty(thread.environments) &&
    empty(result.runtimeWorkspaceRoots) && empty(result.instructionSources) &&
    result.model === model && result.modelProvider === provider &&
    result.sandbox?.type === 'readOnly' && result.sandbox.networkAccess === false &&
    result.approvalPolicy === 'never'
}

function createTextTurn(input, provider) {
  let threadId
  let turnId
  let answerId
  let text

  function handle(message) {
    const { id, method, result, params } = message
    if (method !== undefined && id !== undefined) return { status: 'blocked' }
    if (method === undefined) {
      if (id === 3 && !threadId) {
        if (message.error) return { status: 'failed' }
        if (!isolatedThread(result, input.model, provider)) return { status: 'blocked' }
        threadId = result.thread.id
        return { request: { id: 4, method: 'turn/start', params: {
          threadId, input: [{ type: 'text', text: input.prompt }], environments: [],
        } } }
      }
      if (id !== 4 || !threadId || turnId) return { status: 'invalid' }
      if (message.error) return { status: 'failed' }
      turnId = result?.turn?.id
      if (typeof turnId !== 'string' || !turnId.trim()) return { status: 'invalid' }
      return
    }

    if (method === 'item/agentMessage/delta') {
      if (!answerId || text || params?.threadId !== threadId || params.turnId !== turnId ||
          params.itemId !== answerId) return
      if (typeof params.delta !== 'string') return { status: 'invalid' }
      try {
        if (params.delta) input.onDelta?.(params.delta)
      } catch {
        return { status: 'failed' }
      }
      return
    }
    if (method === 'item/started' || method === 'item/completed') {
      const item = params?.item
      if (!allowedItems.has(item?.type)) return { status: 'blocked' }
      if (!turnId || params.threadId !== threadId || params.turnId !== turnId) return { status: 'invalid' }
      if (item.type !== 'agentMessage' || (item.phase != null && item.phase !== 'final_answer')) return
      if (typeof item.id !== 'string' || !item.id.trim() || (answerId && item.id !== answerId)) {
        return { status: 'invalid' }
      }
      if (method === 'item/started') {
        answerId = item.id
      } else {
        if (typeof item.text !== 'string' || !item.text.trim()) return { status: 'invalid' }
        text = item.text
      }
    }
    if (method === 'turn/completed') {
      if (!turnId || params?.threadId !== threadId || params.turn?.id !== turnId) return { status: 'invalid' }
      if (params.turn.status !== 'completed' || params.turn.error) return { status: 'failed' }
      return text ? { status: 'success', text } : { status: 'invalid' }
    }
    if (method === 'error' && !params?.willRetry) return { status: 'failed' }
  }

  return { start: { id: 3, method: 'thread/start', params: threadParams(input) }, handle }
}

module.exports = { createTextTurn }
