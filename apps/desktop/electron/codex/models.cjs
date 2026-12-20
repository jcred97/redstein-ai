const { displayReasoning, displaySpeeds } = require('../auth/chatgpt-models.cjs')

const pageSize = 100

function modelListParams(cursor) {
  return { limit: pageSize, includeHidden: false, ...(cursor && { cursor }) }
}

function nonempty(value) {
  return typeof value === 'string' && value.trim().length > 0
}

function createModelCatalog() {
  const models = new Map()
  const cursors = new Set()

  function readPage(page) {
    if (!Array.isArray(page?.data) || page.data.length > pageSize) return null
    for (const item of page.data) {
      if (item?.hidden === true) continue
      if (!item || (item.hidden !== undefined && item.hidden !== false)) return null
      const { id, model, displayName } = item
      if (![id, model, displayName].every(nonempty)) return null
      if (!models.has(id)) {
        const levels = item.supportedReasoningEfforts
        const efforts = Array.isArray(levels) ? levels.map(level => level?.reasoningEffort) : undefined
        const tiers = Array.isArray(item.serviceTiers) ? item.serviceTiers.map(tier => tier?.id) : item.additionalSpeedTiers
        models.set(id, {
          id, model, displayName,
          ...displayReasoning(efforts, item.defaultReasoningEffort),
          ...displaySpeeds(tiers),
        })
      }
    }
    const cursor = page.nextCursor
    if (cursor == null) return { models: [...models.values()] }
    if (!nonempty(cursor) || cursors.has(cursor) || cursors.size >= 99) return null
    cursors.add(cursor)
    return { cursor }
  }

  return { readPage }
}

module.exports = { createModelCatalog, modelListParams }
