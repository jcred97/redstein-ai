const knownEfforts = new Set(['none', 'minimal', 'low', 'medium', 'high', 'xhigh', 'max'])

function isReasoningEffort(value) {
  return knownEfforts.has(value)
}

function displaySpeeds(values) {
  if (!Array.isArray(values)) return {}
  const speeds = ['fast', 'ultrafast'].filter(speed => values.includes(speed))
  return speeds.length ? { speeds } : {}
}

function displayChatGPTModel({ slug, displayName, reasoningEfforts, defaultReasoningEffort, speeds }) {
  if (typeof slug !== 'string' || !slug.trim() || typeof displayName !== 'string' || !displayName.trim()) {
    throw new Error('Invalid ChatGPT model')
  }
  return { slug, displayName, ...displayReasoning(reasoningEfforts, defaultReasoningEffort), ...displaySpeeds(speeds) }
}

function displayReasoning(reasoningEfforts, defaultReasoningEffort) {
  const model = {}
  if (Array.isArray(reasoningEfforts)) {
    const efforts = [...new Set(reasoningEfforts.filter(isReasoningEffort))]
    if (efforts.length) model.reasoningEfforts = efforts
    if (efforts.includes(defaultReasoningEffort)) model.defaultReasoningEffort = defaultReasoningEffort
  }
  return model
}

async function fetchChatGPTModels(accessToken, fetchImpl, signal) {
  const response = await fetchImpl('https://api.openai.com/v1/models', {
    headers: { Authorization: 'Bearer ' + accessToken },
    redirect: 'error',
    signal,
  })
  if (!response.ok) throw new Error('ChatGPT model request failed')
  const data = await response.json()
  if (!Array.isArray(data?.models)) throw new Error('Invalid ChatGPT catalog')
  const models = []
  for (const model of data.models) {
    if (typeof model?.visibility !== 'string') throw new Error('Invalid ChatGPT visibility')
    if (model.visibility !== 'list') continue
    const levels = model.supported_reasoning_levels
    const tiers = model.service_tiers ?? model.supported_service_tiers ?? model.additional_speed_tiers
    models.push(displayChatGPTModel({
      slug: model.slug,
      displayName: model.display_name,
      speeds: Array.isArray(tiers) ? tiers.map(tier => tier?.id ?? tier) : undefined,
      reasoningEfforts: Array.isArray(levels) ? levels.map(level => level?.effort) : undefined,
      defaultReasoningEffort: model.default_reasoning_level,
    }))
  }
  return models
}

function displayCodexModels(models) {
  if (!Array.isArray(models) || !models.every(item =>
    [item?.id, item?.model, item?.displayName].every(value => typeof value === 'string' && value.trim())
  )) return null
  return models.map(({ id, model, displayName, reasoningEfforts, defaultReasoningEffort, speeds }) => ({
    id, model, displayName, ...displayReasoning(reasoningEfforts, defaultReasoningEffort), ...displaySpeeds(speeds),
  }))
}

module.exports = { displayCodexModels, fetchChatGPTModels, displayChatGPTModel, displayReasoning, displaySpeeds, isReasoningEffort }
