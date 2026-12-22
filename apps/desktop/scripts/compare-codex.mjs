import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { existsSync } from 'node:fs'
import { createRepositoryAccess } from '../electron/ipc/repository-access.cjs'
import { once } from 'node:events'
import { mkdir, mkdtemp, readFile, realpath, rm, writeFile } from 'node:fs/promises'
import { createServer } from 'node:http'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { createInterface } from 'node:readline'
import { fileURLToPath } from 'node:url'
import { findBundledCodex, matchesPinnedCli } from '../electron/codex/executable.cjs'
import { createTextTurn } from '../electron/codex/turn.cjs'
import { createRepositoryTools, repositoryTools } from '../electron/ipc/repository-tools.cjs'
import { createImportFixture } from './import-fixture.mjs'

const executable = await findBundledCodex(fileURLToPath(new URL('../build/resources', import.meta.url)))
assert(executable && await matchesPinnedCli(executable), 'Stage the pinned CLI with npm.cmd run bundle:codex')
const model = 'gpt-5.4'
const provider = 'openai_chatgpt_plan'
const json = JSON.stringify
const marker = 'SKILL_BODY_729'
const evidence = 'FILE_RESULT_853'
const mcpResult = 'MCP_RESULT_613'

const mock = String.raw`
require('node:fs').writeFileSync(require('node:path').join(__dirname, 'started'), 'yes')
const lines = require('node:readline').createInterface({ input: process.stdin })
lines.on('line', line => {
  const { id, method, params } = JSON.parse(line)
  if (id == null) return
  let result = {}
  if (method === 'initialize') result = {
    protocolVersion: params.protocolVersion, capabilities: { tools: {} },
    serverInfo: { name: 'fixture', version: '1.0.0' },
  }
  if (method === 'tools/list') result = { tools: [{
    name: 'ping', description: 'Return a fixture marker', inputSchema: { type: 'object', properties: {} },
    annotations: { readOnlyHint: true, destructiveHint: false, openWorldHint: false },
  }] }
  if (method === 'tools/call' && params.name === 'ping')
    result = { content: [{ type: 'text', text: 'MCP_RESULT_613' }] }
  console.log(JSON.stringify({ jsonrpc: '2.0', id, result }))
})
`

function respond(res, call, round, answer = 'Done') {
  res.writeHead(200, { 'Content-Type': 'text/event-stream' })
  const id = 'resp_' + round
  function send(type, fields) {
    res.write('event: ' + type + '\ndata: ' + json({ type, ...fields }) + '\n\n')
  }
  send('response.created', { response: { id, status: 'in_progress' } })
  const item = call ? { type: 'function_call', id: 'fc_' + round, call_id: 'call_' + round,
    name: call.name, namespace: call.namespace, arguments: json(call.args) }
    : { type: 'message', id: 'msg_final', role: 'assistant', content: [{ type: 'output_text', text: answer }] }
  send('response.output_item.added', { output_index: 0, item })
  send('response.output_item.done', { output_index: 0, item })
  send('response.completed', { response: { id, status: 'completed', output: [item] } })
  res.end()
}

function followImport(res, input, round) {
  function read(path, line) {
    respond(res, { name: 'read_file', args: { source: 1, path, startLine: line, endLine: line } }, round)
  }
  if (round === 1) return read('main.ts', 1)
  const result = input.findLast(item => item.type === 'function_call_output')
  assert.equal(result.call_id, 'call_' + (round - 1))
  const output = result.output
  const file = JSON.parse(typeof output === 'string' ? output : output[0].text)
  assert.equal(file.limited, false)
  if (round === 2) {
    assert.equal(file.path, 'main.ts')
    assert.equal(file.startLine, 1)
    const match = file.text.match(/from '\.\/(lib\/\w+\.ts)'/)
    assert(match, 'Expected a relative import in the first read')
    return read(match[1], 2)
  }
  assert.equal(round, 3)
  const value = file.text.match(/export const value = '(\w+)'/)
  assert(value, 'Expected a definition in the second read')
  respond(res, null, round, 'main.ts:1 imports ' + value[1] + ' from ' + file.path + ':' + file.startLine)
}

