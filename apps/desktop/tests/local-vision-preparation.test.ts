import { act, renderHook, screen } from '@testing-library/react'
import { expect, onTestFinished, test, vi } from 'vitest'
import type { Exchange } from '../src/bridge/chat'
import type { RuntimeStatus } from '../src/bridge/localModels'
import * as attachments from '../src/chat/attachments/attachmentFiles'
import { useLocalPreparation } from '../src/chat/session/useLocalPreparation'
import { setupDesktop } from './desktop'

const text = { phase: 'ready', id: 'gemma' } as const
const vision = { ...text, vision: true }

test('Ask Send preserves a simulated local image draft when the user declines or the projector is missing', async () => {
  localStorage.setItem('chat.connection', 'llama-cpp')
  const model = { id: text.id, name: 'Gemma', category: 'standard', redsteinStandard: true, visionSupported: true, status: 'available' }
  const switchModel = vi.fn().mockResolvedValue({ ...text, error: 'The vision projector is missing. Finish setup in Local settings.' })
  vi.stubGlobal('localModelLibrary', { list: async () => ({ models: [model] }), runtimeStatus: async () => text, switchModel })
  const confirm = vi.fn().mockReturnValueOnce(false).mockReturnValue(true)
  vi.stubGlobal('confirm', confirm)
  const picker = vi.spyOn(attachments, 'addFiles').mockResolvedValueOnce([
    { name: 'photo.png', mime: 'image/png', size: 1, image: new Blob(['x'], { type: 'image/png' }), width: 1, height: 1 },
  ])
  onTestFinished(() => { picker.mockRestore() })
  const { user, bridge } = setupDesktop()
  await screen.findByRole('button', { name: /Select model, current model Gemma/ })
  const draft = screen.getByRole('textbox', { name: 'Message Redstein' })
  await user.type(draft, 'What is shown?')
  await user.upload(screen.getByLabelText('Choose attachments'), new File(['x'], 'picker.txt'))
  const remove = await screen.findByRole('button', { name: 'Remove photo.png' })
  expect(confirm).not.toHaveBeenCalled()
  const send = screen.getByRole('button', { name: 'Send message' })
  await user.click(send)
  expect(confirm).toHaveBeenCalledExactlyOnceWith(expect.stringMatching(/Reload .* with vision/))
  expect(switchModel).not.toHaveBeenCalled()
  await user.click(send)
  await screen.findByText(/The vision projector is missing/)
  expect(switchModel).toHaveBeenCalledExactlyOnceWith(text.id, text.id, 'auto', true, expect.any(String))
  expect(draft).toHaveValue('What is shown?')
  expect(remove).toBeEnabled()
  expect(bridge.askLlama).not.toHaveBeenCalled()
  expect(bridge.askChatGPT).not.toHaveBeenCalled()
  expect(bridge.askRedstein).not.toHaveBeenCalled()
  expect(bridge.desktopChats.save).not.toHaveBeenCalled()
})

function setup(initial: RuntimeStatus = text, projectId?: string) {
  const choice = { connection: 'llama-cpp', model: text.id, displayName: 'Gemma' } as const
  const models = [
    { id: text.id, name: 'Gemma', category: 'standard', visionSupported: true, status: 'available' },
    { id: 'qwen', name: 'Qwen', category: 'uncensored', visionSupported: true, status: 'available' },
  ]
  const runtimeStatus = vi.fn().mockResolvedValueOnce(initial).mockResolvedValue(vision)
  const load = vi.fn().mockResolvedValue(vision)
  const switchModel = vi.fn().mockResolvedValue(vision)
  const cancelLoad = vi.fn().mockResolvedValue({ phase: 'idle' })
  const confirm = vi.fn(() => true)
  vi.stubGlobal('confirm', confirm)
  const list = vi.fn().mockResolvedValue({ models })
  vi.stubGlobal('localModelLibrary', { runtimeStatus, list, load, switchModel, cancelLoad })
  const send = vi.fn()
  const refresh = vi.fn()
  const history: Exchange[] = []
  const { result, rerender } = renderHook((question: string) =>
    useLocalPreparation(true, 'chat', question, history, choice, true, projectId), { initialProps: 'Private draft' })
  const prepare = (requireVision = true) => result.current.prepare(choice, send, refresh, requireVision)
  return { result, rerender, prepare, send, runtimeStatus, load, switchModel, cancelLoad, confirm, list, models }
}

test.each(['before', 'after'])('vision rechecks model capability %s loading, even for a default', async stage => {
  const { result, prepare, send, load, list, models } = setup({ phase: 'idle' })
  if (stage === 'after') list.mockResolvedValueOnce({ models })
  list.mockResolvedValueOnce({ models: [{ id: text.id, name: 'Gemma', category: 'standard', status: 'available', redsteinStandard: true }] })
  await act(() => prepare())
  expect(send).not.toHaveBeenCalled()
  expect(load).toHaveBeenCalledTimes(stage === 'before' ? 0 : 1)
  expect(result.current.error).toMatch(/model/i)
})

