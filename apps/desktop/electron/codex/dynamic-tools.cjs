const readOnlyTools = new Set(['list_directory', 'read_file', 'search_code'])

function validId(id) {
  return typeof id === 'string' && id.trim().length > 0 && id.length <= 256
}

function createDynamicTools({ repositoryTools, executeTool, allowed }, provider) {
  const rpcIds = new Set()
  const callIds = new Set()
  const schemas = provider === 'openai_chatgpt_plan' && typeof executeTool === 'function' &&
    typeof allowed === 'function' && Array.isArray(repositoryTools)
    ? repositoryTools.filter(tool => readOnlyTools.has(tool.name)) : []
  const names = new Set(schemas.map(schema => schema.name))

  function accept({ id, method, params, result, error }, threadId, turnId) {
    const blocked = { status: 'blocked' }
    if (!turnId || method !== 'item/tool/call' || result !== undefined || error !== undefined ||
        params?.threadId !== threadId || params.turnId !== turnId || params.namespace != null ||
        !names.has(params.tool)) return blocked
    const { callId, tool, arguments: args } = params
    if (!(Number.isSafeInteger(id) || validId(id)) || !validId(callId) ||
        rpcIds.has(id) || callIds.has(callId) || rpcIds.size >= 20) return blocked
    if (!args || typeof args !== 'object' || Array.isArray(args) ||
        !Number.isSafeInteger(args.source) || args.source < 1 || typeof args.path !== 'string') return blocked
    rpcIds.add(id)
    callIds.add(callId)

    async function toolCall(active = () => true) {
      if (!active() || !await allowed() || !active()) return null
      const output = await executeTool(tool, args)
      if (!active() || !await allowed() || !active()) return null
      return { id, result: {
        success: !output.error,
        contentItems: [{ type: 'inputText', text: JSON.stringify(output) }],
      } }
    }
    return { toolCall }
  }

  return { accept, schemas }
}

module.exports = { createDynamicTools }