async function checkAccess(source, repo, allowedPaths) {
  const project = { id: 'fixture', paths: [source, repo] }
  const destination = { connection: 'chatgpt', accountKey: 'synthetic' }
  let trust = null
  const access = createRepositoryAccess({
    isChatId: id => ['fixture', 'synthetic'].includes(id),
    chatGPTSignIn: { modelPreference: async () => destination, account: async () => ({ planAccess: true }) },
    checkedTarget: async target => ({ target, canonical: await realpath(target) }),
    desktopRequest: async (_, options) => {
      if (options?.method === 'PUT') trust = JSON.parse(options.body)
      if (options?.method === 'DELETE') trust = null
      return { trust }
    },
  })
  const { identity } = await access.access(project, destination)
  const approval = { identity, destination, mode: 'trust' }
  await assert.rejects(access.authorize(project, [source], approval))
  const recheck = await access.authorize(project, [source], { ...approval, cloudConsent: true })
  const verify = () => recheck(project)
  let active = true
  let reads = 0
  let afterRead = async () => {}
  const execute = createRepositoryTools({
    sources: [source], active: () => active, verify,
    previewFile: async (dir, path) => {
      reads++
      assert.equal(dir, source)
      assert.equal(path, 'sample.txt')
      const text = await readFile(join(dir, path), 'utf8')
      await afterRead()
      return { text }
    },
  })
  const args = { source: 1, path: 'sample.txt' }
  for (const [name, input] of [
    ['read_file', { ...args, source: 2 }], ['read_file', { ...args, path: '../outside.txt' }],
    ['read_file', { ...args, path: '.env' }], ['write_file', args], ['exec_command', args],
  ]) assert((await execute(name, input)).error)
  assert.equal(reads, 0)
  assert(json(await execute('read_file', args)).includes(evidence))
  afterRead = async () => { active = false }
  const stopped = await execute('read_file', args)
  assert(stopped.error && !json(stopped).includes(evidence))
  active = true
  afterRead = () => access.revokeTrust(project)
  const revoked = await execute('read_file', args)
  assert(revoked.error && !json(revoked).includes(evidence))
  assert((await execute('read_file', args)).error)
  assert.equal(reads, 3)
  await assert.rejects(verify())
  console.log('Electron controls passed')
  const once = await access.authorize(project, [source], { ...approval, mode: 'once', cloudConsent: true })
  const turnReads = []
  const executeTool = createRepositoryTools({
    sources: [source], active: () => true, verify: () => once(project),
    previewFile: async (dir, path) => {
      assert.equal(dir, source)
      assert(allowedPaths.includes(path))
      turnReads.push(path)
      return { text: await readFile(join(dir, path), 'utf8') }
    },
  })
  const allowed = () => once(project).then(() => true, () => false)
  return { executeTool, allowed, turnReads }
}

