const statuses = new Set(['thinking', 'compacting', 'searching', 'finishing', 'verifying', 'reading', 'requesting'])

function createTurnCoordinator() {
  const active = new Map()

  function busy(chatId) {
    for (const turn of active.values()) {
      if (turn.chatId === chatId) return true
    }
    return false
  }

  function begin(requestId, chatId, deliver, providerSignal) {
    if (active.has(requestId)) return { error: 'This request is already in progress.' }
    if (busy(chatId)) return { error: 'A reply is already in progress in this chat.' }
    const controller = new AbortController()
    const signal = providerSignal ? AbortSignal.any([controller.signal, providerSignal]) : controller.signal
    const turn = { chatId, controller }
    active.set(requestId, turn)

    function current() {
      return active.get(requestId) === turn && !signal.aborted
    }

    function update(event) {
      if (!current()) return
      if (statuses.has(event?.status)) deliver(requestId, { status: event.status })
      else if (typeof event?.delta === 'string') deliver(requestId, { delta: event.delta })
    }

    function trackCleanup(promise) {
      turn.cleanup = promise
      return promise
    }

    function finish() {
      if (active.get(requestId) === turn) active.delete(requestId)
    }

    return { signal, current, update, trackCleanup, finish }
  }

  async function stop(requestId) {
    const turn = active.get(requestId)
    if (!turn) return
    if (!turn.cleanup) active.delete(requestId)
    turn.controller.abort()
    if (turn.cleanup) await turn.cleanup
  }

  function stopAll() {
    for (const { controller } of active.values()) controller.abort()
    active.clear()
  }

  return { begin, busy, stop, stopAll }
}

module.exports = { createTurnCoordinator }