test('a cold vision request loads with vision and rechecks the running model before sending', async () => {
  const { prepare, runtimeStatus, send, load, switchModel, confirm } = setup({ phase: 'idle' })
  expect(load).not.toHaveBeenCalled()
  await act(() => prepare())
  expect(confirm).not.toHaveBeenCalled()
  expect(switchModel).not.toHaveBeenCalled()
  expect(load).toHaveBeenCalledExactlyOnceWith(text.id, 'auto', true, expect.any(String))
  expect(runtimeStatus).toHaveBeenCalledTimes(2)
  expect(send).toHaveBeenCalledOnce()
})

test('an idle text server is reloaded only after confirmation for this message', async () => {
  const { prepare, result, runtimeStatus, send, load, switchModel, confirm } = setup()
  confirm.mockReturnValueOnce(false)
  await act(() => prepare())
  expect(confirm).toHaveBeenCalledExactlyOnceWith('Reload Gemma with vision to send this message?')
  expect(switchModel).not.toHaveBeenCalled()
  expect(send).not.toHaveBeenCalled()
  expect(result.current.phase).toBe('idle')
  runtimeStatus.mockResolvedValueOnce({ ...text, vision: false })
  await act(() => prepare())
  expect(confirm).toHaveBeenCalledTimes(2)
  expect(switchModel).toHaveBeenCalledExactlyOnceWith(text.id, text.id, 'auto', true, expect.any(String))
  expect(load).not.toHaveBeenCalled()
  expect(send).toHaveBeenCalledOnce()
})

test('switching to another model requests vision even if the previous model already had it', async () => {
  const { prepare, switchModel, confirm, send } = setup({ ...vision, id: 'qwen' })
  await act(() => prepare())
  expect(confirm).toHaveBeenCalledExactlyOnceWith('Unload Qwen and switch to Gemma with vision to send this message?')
  expect(switchModel).toHaveBeenCalledExactlyOnceWith('qwen', text.id, 'auto', true, expect.any(String))
  expect(send).toHaveBeenCalledOnce()
})

test.each([true, false])('reuse the same vision server when vision is required=%s', async required => {
  const { prepare, send, load, switchModel, confirm } = setup(vision)
  await act(() => prepare(required))
  expect(confirm).not.toHaveBeenCalled()
  expect(switchModel).not.toHaveBeenCalled()
  expect(load).not.toHaveBeenCalled()
  expect(send).toHaveBeenCalledOnce()
})

test.each(['result', 'recheck'])('block vision if the %s reports text only', async stage => {
  const { prepare, result, send, runtimeStatus, switchModel } = setup()
  if (stage === 'result') switchModel.mockResolvedValue(text)
  else runtimeStatus.mockResolvedValue(text)
  await act(() => prepare())
  expect(result.current.error).toMatch(/vision/i)
  expect(switchModel).toHaveBeenCalledOnce()
  expect(send).not.toHaveBeenCalled()
})

test('a failed reload surfaces the reason without falling back to text or retrying', async () => {
  const { prepare, result, send, load, switchModel } = setup()
  switchModel.mockResolvedValue({ ...text, error: 'Not enough free memory.' })
  await act(() => prepare())
  expect(result.current.error).toBe('Not enough free memory.')
  expect(switchModel).toHaveBeenCalledOnce()
  expect(load).not.toHaveBeenCalled()
  expect(send).not.toHaveBeenCalled()
})

test('active replies prevent reloading the same model with vision', async () => {
  const { prepare, result, send, switchModel, confirm } = setup({ ...text, busy: true })
  await act(() => prepare())
  expect(result.current.error).toMatch(/busy/)
  expect(confirm).not.toHaveBeenCalled()
  expect(switchModel).not.toHaveBeenCalled()
  expect(send).not.toHaveBeenCalled()
})

test.each(['Stop', 'draft change'])('%s cancels a vision reload even if it completes late', async action => {
  const { prepare, result, rerender, send, switchModel, cancelLoad } = setup()
  let finish!: (status: RuntimeStatus) => void
  switchModel.mockReturnValue(new Promise(resolve => { finish = resolve }))
  let submission!: Promise<void>
  await act(async () => {
    submission = prepare()
    await prepare()
  })
  expect(result.current.phase).toBe('loading')
  expect(switchModel).toHaveBeenCalledOnce()
  if (action === 'Stop') act(() => result.current.cancel())
  else rerender('New draft')
  expect(cancelLoad).toHaveBeenCalledExactlyOnceWith(text.id, switchModel.mock.calls[0][4])
  await act(async () => {
    finish(vision)
    await submission
  })
  expect(result.current.phase).toBe('idle')
  expect(send).not.toHaveBeenCalled()
})

test('Coding cannot request vision through shared local preparation', async () => {
  const { prepare, result, runtimeStatus, send } = setup(vision, 'project')
  await act(() => prepare())
  expect(result.current.error).toMatch(/Ask Redstein/)
  expect(runtimeStatus).not.toHaveBeenCalled()
  expect(send).not.toHaveBeenCalled()
})
