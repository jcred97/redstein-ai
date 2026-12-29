import { act, renderHook, waitFor } from '@testing-library/react'
import { expect, onTestFinished, test, vi } from 'vitest'
import type { DraftAttachment, LocalImageDraft } from '../src/bridge/attachments'
import { addFiles, combineAttachments, previewText } from '../src/chat/attachments/attachmentFiles'
import { changeImageMode, imageModes } from '../src/chat/attachments/images/imageModes'
import { localPayload } from '../src/chat/attachments/localPayload'
import { useChatSession } from '../src/chat/session/useChatSession'

const limit = 10 * 1024 * 1024
const note = { name: 'note.txt', mime: 'text/plain', size: 1, data: btoa('A') }

function photo(sourceSize = 64, preparedSize = 80): LocalImageDraft {
  const image = new Blob([new Uint8Array(preparedSize)], { type: 'image/png' })
  return { name: 'still.webp', mime: 'image/webp', size: sourceSize, image, width: 2, height: 3 }
}

test('local images and text share the file count and original byte limits across selections', async () => {
  const previous = [photo(limit - 3), note, note]
  const fourth = await addFiles(previous, [new File(['a'], 'last.txt')], 'local')
  expect(fourth).toHaveLength(4)
  expect(previewText(fourth[0])).toBeNull()
  expect(previewText(fourth[3])).toBe('a')
  await expect(addFiles(fourth, [new File(['x'], 'too-many.png')], 'local')).rejects.toThrow('4 files')
  await expect(addFiles(previous, [new File(['ab'], 'over.jpg')], 'local')).rejects.toThrow('10 MiB')
  expect(previous).toHaveLength(3)
})

test('expanded previews count toward the prepared total without changing the previous draft', async () => {
  const preview = photo(1024, limit - 1)
  const previous = [preview]
  const exact = await addFiles(previous, [new File(['a'], 'one.txt')], 'local')
  expect(exact[0]).toBe(preview)
  await expect(addFiles(exact, [new File(['b'], 'two.txt')], 'local')).rejects.toThrow(/images.*10 MiB/)
  expect(exact).toHaveLength(2)
  expect(previous).toEqual([preview])
})

test('local image previews cannot become API attachments or bypass text checks', () => {
  const draft: DraftAttachment[] = [photo()]
  expect(() => combineAttachments(draft, [note], 'api')).toThrow(/local image/)
  expect(() => combineAttachments(draft, [{ ...note, data: btoa('\0') }], 'local')).toThrow('NUL')
  const long = { name: 'paper.pdf', mime: 'application/pdf', size: 42, extractedText: 'x'.repeat(100_000) }
  expect(() => combineAttachments(draft, [long, note], 'local')).toThrow('100,000')
})

test('reviewed text shares the draft limits and never reads the image for a text-only request', async () => {
  const file = photo()
  const draft = [note, file]
  const response = 'a'.repeat(99_998) + '💡'
  const approved = changeImageMode(draft, file, response)
  expect(imageModes(approved)).toMatchObject({ requireVision: false, needsReview: false, hasPrintedText: true })
  expect(previewText(approved[1])).toBe(response)
  expect(previewText(file)).toBeNull()
  expect(() => changeImageMode(draft, file, response + 'b')).toThrow('100,000')
  expect(() => changeImageMode(draft, file, 'a\0b')).toThrow('NUL')
  expect(() => changeImageMode(draft, file, '\uDFFF')).toThrow('invalid characters')
  expect(() => changeImageMode(draft, file, '   ')).toThrow('no text')
  expect(() => combineAttachments(approved, [], 'api')).toThrow('local image')
  expect(() => changeImageMode(approved, file, 'stale text')).toThrow('Reopen')
  const image = photo(2, 2)
  const nearLimit = [image, photo(limit - 2, limit - 2)]
  expect(() => changeImageMode(nearLimit, image, 'é')).not.toThrow()
  expect(() => changeImageMode(nearLimit, image, 'éa')).toThrow('10 MiB')
  const read = vi.spyOn(FileReader.prototype, 'readAsArrayBuffer')
  onTestFinished(() => { read.mockRestore() })
  expect(await localPayload(approved, new AbortController().signal)).toEqual([
    note, { name: file.name, mime: file.mime, size: file.size, printedText: response },
  ])
  expect(read).not.toHaveBeenCalled()
})

test('an unapproved scan cannot start a local request or fall back to image bytes', async () => {
  const { files, result, send, askLlama, lockLocal } = imageSession()
  const pending = changeImageMode(files, files[0] as LocalImageDraft, null)
  act(() => result.current.changeDraftFiles(pending, 'local'))
  await act(send)
  expect(askLlama).not.toHaveBeenCalled()
  expect(lockLocal).not.toHaveBeenCalled()
  expect(result.current.draftFiles?.files).toBe(pending)
  await expect(localPayload(pending, new AbortController().signal)).rejects.toThrow('Review')
})

