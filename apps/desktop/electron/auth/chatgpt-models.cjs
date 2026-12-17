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
    const { slug, display_name: displayName } = model
    if (typeof slug !== 'string' || !slug.trim() || typeof displayName !== 'string' || !displayName.trim()) {
      throw new Error('Invalid ChatGPT model')
    }
    models.push({ slug, displayName })
  }
  return models
}

module.exports = { fetchChatGPTModels }
