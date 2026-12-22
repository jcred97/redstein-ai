const fs = process.versions.electron ? require('original-fs').promises : require('node:fs/promises')
const { exploreRepository, contextHeader, jsonLimit } = require('./repository-exploration.cjs')
const { createRepositoryAccess } = require('./repository-access.cjs')
const { createRepositoryTools } = require('./repository-tools.cjs')
const { toolTimeoutMs } = require('../repository-limits.cjs')
const { randomUUID } = require('node:crypto')
const fileNames = new Intl.Collator(undefined, { numeric: true })
const previewLimit = 256 * 1024

function validFolder(path) {
  if (typeof path !== 'string' || path.length > 32767 || !/^[a-z]:\\/i.test(path)) return false
  return path.slice(3).split('\\').every(part =>
    part && !/[<>:"/|?*\x00-\x1f]|[. ]$/.test(part)
    && !/^(con|conin\$|conout\$|aux|nul|prn|com[1-9¹²³]|lpt[1-9¹²³])\s*(?:\.|$)/i.test(part))
}

async function checkedTarget(source, relative, kind, active = () => true) {
  if (typeof relative !== 'string' || relative.includes('\\') || relative.length > 32767) return null
  if (kind === 'file' && !relative) return null
  const target = relative ? source + '\\' + relative.replaceAll('/', '\\') : source
  if (!validFolder(target)) return null

  let current = target.slice(0, 2)
  let file
  for (const part of target.slice(3).split('\\')) {
    if (!active()) return null
    current += '\\' + part
    const info = await fs.lstat(current, { bigint: true })
    if (info.isSymbolicLink()) return null
    if (kind === 'file' && current === target) {
      if (!info.isFile() || info.nlink !== 1n) return null
      file = info
    } else if (!info.isDirectory()) return null
  }
  if (!active()) return null
  const canonical = await fs.realpath(target)
  if (canonical.toLowerCase() !== target.toLowerCase()) return null
  return { target, canonical, file }
}

async function listFolder(source, relative, limit, active = () => true) {
  const invalid = { error: 'Choose a folder inside the selected source folder.' }
  const folder = await checkedTarget(source, relative, 'directory', active)
  if (!folder || !active()) return invalid
  const { target, canonical } = folder
  let children
  let limited = false
  if (limit === undefined) {
    children = await fs.readdir(target, { withFileTypes: true })
  } else {
    children = []
    const directory = await fs.opendir(target)
    if (!active()) {
      await directory.close()
      return invalid
    }
    for await (const child of directory) {
      if (!active()) return invalid
      if (children.length === limit) {
        limited = true
        break
      }
      children.push(child)
    }
  }
  if (!active() || await fs.realpath(target) !== canonical || !active()) return invalid

  const entries = children
    .filter(child => (child.isDirectory() || child.isFile()) && validFolder(target + '\\' + child.name))
    .map(child => ({ name: child.name, kind: child.isDirectory() ? 'directory' : 'file' }))
  entries.sort((a, b) => a.kind.localeCompare(b.kind) || fileNames.compare(a.name, b.name))
  return limit === undefined ? { entries } : { entries, limited, scanned: children.length }
}

async function previewFile(source, relative, active = () => true) {
  const invalid = { error: 'Choose a regular file inside the selected source folder.' }
  const tooLarge = { error: 'Preview supports files up to 256 KiB.' }
  const unsupported = { error: 'Preview supports UTF-8 text files only.' }
  const checked = await checkedTarget(source, relative, 'file', active)
  if (!checked || !active()) return invalid
  const { target, canonical, file } = checked
  if (file.size > previewLimit) return tooLarge

  const handle = await fs.open(target, 'r')
  try {
    if (!active()) return invalid
    const opened = await handle.stat({ bigint: true })
    if (!active() || !opened.isFile() || opened.nlink !== 1n || opened.dev !== file.dev || opened.ino !== file.ino
      || await fs.realpath(target) !== canonical) return invalid
    const buffer = Buffer.alloc(previewLimit + 1)
    let length = 0
    while (length <= previewLimit) {
      if (!active()) return invalid
      const { bytesRead } = await handle.read(buffer, length, buffer.length - length)
      if (!bytesRead) break
      length += bytesRead
    }
    if (length > previewLimit) return tooLarge
    if (!active() || await fs.realpath(target) !== canonical || !active()) return invalid
    try {
      const text = new TextDecoder('utf-8', { fatal: true }).decode(buffer.subarray(0, length))
      return /[\x00-\x08\x0b\x0e-\x1f\x7f-\x9f]/.test(text) ? unsupported : { text }
    } catch {
      return unsupported
    }
  } finally {
    await handle.close()
  }
}

function validLogo(logo) {
  return logo == null || (typeof logo === 'string'
    && /^(icon:[a-z-]{1,32}:(gray|red|orange|yellow|green|blue|purple|pink)|emoji:[a-z-]{1,32})$/.test(logo))
}

function projectSettings({ id, name, paths, logo }) {
  return logo ? { id, name, paths, logo } : { id, name, paths }
}

function validProject(project, id) {
  return project?.id === id && !project.error && typeof project.name === 'string' && project.name.trim()
    && Array.isArray(project.paths) && project.paths.every(validFolder) && validLogo(project.logo)
}

async function readCodingContext(projectId, contextFiles, desktopRequest, trusted) {
  const invalid = { error: 'Check the attached files and their source folders before sending.' }
  if (!trusted() || !Array.isArray(contextFiles) || !contextFiles.length) return invalid
  if (contextFiles.length > 10) return { error: 'Attach up to 10 files per message.' }
  try {
    const id = projectId.toLowerCase()
    const saved = await desktopRequest('projects/' + id + '/repository?workspace=coding')
    if (!trusted() || !validProject(saved, id)) return invalid
    const seen = new Set()
    for (const file of contextFiles) {
      if (!file || typeof file !== 'object' || Array.isArray(file) || Object.keys(file).length !== 3 ||
          !Object.hasOwn(file, 'reviewedText') || typeof file.reviewedText !== 'string' ||
          !Object.hasOwn(file, 'source') || !Object.hasOwn(file, 'path') || !saved.paths.includes(file.source) ||
          typeof file.path !== 'string' || !file.path || file.path.length > 32767 || file.path.includes('\\')) return invalid
      const target = file.source + '\\' + file.path.replaceAll('/', '\\')
      if (!validFolder(target) || seen.has(target.toLowerCase())) return invalid
      seen.add(target.toLowerCase())
    }

    const entries = []
    let length = 2
    for (const { source, path, reviewedText } of contextFiles) {
      const file = await previewFile(source, path)
      if (!trusted()) return invalid
      if (file.error) return { error: 'Cannot send an attached file. ' + file.error }
      if (file.text !== reviewedText) {
        return { error: 'An attached file changed. Review the files again before sending.' }
      }
      const entry = JSON.stringify({ source: saved.paths.indexOf(source) + 1, path, text: file.text })
      length += entry.length + (entries.length ? 1 : 0)
      if (length > jsonLimit) {
        return { error: 'Attached files exceed 48,000 formatted characters. Remove a file or choose smaller files.' }
      }
      entries.push(entry)
    }
    return { context: contextHeader + '[' + entries.join(',') + ']' }
  } catch {
    return { error: 'Could not read the attached files. Review them before sending.' }
  }
}

function validLabel(value) {
  return typeof value === 'string' && value && value.trim() === value && Array.from(value).length <= 80
}

function organizationChange(change) {
  if (!change || typeof change !== 'object' || Array.isArray(change) || Object.keys(change).length !== 1) return null
  if (Object.hasOwn(change, 'pinned') && typeof change.pinned === 'boolean') return { pinned: change.pinned }
  if (!Object.hasOwn(change, 'section')) return null
  const section = typeof change.section === 'string' ? change.section.trim() : change.section
  return section === null || validLabel(section) ? { section } : null
}

function registerRepositoryHandlers({
  ipcMain, window, dialog, desktopRequest, isChatId, chatGPTSignIn, supportsRepositoryTools = () => false,
}) {
  const permissions = createRepositoryAccess({ desktopRequest, chatGPTSignIn, checkedTarget, isChatId })
  const pending = new Map()
  const authorizing = new Map()
  const revoking = new Set()
  const edits = new Map()
  const drafts = new Map()
  const explorations = new Map()
  function invalidate(id) {
    explorations.delete(id)
    for (const [chatId, grant] of pending) {
      if (grant.id === id) pending.delete(chatId)
    }
  }

  function discard(input) {
    const grant = pending.get(input.chatId)
    if (grant && grant.accessId === input.accessId) pending.delete(input.chatId)
  }

  async function context(input, trusted) {
    const { projectId, chatId, contextFiles, accessId } = input
    if (accessId === undefined) {
      return readCodingContext(projectId, contextFiles, desktopRequest, trusted)
    }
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
        const saved = await desktopRequest('projects/' + projectId + '/repository?workspace=coding')
        if (!current() || !validProject(saved, projectId) ||
            grant.sources.some((source, index) => source && saved.paths[index] !== source)) return false
        await grant.recheck(saved)
        return current()
      } catch {
        return false
      }
    }
    if (!await allowed()) return denied
    const numbers = grant.sources.flatMap((source, index) => source ? [index + 1] : [])
    const executeTool = createRepositoryTools({
      sources: grant.sources, previewFile, listFolder, active: current, deadline,
      async verify() {
        if (!await allowed()) throw new Error('Repository permission expired.')
      },
    })
    return {
      context: 'Approved repository source numbers: ' + numbers.join(', '), allowed, executeTool,
      toolDeadline: deadline, toolActive: current,
    }
  }

  function clearSelections() {
    edits.clear()
    drafts.clear()
    explorations.clear()
    pending.clear()
  }
  window.webContents.on('did-start-navigation', details => {
    if (details.isMainFrame && !details.isSameDocument) clearSelections()
  })
  window.webContents.on('render-process-gone', clearSelections)

  function handle(action, parameterCount = 0, sessions = edits) {
    ipcMain.handle('coding-repository-' + action, async (event, projectId, ...args) => {
      const trusted = () => !window.isDestroyed() && event.senderFrame === window.webContents.mainFrame
      if (!trusted() || !isChatId(projectId) || args.length !== parameterCount) {
        return { error: 'Invalid Coding project request.' }
      }
      const id = projectId.toLowerCase()
      if (action === 'organize' || action === 'archive-chats') {
        try {
          if (action === 'archive-chats') {
            const result = await desktopRequest('projects/' + id + '/archive-chats?workspace=coding', { method: 'POST' })
            if (!trusted() || result?.error || !Array.isArray(result?.archivedIds) || !result.archivedIds.every(isChatId)) {
              return { error: 'Could not archive the project chats.' }
            }
            return { archivedIds: result.archivedIds }
          }
          const change = organizationChange(args[0])
          if (!change) return { error: 'Invalid project organization change.' }
          const project = await desktopRequest('projects/' + id + '/organization?workspace=coding', {
            method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(change),
          })
          if (!trusted() || project?.error || project?.id !== id || !validLabel(project.name)
            || typeof project.pinned !== 'boolean' || !(project.section === null || validLabel(project.section))) {
            return { error: 'Could not organize the Coding project.' }
          }
          return { id, name: project.name, pinned: project.pinned, section: project.section }
        } catch {
          return { error: 'Could not update the Coding project. Try again.' }
        }
      }
      const route = 'projects/' + id + '/repository?workspace=coding'
      if (action === 'access' || action === 'trust' || action === 'revoke-trust') {
        const error = { error: 'Could not verify repository permissions. Check the project and connection.' }
        if (revoking.has(id)) return error
        try {
          if (action === 'revoke-trust') {
            revoking.add(id)
            invalidate(id)
            await authorizing.get(id)?.catch(() => {})
          }
          const saved = await desktopRequest(route)
          if (!trusted() || !validProject(saved, id)) return error
          const method = action === 'revoke-trust' ? 'revokeTrust' : action
          const result = await permissions[method](saved, args[0])
          return trusted() ? result : error
        } catch {
          return error
        } finally {
          if (action === 'revoke-trust') revoking.delete(id)
        }
      }
      if (action === 'explore' || action === 'agent-explore' || action === 'cancel-explore') {
        const [requestId, sources, question, manual, approval] = args
        const invalid = { error: 'Check the project and selected folders before exploring.' }
        if (!isChatId(requestId)) return invalid
        if (action === 'cancel-explore') {
          return { cancelled: explorations.get(id)?.requestId === requestId && explorations.delete(id) }
        }
        if (explorations.has(id) || !Array.isArray(sources) || !sources.length ||
            new Set(sources).size !== sources.length || typeof question !== 'string' || !question.trim() ||
            !Array.isArray(manual) || manual.length >= 10) return invalid

        if (action === 'agent-explore') {
          if (!isChatId(approval?.chatId) || !approval.destination || manual.length ||
              authorizing.has(id) || revoking.has(id)) return invalid
          if (!supportsRepositoryTools(approval.destination.connection)) {
            return { error: 'Repository tools are unavailable for this connection. Choose Review files to continue.' }
          }
        }
        const run = { requestId }
        explorations.set(id, run)
        const active = () => explorations.get(id) === run && trusted()
        const progress = counts => {
          if (active()) window.webContents.send('coding-repository-progress', { ...counts, requestId })
        }
        try {
          const saved = await desktopRequest(route)
          if (!active() || !validProject(saved, id) ||
              !sources.every(source => saved.paths.includes(source)) ||
              !manual.every(file => saved.paths.includes(file?.source) && typeof file.path === 'string' &&
                !file.path.includes('\\') && validFolder(file.source + '\\' + file.path.replaceAll('/', '\\')))) return invalid
          if (approval) {
            let recheck
            const authorization = permissions.authorize(saved, sources, approval, active)
            authorizing.set(id, authorization)
            try {
              recheck = await authorization
            } finally {
              authorizing.delete(id)
            }
            if (!active()) return invalid
            const latest = await desktopRequest(route)
            if (!active() || !validProject(latest, id) ||
                saved.paths.some((path, index) => sources.includes(path) && latest.paths[index] !== path)) return invalid
            await recheck(latest)
            if (!active()) return invalid
            const accessId = randomUUID()
            const { chatId, destination } = approval
            const grant = {
              id, accessId, destination, question: question.trim(), recheck,
              sources: saved.paths.map(path => sources.includes(path) ? path : null),
            }
            pending.set(chatId, grant)
            setTimeout(() => {
              if (pending.get(chatId)?.accessId === accessId) pending.delete(chatId)
            }, 120000).unref()
            return { accessId }
          }
          const result = await exploreRepository({
            sources, savedPaths: saved.paths, question, manual, active, progress, listFolder, previewFile,
          })
          return active() ? result : { error: 'Exploration cancelled.' }
        } catch {
          if (approval) return { error: 'Could not verify access. Reopen Explore and check the folders and account.' }
          return { error: 'Could not explore the selected folders. Check folder access and try again.' }
        } finally {
          if (explorations.get(id) === run) explorations.delete(id)
        }
      }
      if (action === 'sources' || action === 'list' || action === 'preview') {
        try {
          const saved = await desktopRequest(route)
          if (!trusted() || !validProject(saved, id)) return { error: 'Could not load the Coding project.' }
          if (action === 'sources') return { paths: saved.paths }
          const [source, relative] = args
          if (!saved.paths.includes(source)) return { error: 'Choose a saved source folder.' }
          const result = action === 'preview' ? await previewFile(source, relative) : await listFolder(source, relative)
          return trusted() ? result : { error: 'Invalid Coding project request.' }
        } catch {
          if (action === 'preview') return { error: 'Could not preview this file. Check that it exists and you have access.' }
          return { error: 'Could not open this folder. Check that it exists and you have access.' }
        }
      }
      if (action === 'discard' || action === 'discard-new') {
        sessions.delete(id)
        return { discarded: true }
      }

      let edit = action === 'read' ? { busy: false } : sessions.get(id)
      if (!edit && action === 'choose-new') edit = { busy: false, allowed: new Set() }
      const expired = { error: sessions === drafts ? 'Choose source folders again.' : 'Reopen project settings and try again.' }
      if (!edit || edit.busy || (action !== 'read' && !edit.allowed)) return expired
      sessions.set(id, edit)
      edit.busy = true
      const current = () => trusted() && sessions.get(id) === edit
      try {
        if (action === 'read') {
          const saved = await desktopRequest(route)
          if (!current()) return expired
          if (!validProject(saved, id)) return { error: 'Could not load the Coding project.' }
          edit.allowed = new Set(saved.paths)
          return projectSettings(saved)
        }
        if (action === 'choose' || action === 'choose-new') {
          const result = await dialog.showOpenDialog(window, {
            title: 'Add source folder', properties: ['openDirectory'],
          })
          if (!current()) return expired
          if (result.canceled) return { cancelled: true }
          if (result.filePaths.length !== 1 || !validFolder(result.filePaths[0])) {
            return { error: 'Choose a folder on a local drive, below the drive root.' }
          }
          const path = result.filePaths[0]
          edit.allowed.add(path)
          return { path }
        }
        if (action === 'remove') {
          invalidate(id)
          const result = await desktopRequest('projects/' + id + '?workspace=coding', { method: 'DELETE' })
          if (!current()) return expired
          if (result?.deleted !== true || result.error) {
            return { error: result?.error === 'Move or delete all chats, including archived chats, before deleting this project.'
              ? result.error : 'Could not remove the Coding project.' }
          }
          edits.delete(id)
          return { deleted: true }
        }

        const [value, paths, logo] = args
        const creating = action === 'create'
        if (!validLogo(logo) || (creating && !logo)) return { error: 'Choose a valid project logo.' }
        const name = typeof value === 'string' ? value.trim() : ''
        if (!name || Array.from(name).length > 80) return { error: 'Enter a project name of 1 to 80 characters.' }
        if (!Array.isArray(paths) || (creating && !paths.length) || !Array.from(paths).every(path => edit.allowed.has(path))) {
          return { error: 'Choose source folders using Add folder.' }
        }
        if (new Set(paths.map(path => path.toLowerCase())).size !== paths.length) {
          return { error: 'Choose each source folder only once.' }
        }
        if (!creating) invalidate(id)
        const updated = await desktopRequest(creating ? 'projects?workspace=coding' : route, {
          method: creating ? 'POST' : 'PUT', headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(creating ? { name, logo, paths } : { name, paths, logo }),
        })
        if (!current()) return expired
        const valid = creating
          ? isChatId(updated?.id) && !updated.error && validLabel(updated.name) && updated.logo === logo
          : validProject(updated, id)
        if (!valid) {
          return { error: updated?.error === 'A project with that name already exists.'
            ? updated.error : 'Could not save the Coding project.' }
        }
        sessions.delete(id)
        return creating ? { id: updated.id, name: updated.name, logo } : projectSettings(updated)
      } catch {
        return { error: 'Could not access the Coding project. Try again.' }
      } finally {
        edit.busy = false
      }
    })
  }
  handle('choose-new', 0, drafts)
  handle('discard-new', 0, drafts)
  handle('create', 3, drafts)
  handle('sources')
  handle('access', 1)
  handle('trust')
  handle('revoke-trust')
  handle('agent-explore', 5)
  handle('explore', 4)
  handle('cancel-explore', 1)
  handle('list', 2)
  handle('preview', 2)
  handle('read')
  handle('choose')
  handle('save', 3)
  handle('organize', 1)
  handle('archive-chats')
  handle('discard')
  handle('remove')
  return { context, discard }
}

module.exports = { registerRepositoryHandlers, validLogo, readCodingContext }
