const { randomUUID } = require('node:crypto')
const { mkdtemp, readFile, realpath, rm, writeFile } = require('node:fs/promises')
const { tmpdir } = require('node:os')
const { join } = require('node:path')
const { runCodexAgent, supportsRepositoryTools } = require('./agents/codex-agent.cjs')
const { createRepositoryTurns } = require('./agent-harness/repository-turns.cjs')
const { createRepositoryAccess } = require('./ipc/repository-access.cjs')
const { createRepositoryTools, repositoryTools } = require('./ipc/repository-tools.cjs')

async function runFixture(signIn, server, source, accountKey, model) {
  const destination = { connection: 'chatgpt', accountKey }
  const project = { id: randomUUID(), paths: [source] }
  const target = 'value-' + randomUUID().slice(0, 8) + '.ts'
  const value = randomUUID().replaceAll('-', '').slice(0, 16)
  const files = new Map([
    ['main.ts', "export { value } from './" + target + "'"],
    [target, "export const value = '" + value + "'"],
  ])
  for (const [path, text] of files) await writeFile(join(source, path), text, { flag: 'wx' })
  const reads = []
  const access = createRepositoryAccess({
    chatGPTSignIn: signIn,
    isChatId: id => id === accountKey || id === project.id,
    checkedTarget: async path => path === source && { target: source, canonical: source },
    desktopRequest: async () => ({ trust: null }),
  })
  const { identity } = await access.access(project, destination)
  const approval = { mode: 'once', chatId: randomUUID(), destination, identity, cloudConsent: true }
  const recheck = await access.authorize(project, project.paths, approval)
  const turns = createRepositoryTurns({
    loadProject: async id => id === project.id && project,
    createTools: scope => createRepositoryTools({
      ...scope,
      listFolder: async () => ({ entries: [] }),
      async previewFile(dir, path, active) {
        if (!active() || dir !== source || !files.has(path)) return {}
        const text = await readFile(join(source, path), 'utf8')
        if (!active() || text !== files.get(path)) return {}
        return { text }
      },
    }),
  })
  const question = 'Use read_file on main.ts from source 1, then use read_file on the file it references. ' +
    'Use no other tools. Reply with just the exported value, without quotes.'
  const grant = turns.issue({ project, sources: project.paths, question, approval, recheck })
  const input = { workspace: 'coding', projectId: project.id, chatId: approval.chatId, prompt: question,
    ...destination, ...grant }
  const controller = new AbortController()
  try {
    const repository = await turns.claim(input, () => !controller.signal.aborted)
    if (repository.error || !supportsRepositoryTools(destination.connection)) throw new Error()
    const execute = repository.executeTool
    repository.executeTool = async (name, args) => {
      const output = await execute(name, args)
      if (name === 'read_file' && output?.text && output.text === files.get(args.path)) reads.push(args.path)
      return output
    }
    const result = await signIn.withCodexAccess(async plan => {
      if (!await repository.allowed()) return { status: 'blocked' }
      return runCodexAgent(server.sendTurn, plan, {
        coding: true, api: false, model, repository, repositoryTools,
        signal: controller.signal, onUpdate() {},
        instructions: 'You are Redstein. Follow the user’s instructions for this isolated repository check.',
        prompt: question + '\n\n' + repository.context,
      })
    }, { turn: { accountKey, model }, loadModels: server.listModels })
    const followed = reads[0] === 'main.ts' && reads.includes(target)
    const reply = result.text?.trim() ?? ''
    const match = reply === value ? 'exact' : reply.includes(value) ? 'with extra text' : 'absent'
    const ok = result.status === 'success' && followed && match === 'exact'
    const status = ['blocked', 'timeout', 'interrupted', 'unauthorized', 'invalid', 'unverified', 'missing', 'success']
      .includes(result.status) ? result.status : 'failed'
    return { ok, message: ok ? 'Verified live ChatGPT exploration. Followed the import and returned the expected value.'
      : 'Exploration unverified. Turn status ' + status + ', successful reads ' + reads.length +
        ', followed import ' + followed + ', expected value ' + match + '.' }
  } finally {
    controller.abort()
    turns.clear()
  }
}

async function checkExploration(signIn, server) {
  let root
  try {
    const { accountKey, model } = await signIn.modelPreference(undefined, 'codex')
    if (!model) return { ok: false, message: 'Select a ChatGPT-plan Codex model in Coding first.' }
    root = await mkdtemp(join(tmpdir(), 'redstein-live-'))
    return await runFixture(signIn, server, await realpath(root), accountKey, model)
  } catch {
    return { ok: false, message: 'Could not verify exploration. Check Redstein sign-in and ChatGPT plan access.' }
  } finally {
    await server.stop()
    if (root) await rm(root, { recursive: true, force: true, maxRetries: 5 })
  }
}

module.exports = { checkExploration }
