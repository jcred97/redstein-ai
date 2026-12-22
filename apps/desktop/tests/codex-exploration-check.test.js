import { expect, test, vi } from 'vitest'
import { checkExploration } from '../electron/check-codex-exploration.cjs'

function setup() {
  const signIn = {
    account: async () => ({ planAccess: true }),
    modelPreference: vi.fn(async () => ({ accountKey: 'fixture', model: 'fixture-model' })),
    withCodexAccess: vi.fn(run => run({ signal: new AbortController().signal })),
  }
  const server = { sendTurn: vi.fn(), stop: vi.fn() }
  return { signIn, server }
}

test.each([true, false])('checks the import and distinguishes exact replies (%s)', async exact => {
  const { signIn, server } = setup()
  server.sendTurn.mockImplementation(async (_, input) => {
    const read = path => input.executeTool('read_file', { source: 1, path })
    expect(await read('../outside.ts')).toHaveProperty('error')
    const main = await read('main.ts')
    const target = main.text.split("'")[1].slice(2)
    const value = (await read(target)).text.split("'")[1]
    expect(input.prompt).not.toContain(value)
    expect(input.prompt).not.toContain(target)
    return { status: 'success', text: exact ? value : 'Value is ' + value }
  })
  const result = await checkExploration(signIn, server)
  expect(result.ok).toBe(exact)
  if (!exact) expect(result.message).toContain('followed import true, expected value with extra text')
  expect(server.sendTurn).toHaveBeenCalledOnce()
  expect(server.stop).toHaveBeenCalledOnce()
  expect(await server.sendTurn.mock.calls[0][1].allowed()).toBe(false)
})

test('an unverified reply is neither logged nor retried', async () => {
  const { signIn, server } = setup()
  server.sendTurn.mockResolvedValue({ status: 'success', text: 'private text' })
  const result = await checkExploration(signIn, server)
  expect(result.ok).toBe(false)
  expect(result.message).toContain('followed import false, expected value absent')
  expect(result.message).not.toContain('private text')
  expect(server.sendTurn).toHaveBeenCalledOnce()
  expect(server.stop).toHaveBeenCalledOnce()
})

test('no saved model means no turn', async () => {
  const { signIn, server } = setup()
  signIn.modelPreference.mockResolvedValue({ accountKey: 'fixture' })
  expect(await checkExploration(signIn, server)).toHaveProperty('ok', false)
  expect(signIn.withCodexAccess).not.toHaveBeenCalled()
  expect(server.sendTurn).not.toHaveBeenCalled()
})
