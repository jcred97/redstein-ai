import { EventEmitter } from 'node:events'
import http from 'node:http'
import { Readable } from 'node:stream'
import { png } from './image-fixture.js'
import { afterEach, expect, test, vi } from 'vitest'
import { checkedPng, generateImage, listCheckpoints } from '../electron/local-models/image-generation.cjs'
import { edgeContact } from '../electron/local-models/image-edges.cjs'

const checkpoint = 'studio v1.5.safetensors'
const sdxl = 'sd_xl_base_1.0.safetensors'
const id = 'c901d01d-b31a-42a4-b6a5-9fad14f9055a'
const input = { prompt: 'A cat sleeping at sunset', checkpoint }
const catalog = names => ({ CheckpointLoaderSimple: { input: { required: { ckpt_name: [names] } } } })
const framing = ', centered composition, entire subject visible, generous space on all sides'
const quality = 'distorted, deformed, duplicate features, blurry, low quality, watermark, signature'
const negative = 'cropped, out of frame, cut off, close-up, ' + quality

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
        if (options.path === '/view?type=' + state.type + '&filename=' + state.filename) {
          return send(Array.isArray(image) ? image.shift() : image ?? png(true))
        }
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
  expect(state.graph['2'].inputs.text).toBe(input.prompt + framing)
  expect(state.graph['3'].inputs.text).toBe(negative)
  expect(state.graph['4'].inputs).toEqual({ width: 512, height: 512, batch_size: 1 })
  expect(state.filename).toMatch(/^Redstein_[a-f0-9-]{36}_00001_\.png$/)
})

test.each([sdxl, sdxl.toUpperCase()])('renders %s at native 1024 without resampling', async name => {
  const state = mockServer({ names: [name], image: png(true, 1024) })
  const result = await generateImage({ checkpoint: name, prompt: 'A single yellow circle', preview: true })
  expect(result.equals(png(false, 1024))).toBe(true)
  expect(checkedPng(result).equals(result)).toBe(true)
  expect(state.graph['1'].inputs.ckpt_name).toBe(name)
  expect(state.graph['2'].inputs.text).toBe('A single yellow circle' + framing)
  expect(state.graph['3'].inputs.text).toContain('multiple objects')
  expect(state.graph['4'].inputs).toEqual({ width: 1024, height: 1024, batch_size: 1 })
  expect(state.graph['5'].inputs).toMatchObject({ steps: 26, cfg: 6, sampler_name: 'dpmpp_2m', scheduler: 'karras' })
  expect(state.graph['7'].inputs.images).toEqual(['6', 0])
})

test('SDXL preserves multi-object requests and avoids treating an arbitrary checkpoint as XL', async () => {
  const state = mockServer({ names: [sdxl], image: png(false, 1024) })
  for (const prompt of ['Two red paper cranes', 'A single boat and a lighthouse', 'One of several boats']) {
    await generateImage({ checkpoint: sdxl, prompt })
    expect(state.graph['3'].inputs.text).not.toContain('multiple objects')
    expect(state.graph['3'].inputs.text).not.toContain('tiled pattern')
  }
  const other = 'custom_' + sdxl
  const standard = mockServer({ names: [other] })
  await generateImage({ checkpoint: other, prompt: 'One boat' })
  expect(standard.graph['4'].inputs.width).toBe(512)
  expect(standard.graph['3'].inputs.text).not.toContain('multiple objects')
})

test.each([[sdxl, 512], [checkpoint, 1024], [sdxl, 768]])('rejects %s returning %i pixels', async (name, size) => {
  mockServer({ names: [name], image: png(false, size) })
  await expect(generateImage({ checkpoint: name, prompt: input.prompt })).rejects.toThrow(/unexpected/)
})

test('uses a concrete scene for random images and strips the explicit command', async () => {
  const state = mockServer()
  await generateImage({ checkpoint, prompt: 'Can you generate a random image?' })
  expect(state.graph['2'].inputs.text).not.toMatch(/random image/i)
  await generateImage({ checkpoint, prompt: 'Generate a random image for me' })
  expect(state.graph['2'].inputs.text).not.toMatch(/random image/i)
  await generateImage({ checkpoint, prompt: '/image a blue mountain' })
  expect(state.graph['2'].inputs.text).toBe('a blue mountain' + framing)
})

test.each(['a smiley', 'a smiling person', 'a blue sailboat'])('uses shared rendering settings and preserves "%s"', async prompt => {
  const state = mockServer()
  await generateImage({ checkpoint, prompt })
  expect(state.graph['2'].inputs.text).toBe(prompt + framing)
  expect(state.graph['3'].inputs.text).toBe(negative)
  expect(state.graph['5'].inputs).toMatchObject({
    steps: 26, cfg: 6, sampler_name: 'dpmpp_2m', scheduler: 'karras',
    positive: ['2', 0], negative: ['3', 0],
  })
})

