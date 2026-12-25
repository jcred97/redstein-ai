import { EventEmitter } from 'node:events'
import http from 'node:http'
import { Readable } from 'node:stream'
import { png } from './image-fixture.js'
import { afterEach, expect, test, vi } from 'vitest'
import { generateImage, listCheckpoints } from '../electron/local-models/image-generation.cjs'

const checkpoint = 'studio v1.5.safetensors'
const id = 'c901d01d-b31a-42a4-b6a5-9fad14f9055a'
const input = { prompt: 'A cat sleeping at sunset', checkpoint }
const catalog = names => ({ CheckpointLoaderSimple: { input: { required: { ckpt_name: [names] } } } })

function mockServer({ names = [checkpoint], promptId = id, statusCode = 200, image, override = {}, history } = {}) {
  const state = { requests: [] }
  vi.spyOn(http, 'request').mockImplementation((options, respond) => {
    state.requests.push(options)
    return Object.assign(new EventEmitter(), {
      end(body) {
        const send = value => respond(Object.assign(Readable.from([
          Buffer.isBuffer(value) ? value : Buffer.from(JSON.stringify(value)),
        ]), { statusCode }))
        if (options.path === '/object_info/CheckpointLoaderSimple') return send(catalog(names))
        if (options.path === '/prompt') {
          state.graph = JSON.parse(body).prompt
          state.type = state.graph['7'].class_type === 'PreviewImage' ? 'temp' : 'output'
          state.filename = state.type === 'temp' ? 'ComfyUI_temp_abcde_00001_.png' : state.graph['7'].inputs.filename_prefix + '_00001_.png'
          return send({ prompt_id: promptId })
        }
        if (options.path === '/history/' + id) {
          const file = { type: state.type, subfolder: '', filename: state.filename, ...override }
          return send(history ?? { [id]: {
            outputs: { 7: { images: [file] } }, status: { status_str: 'success', completed: true },
          } })
        }
        if (options.path === '/view?type=' + state.type + '&filename=' + state.filename) return send(image ?? png(true))
        throw new Error('Unexpected request')
      },
    })
  })
  return state
}

afterEach(() => vi.restoreAllMocks())

test('lists only local checkpoint filenames without paths or duplicates', async () => {
  mockServer({ names: [checkpoint, '../unsafe.safetensors', 'C:\\unsafe.safetensors', 'bad.ckpt', null, checkpoint] })
  expect(await listCheckpoints()).toEqual([checkpoint])
})

test('submits one local fixed workflow and returns validated PNG bytes without prompt metadata', async () => {
  const state = mockServer()
  const onProgress = vi.fn()
  const result = await generateImage({ ...input, onProgress })
  expect(result.equals(png())).toBe(true)
  expect(onProgress.mock.calls).toEqual([[100]])
  expect(state.requests.map(item => item.method)).toEqual(['GET', 'POST', 'GET', 'GET'])
  for (const request of state.requests) {
    expect(request).toMatchObject({ hostname: '127.0.0.1', port: 8188, agent: false })
  }
  expect(state.graph['1'].inputs.ckpt_name).toBe(checkpoint)
  expect(state.graph['2'].inputs.text).toBe(input.prompt)
  expect(state.graph['4'].inputs).toEqual({ width: 512, height: 512, batch_size: 1 })
  expect(state.filename).toMatch(/^Redstein_[a-f0-9-]{36}_00001_\.png$/)
})

test('uses a concrete scene for random images and strips the explicit command', async () => {
  const state = mockServer()
  await generateImage({ checkpoint, prompt: 'Can you generate a random image?' })
  expect(state.graph['2'].inputs.text).not.toMatch(/random image/i)
  await generateImage({ checkpoint, prompt: 'Generate a random image for me' })
  expect(state.graph['2'].inputs.text).not.toMatch(/random image/i)
  await generateImage({ checkpoint, prompt: '/image a blue mountain' })
  expect(state.graph['2'].inputs.text).toBe('a blue mountain')
})

test('rejects redirects and unavailable checkpoints before sending prompts', async () => {
  const redirect = mockServer({ statusCode: 302 })
  await expect(generateImage(input)).rejects.toThrow()
  expect(redirect.requests).toHaveLength(1)
  const empty = mockServer({ names: [] })
  await expect(generateImage(input)).rejects.toThrow(/unavailable/)
  expect(empty.requests).toHaveLength(1)
})

test.each([
  { prompt: '' }, { prompt: 'a'.repeat(4001) }, { checkpoint: '../private.safetensors' },
])('invalid generation input makes no request ($#)', async invalid => {
  const state = mockServer()
  await expect(generateImage({ ...input, ...invalid })).rejects.toThrow()
  expect(state.requests).toHaveLength(0)
})

test.each([
  { promptId: '../../queue' },
  { history: { [id]: { status: { status_str: 'error', completed: false } } } },
  { override: { filename: 'someone_else_00001_.png' } },
  { override: { subfolder: '../' } },
  { override: { type: 'input' } },
  { image: Buffer.alloc(4 * 1024 * 1024 + 1) },
  { image: png().subarray(0, -1) },
  { image: Buffer.from('not an image') },
])('rejects invalid jobs, mismatched output and malformed images ($#)', async options => {
  mockServer(options)
  const onProgress = vi.fn()
  await expect(generateImage({ ...input, onProgress })).rejects.toThrow()
  expect(onProgress).not.toHaveBeenCalled()
})

test('cancelling while waiting on our own job never interrupts other jobs', async () => {
  const state = mockServer({ history: { unrelated: { status: { status_str: 'success' } } } })
  const controller = new AbortController()
  const pending = generateImage({ ...input, signal: controller.signal })
  await vi.waitFor(() => expect(state.requests).toHaveLength(3))
  controller.abort()
  await expect(pending).rejects.toMatchObject({ name: 'AbortError' })
  expect(state.requests.at(-1).path).toBe('/history/' + id)
})

test('temporary previews are discarded only after validating the filename and PNG', async () => {
  const state = mockServer()
  const discardPreview = vi.fn().mockResolvedValue(undefined)
  expect(await generateImage({ ...input, preview: true, discardPreview })).toEqual(png())
  expect(state.graph['7']).toEqual({ class_type: 'PreviewImage', inputs: { images: ['6', 0] } })
  expect(discardPreview).toHaveBeenCalledWith(state.filename, png(true))
  mockServer({ override: { filename: '../bad.png' } })
  await expect(generateImage({ ...input, preview: true, discardPreview })).rejects.toThrow(/unexpected/)
  mockServer({ image: Buffer.from('not a PNG') })
  await expect(generateImage({ ...input, preview: true, discardPreview })).rejects.toThrow(/unexpected/)
  expect(discardPreview).toHaveBeenCalledOnce()
})
