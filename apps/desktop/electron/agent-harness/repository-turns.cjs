const { randomUUID } = require('node:crypto')
const { toolTimeoutMs } = require('./repository-limits.cjs')

function createRepositoryTurns({ loadProject, createTools }) {
  const pending = new Map()

  function issue({ project, sources, question, approval, recheck }) {
    const accessId = randomUUID()
    const { chatId, destination } = approval
    const grant = {
      id: project.id, accessId, destination, question: question.trim(), recheck,
      sources: project.paths.map(path => sources.includes(path) ? path : null),
    }
    pending.set(chatId, grant)
    setTimeout(() => {
      if (pending.get(chatId)?.accessId === accessId) pending.delete(chatId)
    }, 120000).unref()
    return { accessId }
  }

  function invalidate(id) {
    for (const [chatId, grant] of pending) {
      if (grant.id === id) pending.delete(chatId)
    }
  }

  function discard(input) {
    const grant = pending.get(input.chatId)
    if (grant && grant.accessId === input.accessId) pending.delete(input.chatId)
  }

  async function claim(input, trusted) {
    const { projectId, chatId, contextFiles, accessId } = input
    const denied = { error: 'Repository access changed or expired. Check the folders and connection again.' }
    const grant = pending.get(chatId)
    if (input.workspace !== 'coding' || !grant || grant.claimed || grant.id !== projectId || grant.question !== input.prompt.trim() ||
        grant.destination.connection !== (input.connection ?? 'chatgpt') ||
        grant.destination.accountKey !== input.accountKey || contextFiles !== undefined || accessId !== grant.accessId) return denied
    grant.claimed = true
    const deadline = Date.now() + toolTimeoutMs
    const current = () => pending.get(chatId) === grant && trusted() && Date.now() < deadline
    async function allowed() {
      try {
        if (!current()) return false
        const saved = await loadProject(projectId)
        if (!current() || !saved ||
            grant.sources.some((source, index) => source && saved.paths[index] !== source)) return false
        await grant.recheck(saved)
        return current()
      } catch {
        return false
      }
    }
    if (!await allowed()) return denied
    const numbers = grant.sources.flatMap((source, index) => source ? [index + 1] : [])
    const executeTool = createTools({
      sources: grant.sources, active: current, deadline,
      async verify() {
        if (!await allowed()) throw new Error('Repository permission expired.')
      },
    })
    return {
      context: 'Approved repository source numbers: ' + numbers.join(', '), allowed, executeTool,
      toolDeadline: deadline, toolActive: current,
    }
  }

  return { issue, claim, discard, invalidate, clear: () => pending.clear() }
}

module.exports = { createRepositoryTurns }