async function compare(label, root, variant) {
  const isolated = ['reviewed', 'isolated'].includes(label)
  const dynamic = ['combined', 'isolated'].includes(label)
  const home = join(root, 'home')
  const repo = join(root, 'repo')
  const source = join(repo, 'approved')
  const codex = join(home, '.codex')
  const skill = join(label === 'user' ? codex : join(repo, '.agents'), 'skills', 'sample')
  for (const dir of [codex, join(repo, '.git'), source, skill]) await mkdir(dir, { recursive: true })
  await writeFile(join(skill, 'SKILL.md'), '---\nname: sample\ndescription: Fixture skill\n---\n' + marker)
  await writeFile(join(source, 'sample.txt'), evidence)
  await writeFile(join(source, '.env'), 'SENSITIVE_523')
  await writeFile(join(repo, 'outside.txt'), 'OUTSIDE_823')
  await writeFile(join(home, 'mock.cjs'), mock)

  const fixture = variant && await createImportFixture(source, variant)
  const allowedPaths = fixture ? ['main.ts', 'lib/alpha.ts', 'lib/beta.ts'] : ['sample.txt']
  const expectedReads = fixture ? ['main.ts', fixture.target] : dynamic ? ['sample.txt'] : []
  const { executeTool, allowed, turnReads } = await checkAccess(source, repo, allowedPaths)
  const calls = []
  const requests = []
  const rpc = []
  let providerError
  const server = createServer((req, res) => {
    simulate(req, res).catch(error => {
      providerError = error
      res.writeHead(400).end()
    })
  })
  async function simulate(req, res) {
    if (!req.url.endsWith('/responses')) return res.writeHead(404).end()
    let raw = ''
    for await (const chunk of req) raw += chunk
    const body = JSON.parse(raw)
    const names = body.tools.map(t => t.name ?? t.type)
    if (!requests.length) {
      console.log(label, names.join(', '), 'skill body', raw.includes(marker))
      if (isolated) {
        assert.deepEqual(names, dynamic ? ['list_directory', 'read_file', 'search_code'] : [])
        assert(!raw.includes('Fixture skill'))
      }
      else assert(names.includes('exec_command') && names.includes('mcp__fixture'))
      assert.equal(raw.includes(marker), !isolated)
      assert(!raw.includes(evidence) && !raw.includes(mcpResult))
      if (dynamic && !fixture) calls.push({ name: 'read_file', args: { source: 1, path: 'sample.txt' } })
      if (names.includes('mcp__fixture')) calls.push({ namespace: 'mcp__fixture', name: 'ping', args: {} })
    }
    if (isolated) assert(!raw.includes(marker) && !raw.includes(mcpResult))
    assert(!/SENSITIVE_523|OUTSIDE_823/.test(raw))
    requests.push(raw)
    if (fixture) {
      assert(!raw.includes(fixture.otherMarker))
      if (requests.length === 1) assert(!/lib\/(alpha|beta)\.ts/.test(raw))
      if (requests.length < 3) assert(!raw.includes(fixture.marker))
      return followImport(res, body.input, requests.length)
    }
    respond(res, calls.shift(), requests.length)
  }
  server.listen(0, '127.0.0.1')
  await once(server, 'listening')
  let child
  try {
    const url = 'http://127.0.0.1:' + server.address().port + '/v1'
    await writeFile(join(codex, 'config.toml'), [
      'model_provider=' + json(provider), 'analytics.enabled=false', 'check_for_update_on_startup=false',
      '[model_providers.' + provider + ']', 'name="Comparison"', 'base_url=' + json(url),
      'env_key="FIXTURE_TOKEN"', 'wire_api="responses"', 'supports_websockets=false',
      '[projects.' + json(repo) + ']', 'trust_level="trusted"',
      '[mcp_servers.fixture]', 'command=' + json(process.execPath),
      'args=[' + json(join(home, 'mock.cjs')) + ']', 'default_tools_approval_mode="approve"',
    ].join('\n'))
    const win = process.env.SystemRoot
    child = spawn(executable, ['app-server', '--stdio'], {
      cwd: repo, windowsHide: true, stdio: ['pipe', 'pipe', 'ignore'],
      env: { CODEX_HOME: codex, USERPROFILE: home, HOME: home, TEMP: home, TMP: home,
        APPDATA: home, LOCALAPPDATA: home, PATH: join(win, 'System32'), SystemRoot: win, WINDIR: win,
        FIXTURE_TOKEN: 'synthetic', HTTPS_PROXY: 'http://127.0.0.1:1', NO_PROXY: '127.0.0.1' },
    })
    const lines = createInterface({ input: child.stdout })[Symbol.asyncIterator]()
    function send(msg) { child.stdin.write(json(msg) + '\n') }
    async function receive() {
      const { value, done } = await lines.next()
      assert(!done, 'App Server closed')
      return JSON.parse(value)
    }
    async function request(id, method, params) {
      send({ id, method, params })
      while (true) {
        const msg = await receive()
        if (msg.method && msg.id != null) throw Error(msg.method)
        if (msg.id !== id) continue
        if (msg.error) throw Error(method + ' ' + msg.error.message)
        return msg.result
      }
    }
    const timer = setTimeout(() => child.kill(), 30000)
    child.once('close', () => clearTimeout(timer))
    await request(1, 'initialize', { clientInfo: { name: 'Redstein', version: '0.1.0' },
      capabilities: { experimentalApi: true } })
    send({ method: 'initialized' })
    const config = (await request(2, 'config/read', {})).config
    assert.equal(config.model_provider, provider)
    assert.equal(config.model_providers[provider].base_url, url)
    const text = createTextTurn({
      model, instructions: 'Fixture test',
      prompt: fixture ? fixture.question + '\n\nApproved repository source numbers: 1' : 'Run fixture',
      ...(label === 'isolated' && { executeTool, allowed, repositoryTools }),
    }, provider)
    const params = isolated ? text.start.params : { model, ephemeral: true, cwd: repo,
      approvalPolicy: 'never', sandbox: 'read-only' }
    if (label === 'combined') {
      params.dynamicTools = repositoryTools
      params.developerInstructions = 'Read only approved fixture data.'
    }
    const result = await request(3, 'thread/start', params)
    const threadId = result.thread.id
    const turn = isolated ? text.handle({ id: 3, result }).request.params
      : { threadId, input: [{ type: 'text', text: 'Use $sample' }] }
    if (!isolated) {
      const list = await request(5, 'skills/list', { cwds: [repo] })
      const found = list.data[0].skills.find(s => s.name === 'sample')
      assert.equal(found?.scope, label === 'user' ? 'user' : 'repo')
      console.log('skill', found.scope)
      turn.input.push({ type: 'skill', name: 'sample', path: found.path })
    }
    const started = await request(4, 'turn/start', turn)
    if (isolated) assert.equal(text.handle({ id: 4, result: started }), undefined)
    while (true) {
      const message = await receive()
      const { id, method, params: p } = message
      const outcome = isolated ? text.handle(message) : undefined
      if (method === 'turn/completed') {
        if (providerError) throw providerError
        assert.equal(p.turn.status, 'completed')
        if (isolated) {
          assert.equal(outcome?.status, 'success')
          assert.equal(outcome.text, fixture ? 'main.ts:1 imports ' + fixture.marker + ' from ' + fixture.target + ':2' : 'Done')
          if (fixture) console.log(outcome.text)
        }
        assert.deepEqual(turnReads, expectedReads)
        assert.equal(existsSync(join(home, 'started')), !isolated)
        assert.equal(requests.length, 1 + expectedReads.length + Number(!isolated))
        if (dynamic && !fixture) {
          const output = JSON.parse(requests[1]).input.find(item => item.type === 'function_call_output')
          assert.equal(output.call_id, 'call_1')
          assert(json(output).includes(evidence))
        } else assert(!requests.some(s => s.includes(evidence)))
        assert.equal(requests.some(s => s.includes(mcpResult)), !isolated)
        assert.equal(rpc.length, expectedReads.length)
        console.log('completed', requests.length, 'requests, RPC IDs', rpc,
          'mock started', existsSync(join(home, 'started')))
        break
      }
      if (id == null) {
        assert.equal(outcome, undefined)
        continue
      }
      assert.equal(method, 'item/tool/call')
      assert(dynamic && p.threadId === threadId && p.turnId === started.turn.id)
      assert.equal(p.tool, 'read_file')
      assert.equal(p.callId, 'call_' + (rpc.length + 1))
      assert(!rpc.includes(id))
      assert.equal(p.arguments.path, expectedReads[rpc.length])
      rpc.push(id)
      if (isolated) {
        assert.equal(typeof outcome?.toolCall, 'function')
        const reply = await outcome.toolCall()
        assert.equal(reply.id, id)
        assert.equal(reply.result.success, true)
        send(reply)
      } else {
        assert.equal(label, 'combined')
        const output = await executeTool(p.tool, p.arguments)
        send({ id, result: { success: !output.error, contentItems: [{ type: 'inputText', text: json(output) }] } })
      }
    }
  } finally {
    if (child?.pid && child.exitCode === null && !child.signalCode) {
      const closed = once(child, 'close')
      child.stdin.end()
      const stop = setTimeout(() => child.kill(), 3000)
      await closed
      clearTimeout(stop)
    }
    server.close()
    server.closeAllConnections()
  }
}

async function run(label, variant) {
  const root = await realpath(await mkdtemp(join(tmpdir(), 'redstein-compare-')))
  try {
    await compare(label, root, variant)
  } finally {
    await rm(root, { recursive: true, force: true, maxRetries: 5 })
    assert(!existsSync(root))
  }
}

for (const label of ['reviewed', 'isolated', 'project', 'user', 'combined']) await run(label)
for (const variant of ['alpha', 'beta']) await run('isolated', variant)
