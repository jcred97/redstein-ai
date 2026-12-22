import { expect, test, vi } from 'vitest'
import { runCodexAgent, supportsRepositoryTools } from '../electron/agents/codex-agent.cjs'
import { repositoryTools } from '../electron/ipc/repository-tools.cjs'

test('repository tools require an explicit ChatGPT connection', () => {
  expect(supportsRepositoryTools('chatgpt')).toBe(true)
  for (const connection of ['openai-api', 'ollama', 'ollama-uncensored', 'unknown', undefined, null]) {
    expect(supportsRepositoryTools(connection)).toBe(false)
  }
})

function start(overrides = {}) {
  const turn = new AbortController()
  const connection = new AbortController()
  const onUpdate = vi.fn()
  const send = vi.fn()
  runCodexAgent(send, { signal: connection.signal, accessToken: 'fixture' }, {
    signal: turn.signal, onUpdate, coding: true, api: false, model: 'test', prompt: 'Question',
    instructions: 'Test', repositoryTools, ...overrides,
  })
  const [plan, input] = send.mock.calls[0]
  return { turn, connection, onUpdate, plan, input }
}

test.each(['turn', 'connection'])('only forwards status and text until %s cancellation', source => {
  const run = start()
  const { input, plan, onUpdate } = run
  input.onDelta({ arguments: 'private' })
  input.onDelta('answer', { path: 'private' })
  input.onFinishing({ result: 'private' })
  run[source].abort()
  expect(plan.signal.aborted).toBe(true)
  input.onDelta('late')
  input.onFinishing()
  expect(onUpdate.mock.calls).toEqual([
    [{ status: 'requesting' }], [{ delta: 'answer' }], [{ status: 'finishing' }],
  ])
})

test('only the authorized Coding plan receives schemas and turn guards', () => {
  const repository = {
    executeTool: vi.fn(), allowed: vi.fn(), toolActive: vi.fn(), toolDeadline: 60000, accessId: 'private',
  }
  const { input } = start({ repository })
  expect(input).toMatchObject({
    repositoryTools, executeTool: repository.executeTool, allowed: repository.allowed,
    toolActive: repository.toolActive, toolDeadline: repository.toolDeadline,
  })
  expect(input).not.toHaveProperty('accessId')
  const api = start({ api: true, repository })
  expect(api.input.executeTool).toBe(repository.executeTool)
  expect(api.input).not.toHaveProperty('repositoryTools')
  const ask = start({ coding: false, repository })
  expect(ask.onUpdate).not.toHaveBeenCalled()
  expect(ask.input).not.toHaveProperty('onFinishing')
  for (const run of [ask, start({ repository: { prompt: 'reviewed' } }), start()]) {
    expect(run.input).not.toHaveProperty('executeTool')
    expect(run.input).not.toHaveProperty('repositoryTools')
  }
})