test.each([[checkpoint, 512], [sdxl, 1024]])('%s respects explicit framing', async (name, size) => {
  const state = mockServer({ names: [name], image: png(false, size) })
  for (const prompt of ['A close-up of a watch', 'An off-center vase', 'Macro photograph of frost', 'A tiled pattern of triangles']) {
    await generateImage({ checkpoint: name, prompt })
    expect(state.graph['2'].inputs.text).toBe(prompt)
    expect(state.graph['3'].inputs.text).toBe(quality)
  }
})

test.each([[checkpoint, 512], [sdxl, 1024]])('%s keeps full framing for uncropped and full-body requests', async (name, size) => {
  const state = mockServer({ names: [name], image: png(false, size) })
  for (const prompt of ['A folded map, no crop', 'An uncropped sculpture', 'A full-body portrait of a dancer']) {
    await generateImage({ checkpoint: name, prompt })
    expect(state.graph['2'].inputs.text).toBe(prompt + framing)
    expect(state.graph['3'].inputs.text).toBe(size === 1024 ? negative + ', tiled pattern, collage' : negative)
  }
})

function sample(left, top, width = 12, height = 12) {
  const pixels = Buffer.alloc(48 * 48 * 4, 255)
  for (let y = top; y < top + height; y++) {
    for (let x = left; x < left + width; x++) pixels.writeUInt32BE(0x303030ff, (y * 48 + x) * 4)
  }
  return pixels
}

function previews(...samples) {
  return { createFromBuffer: vi.fn(() => ({ resize: () => ({ toBitmap: () => samples.shift() }) })) }
}

test('detects prominent contact on each edge but ignores interiors, thin lines and full backgrounds', () => {
  for (const [x, y] of [[0, 16], [36, 16], [16, 0], [16, 36]]) {
    expect(edgeContact(sample(x, y))).toBe(12)
  }
  expect(edgeContact(sample(16, 16))).toBe(0)
  expect(edgeContact(sample(0, 16, 1))).toBe(0)
  expect(edgeContact(sample(0, 0, 48, 8))).toBe(0)
})

test('repeated sharp transitions across several borders reveal tiling even without a distinct foreground', () => {
  const pixels = sample(0, 0, 0, 0)
  for (let y = 0; y < 48; y++) {
    for (let x = 0; x < 48; x++) {
      if ((Math.floor(x / 6) + Math.floor(y / 6)) % 2) pixels.writeUInt32BE(0x101010ff, (y * 48 + x) * 4)
    }
  }
  expect(edgeContact(pixels)).toBeGreaterThan(0)
})

test.each([[checkpoint, 512], [sdxl, 1024]])('%s tries a wider preview and returns the better original PNG', async (name, size) => {
  const better = png(false, size, true)
  const state = mockServer({ names: [name], image: [png(true, size), better] })
  const nativeImage = previews(sample(0, 16), sample(16, 16))
  const onProgress = vi.fn()
  const discardPreview = vi.fn().mockResolvedValue(undefined)
  const result = await generateImage({ ...input, checkpoint: name, nativeImage, preview: true, discardPreview, onProgress })
  expect(result.equals(better)).toBe(true)
  expect(state.graph['2'].inputs.text).toContain(input.prompt + ', wide shot')
  expect(state.graph['4'].inputs.width).toBe(size)
  expect(state.requests.filter(r => r.method === 'POST')).toHaveLength(2)
  expect(discardPreview).toHaveBeenCalledTimes(2)
  expect(onProgress.mock.calls).toEqual([[100]])
})

test('never retries a clear preview, an intentional crop or a persistent ComfyUI output', async () => {
  const state = mockServer()
  const nativeImage = previews(sample(16, 16))
  await generateImage({ ...input, nativeImage, preview: true })
  await generateImage({ ...input, prompt: '/image a close-up of a lens', nativeImage, preview: true })
  await generateImage({ ...input, nativeImage })
  expect(nativeImage.createFromBuffer).toHaveBeenCalledOnce()
  expect(state.requests.filter(r => r.method === 'POST')).toHaveLength(3)
})

test.each(['worse', 'invalid'])('keeps the first validated preview when the only retry is %s', async outcome => {
  const state = mockServer({ image: [png(), outcome === 'invalid' ? Buffer.alloc(1) : png(false, 512, true)] })
  const nativeImage = previews(sample(0, 16), sample(16, 0, 16))
  const result = await generateImage({ ...input, nativeImage, preview: true })
  expect(result.equals(png())).toBe(true)
  expect(state.requests.filter(r => r.method === 'POST')).toHaveLength(2)
})

test('Stop during a wider preview discards both attempts', async () => {
  mockServer()
  const controller = new AbortController()
  const nativeImage = previews(sample(0, 16), sample(16, 16))
  const discardPreview = vi.fn().mockResolvedValueOnce(undefined).mockImplementationOnce(async () => controller.abort())
  const onProgress = vi.fn()
  await expect(generateImage({
    ...input, nativeImage, preview: true, discardPreview, onProgress, signal: controller.signal,
  })).rejects.toMatchObject({ name: 'AbortError' })
  expect(onProgress).not.toHaveBeenCalled()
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
  { image: Buffer.alloc(6 * 1024 * 1024 + 1) },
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
