function supportsRepositoryTools(connection) {
  return connection === 'chatgpt'
}

function runCodexAgent(sendCodexTurn, plan, {
  signal, onUpdate, coding, api, model, prompt, instructions, context, effort, speed, repository, repositoryTools,
}) {
  const combined = AbortSignal.any([signal, plan.signal])
  const executeTool = coding && repository?.executeTool
  const tools = !api && typeof executeTool === 'function' && {
    repositoryTools, allowed: repository.allowed, toolDeadline: repository.toolDeadline, toolActive: repository.toolActive,
  }

  function status(value) {
    if (coding && !combined.aborted) onUpdate({ status: value })
  }

  status('requesting')
  return sendCodexTurn({ ...plan, signal: combined }, {
    model, prompt, instructions, ...context,
    verbosity: 'low',
    ...(coding && { onFinishing: () => status('finishing') }),
    ...(executeTool && { executeTool }),
    ...tools,
    ...(effort && { effort }), ...(speed && { speed }),
    onDelta(delta) {
      if (!combined.aborted && typeof delta === 'string') onUpdate({ delta })
    },
  })
}

module.exports = { runCodexAgent, supportsRepositoryTools }
