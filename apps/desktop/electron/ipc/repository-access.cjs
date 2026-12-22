const { createHash } = require('node:crypto')
const fs = process.versions.electron ? require('original-fs').promises : require('node:fs/promises')

const names = new Map([
  ['chatgpt', 'ChatGPT'], ['openai-api', 'OpenAI API'],
  ['ollama', 'Local Ollama'], ['ollama-uncensored', 'Uncensored Ollama'],
])

function check(condition) {
  if (!condition) throw new Error('Check repository access and the selected connection.')
}

function createRepositoryAccess({ desktopRequest, chatGPTSignIn, checkedTarget, isChatId }) {
  function request(project, action, options) {
    check(isChatId(project.id))
    return desktopRequest('projects/' + project.id + '/repository/' + action + '?workspace=coding', options)
  }

  async function account(project, destination) {
    const { connection, accountKey } = destination
    const name = names.get(connection)
    check(name)
    if (connection === 'chatgpt') {
      check(isChatId(accountKey))
      check(accountKey === (await chatGPTSignIn.modelPreference()).accountKey)
      const display = await chatGPTSignIn.account()
      const preference = await chatGPTSignIn.modelPreference()
      check(display?.planAccess && accountKey === preference.accountKey)
      return { connection, accountKey, label: name + ' · ' + (display.email || display.name || accountKey.slice(0, 8)) }
    }
    if (connection === 'openai-api') {
      const api = await request(project, 'api-identity')
      check(!api.error && typeof api.accountKey === 'string' && /^[a-f0-9]{64}$/.test(api.accountKey)
        && typeof api.label === 'string' && /^API key ending .{4}$/.test(api.label))
      return { connection, accountKey: api.accountKey, label: name + ' · ' + api.label }
    }
    return { connection, accountKey: null, label: name }
  }

  function identity(project, owner) {
    return createHash('sha256').update(JSON.stringify([project.id, owner.connection, owner.accountKey])).digest('hex')
  }

  async function folderIds(project, sources) {
    check(Array.isArray(sources) && sources.length && new Set(sources).size === sources.length
      && sources.every(source => project.paths.includes(source)))
    const ids = []
    for (const source of sources) {
      const folder = await checkedTarget(source, '', 'directory')
      check(folder)
      const info = await fs.lstat(folder.target, { bigint: true })
      check(info.isDirectory() && !info.isSymbolicLink() && info.ino && await fs.realpath(folder.target) === folder.canonical)
      ids.push([info.dev, info.ino, info.birthtimeNs].join(':'))
    }
    return ids
  }

  async function readTrust(project) {
    const result = await request(project, 'trust')
    check(!result.error)
    const grant = result.trust
    if (grant === null) return null
    check(names.has(grant.connection) && Array.isArray(grant.sources) && grant.sources.length
      && grant.sources.every(source => typeof source === 'string')
      && Array.isArray(grant.folders) && grant.folders.length === grant.sources.length)
    return grant
  }

  async function matches(project, grant, owner) {
    if (!grant || grant.connection !== owner.connection || grant.accountKey !== owner.accountKey) return false
    try {
      const current = await folderIds(project, grant.sources)
      return current.every((id, index) => id === grant.folders[index])
    } catch {
      return false
    }
  }

  async function access(project, destination) {
    const owner = await account(project, destination)
    const grant = await readTrust(project)
    const trusted = await matches(project, grant, owner) ? grant.sources : []
    return { identity: identity(project, owner), label: owner.label, trusted }
  }

  async function trust(project) {
    const grant = await readTrust(project)
    if (!grant) return { trust: null }
    const { sources, connection } = grant
    const owner = await account(project, grant).catch(() => null)
    const label = owner && await matches(project, grant, owner) ? owner.label : names.get(connection) + ' · inactive'
    return { trust: { sources, connection, label } }
  }

  async function revokeTrust(project) {
    const result = await request(project, 'trust', { method: 'DELETE' })
    check(!result.error && result.trust === null)
    return { trust: null }
  }

  async function authorize(project, sources, approval, active = () => true) {
    const { mode, destination, cloudConsent } = approval
    check(['once', 'trust', 'trusted'].includes(mode))
    const owner = await account(project, destination)
    check(identity(project, owner) === approval.identity)
    check(!owner.accountKey || mode === 'trusted' || cloudConsent === true)
    check(active())
    let folders
    const { connection, accountKey } = owner
    if (mode === 'trusted') {
      const saved = await readTrust(project)
      check(await matches(project, saved, owner) && sources.length && new Set(sources).size === sources.length
        && sources.every(source => saved.sources.includes(source)))
      folders = sources.map(source => saved.folders[saved.sources.indexOf(source)])
    } else {
      folders = await folderIds(project, sources)
    }
    if (mode === 'trust') {
      check(active())
      const result = await request(project, 'trust', {
        method: 'PUT', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ sources, connection, accountKey, folders }),
      })
      check(!result.error && result.trust)
    }

    async function recheck(latest) {
      check(latest.id === project.id)
      const current = await account(latest, destination)
      check(current.connection === connection && current.accountKey === accountKey)
      if (mode === 'once') {
        const ids = await folderIds(latest, sources)
        check(ids.every((id, i) => id === folders[i]))
      } else {
        const grant = await readTrust(latest)
        check(await matches(latest, grant, current)
          && sources.every((source, i) => grant.folders[grant.sources.indexOf(source)] === folders[i]))
      }
    }
    if (mode === 'trust') await recheck(project)
    check(active())
    return recheck
  }

  return { access, trust, revokeTrust, authorize }
}

module.exports = { createRepositoryAccess }
