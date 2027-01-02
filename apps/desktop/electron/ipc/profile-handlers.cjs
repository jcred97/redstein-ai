const { randomUUID } = require('node:crypto')
const { readFile, writeFile } = require('node:fs/promises')
const { join } = require('node:path')

const fields = ['fullName', 'preferredName', 'birthday', 'occupation', 'country', 'timeZone', 'language', 'about']

function validProfile(value) {
  return value && typeof value === 'object' && !Array.isArray(value)
    && Object.keys(value).length === fields.length
    && fields.every(key => Object.hasOwn(value, key) && typeof value[key] === 'string'
      && value[key].length <= (key === 'about' ? 4000 : 200))
}

async function getProfileId(directory) {
  const file = join(directory, 'desktop-profile-id')
  try {
    const id = await readFile(file, 'utf8')
    if (!/^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/.test(id)) {
      throw new Error('Invalid local profile ID')
    }
    return id
  } catch (error) {
    if (error.code !== 'ENOENT') throw error
  }
  const id = randomUUID()
  await writeFile(file, id, { flag: 'wx', mode: 0o600 })
  return id
}

function registerProfileHandlers({ ipcMain, window, directory, apiRequest }) {
  const contents = window.webContents
  let pending = Promise.resolve()
  let profileId

  function requestProfile(action, profile) {
    const request = pending.then(async () => {
      profileId ??= await getProfileId(directory)
      const headers = { 'X-Redstein-Profile': profileId }
      const options = { method: action === 'save' ? 'PUT' : 'GET', headers }
      if (action === 'save') {
        headers['Content-Type'] = 'application/json'
        options.body = JSON.stringify(profile)
      }
      const result = await apiRequest('desktop/profile', options)
      if (!validProfile(result.data)) throw new Error('Profile unavailable')
      return { profile: result.data }
    }).catch(() => ({ error: 'Could not ' + action + ' your local profile. Try again.' }))
    pending = request.then(() => undefined)
    return request
  }

  function loadProfile() {
    return requestProfile('load')
  }

  function saveProfile(profile) {
    if (!validProfile(profile)) return { error: 'Check your profile fields and try again.' }
    return requestProfile('save', profile)
  }

  function register(action, handler) {
    ipcMain.handle('local-profile-' + action, (event, profile) => {
      if (window.isDestroyed() || event.sender !== contents || !event.senderFrame ||
          event.senderFrame !== contents.mainFrame) throw new Error('Invalid profile caller')
      return handler(profile)
    })
  }

  register('load', loadProfile)
  register('save', saveProfile)
  return loadProfile
}

module.exports = { registerProfileHandlers }