test('an image cannot be sent to unsupported models, cloud, Coding or image generation', async () => {
  const lockLocal = vi.fn()
  const saveTurn = vi.fn()
  const request = vi.fn()
  vi.stubGlobal('onRedsteinUpdate', () => () => {})
  vi.stubGlobal('desktopChats', { lockLocal })
  for (const method of ['askLlama', 'askChatGPT', 'askRedstein', 'generateOpenAIImage']) vi.stubGlobal(method, request)
  const { result } = renderHook(() => useChatSession({ chatId: 'local', initialExchanges: [], saveTurn }))
  const files = [note, photo()]
  act(() => {
    result.current.changeQuestion('Compare these')
    result.current.changeDraftFiles(files, 'local')
  })
  const api = { connection: 'openai-api', model: 'api' } as const
  await act(async () => {
    await result.current.sendPlan({ connection: 'llama-cpp', model: 'standard' })
    await result.current.sendPlan({ connection: 'llama-cpp-uncensored', model: 'other' })
    const local = { connection: 'llama-cpp', model: 'default', visionSupported: true } as const
    await result.current.sendPlan({ ...local, projectId: 'project' })
    await result.current.sendPlan(local, undefined, undefined, { imageCheckpoint: 'checkpoint' })
    await result.current.sendPlan({ connection: 'chatgpt', model: 'plan', accountKey: 'test' })
    await result.current.send(api, request)
    await result.current.sendAPIImage(api, request)
  })
  expect(lockLocal).not.toHaveBeenCalled()
  expect(saveTurn).not.toHaveBeenCalled()
  expect(request).not.toHaveBeenCalled()
  expect(result.current.exchanges).toEqual([])
  expect(result.current.question).toBe('Compare these')
  expect(result.current.draftFiles?.files).toBe(files)
})

function imageSession() {
  const lockLocal = vi.fn().mockResolvedValue({ localOnly: true })
  const saveTurn = vi.fn().mockResolvedValue({})
  const askLlama = vi.fn()
  const stop = vi.fn().mockResolvedValue(undefined)
  vi.stubGlobal('onRedsteinUpdate', () => () => {})
  vi.stubGlobal('desktopChats', { lockLocal })
  vi.stubGlobal('askLlama', askLlama)
  vi.stubGlobal('stopRedstein', stop)
  const { result } = renderHook(() => useChatSession({ chatId: 'chat', initialExchanges: [], saveTurn }))
  const files = [photo(), note]
  act(() => {
    result.current.changeQuestion('Compare')
    result.current.changeDraftFiles(files, 'local')
  })
  const send = () => result.current.sendPlan({ model: 'gemma', connection: 'llama-cpp', visionSupported: true })
  return { files, result, saveTurn, stop, send, askLlama, lockLocal }
}

test('a failed image read keeps the original selection and starts no local turn', async () => {
  const { files, result, saveTurn, send, askLlama, lockLocal } = imageSession()
  const read = vi.spyOn(FileReader.prototype, 'readAsArrayBuffer').mockImplementation(() => { throw new Error() })
  onTestFinished(() => { read.mockRestore() })
  await act(send)
  expect(result.current.error).toMatch(/attach it again/)
  expect(result.current.question).toBe('Compare')
  expect(result.current.draftFiles?.files).toBe(files)
  expect(result.current.pending).toBe('')
  expect(lockLocal).not.toHaveBeenCalled()
  expect(askLlama).not.toHaveBeenCalled()
  expect(saveTurn).not.toHaveBeenCalled()
})

test('Stop during image preparation cannot start a late request or lock the chat', async () => {
  const { files, result, stop, send, askLlama, lockLocal } = imageSession()
  await act(async () => {
    const pending = send()
    await result.current.stop()
    await pending
  })
  expect(result.current.question).toBe('Compare')
  expect(result.current.draftFiles?.files).toBe(files)
  expect(result.current.pending).toBe('')
  expect(askLlama).not.toHaveBeenCalled()
  expect(stop).not.toHaveBeenCalled()
  expect(lockLocal).not.toHaveBeenCalled()
})

test('Stop before the first token restores the preview and ignores a late answer', async () => {
  const { files, result, saveTurn, stop, send, askLlama } = imageSession()
  let finish!: (value: { reply: string }) => void
  askLlama.mockImplementationOnce(() => new Promise(resolve => { finish = resolve }))
  let pending!: Promise<void>
  act(() => { pending = send() })
  await waitFor(() => expect(askLlama).toHaveBeenCalledOnce())
  await act(() => result.current.stop())
  await act(async () => {
    finish({ reply: 'Late answer' })
    await pending
  })
  expect(stop).toHaveBeenCalledExactlyOnceWith(askLlama.mock.calls[0][0])
  expect(result.current.draftFiles?.files).toBe(files)
  expect(result.current.question).toBe('Compare')
  expect(result.current.exchanges).toEqual([])
  expect(saveTurn).not.toHaveBeenCalled()
})

test('overflow restores the exact mixed draft and only a manual retry resends it', async () => {
  const { files, result, saveTurn, send, askLlama, lockLocal } = imageSession()
  askLlama.mockResolvedValueOnce({ error: 'Remove files or shorten by 1 token.' }).mockResolvedValueOnce({ reply: 'OK' })
  await act(send)
  expect(result.current.error).toContain('1 token')
  expect(result.current.draftFiles?.files).toBe(files)
  expect(result.current.question).toBe('Compare')
  expect(askLlama).toHaveBeenCalledOnce()
  expect(saveTurn).not.toHaveBeenCalled()
  await act(send)
  expect(lockLocal).toHaveBeenCalledOnce()
  expect(askLlama).toHaveBeenCalledTimes(2)
  expect(askLlama.mock.calls[1][1].localFiles).toEqual(askLlama.mock.calls[0][1].localFiles)
  expect(result.current.draftFiles).toBeUndefined()
  expect(saveTurn).toHaveBeenCalledOnce()
  expect(JSON.stringify(saveTurn.mock.calls)).not.toMatch(/still.webp|localFiles|note.txt|image\b/)
})
