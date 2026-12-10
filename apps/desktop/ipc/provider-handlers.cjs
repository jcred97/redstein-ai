function registerProviderHandlers({ ipcMain, window, apiRequest }) {
  async function providerRequest(options) {
    const result = await apiRequest('providers/openai', options)
    return result.error ? result : { suffix: result.data.key_suffix }
  }

  let pendingChange
  let cachedModels
  let pendingModels

  async function changeProvider(options) {
    if (pendingChange) return { error: 'A provider change is already in progress.' }
    pendingChange = providerRequest(options)
    try {
      const result = await pendingChange
      if (!result.error) {
        cachedModels = undefined
        pendingModels = undefined
        if (!window.isDestroyed()) window.webContents.send('openai-models-changed')
      }
      return result
    } finally {
      pendingChange = undefined
    }
  }

  ipcMain.handle('openai-status', async event => {
    if (event.senderFrame !== window.webContents.mainFrame) return { error: 'Invalid Settings request.' }
    if (pendingChange) await pendingChange
    return providerRequest()
  })

  async function fetchModels() {
    const result = await apiRequest('providers/openai/models')
    if (result.error) return result
    const { models, reasoning_efforts } = result.data ?? {}
    if (!Array.isArray(models) || !models.every(id => typeof id === 'string' && id.trim()
        && Array.isArray(reasoning_efforts?.[id]) && reasoning_efforts[id].every(level => typeof level === 'string'))) {
      return { error: 'Could not read the available models. Try again.' }
    }
    return { models, reasoning_efforts }
  }

  ipcMain.handle('openai-models', async (event, refresh) => {
    if (event.senderFrame !== window.webContents.mainFrame) return { error: 'Invalid model request.' }
    if (pendingChange) await pendingChange
    if (pendingModels) return pendingModels
    if (cachedModels && refresh !== true) return cachedModels
    cachedModels = undefined
    const request = fetchModels().then(result => {
      if (pendingModels !== request) return { error: 'OpenAI settings changed. Reload the model list.' }
      if (!result.error) cachedModels = result
      return result
    }).finally(() => {
      if (pendingModels === request) pendingModels = undefined
    })
    pendingModels = request
    return request
  })

  ipcMain.handle('openai-test-save', async (event, key) => {
    if (event.senderFrame !== window.webContents.mainFrame || typeof key !== 'string') {
      return { error: 'Invalid Settings request.' }
    }
    return changeProvider({
      method: 'PUT', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ api_key: key })
    })
  })

  ipcMain.handle('openai-disconnect', event => {
    if (event.senderFrame !== window.webContents.mainFrame) {
      return { error: 'Invalid Settings request.' }
    }
    return changeProvider({ method: 'DELETE' })
  })
}

module.exports = { registerProviderHandlers }
