const { randomInt, randomUUID } = require('node:crypto')
const http = require('node:http')
const { setTimeout: delay } = require('node:timers/promises')
const { crc32, inflateSync } = require('node:zlib')
const { framePrompt } = require('./image-framing.cjs')
const { clippingRisk } = require('./image-edges.cjs')

const invalid = 'ComfyUI returned an unexpected response.'
const unavailable = 'Could not reach ComfyUI at 127.0.0.1:8188. Check that it is running locally.'
const failed = 'ComfyUI could not create the image. Check the selected checkpoint and available memory.'
const maxPngBytes = 6 * 1024 * 1024

async function request(path, signal, body, image = false) {
  const timeout = AbortSignal.timeout(15000)
  const limit = image ? maxPngBytes : 1024 * 1024
  try {
    signal.throwIfAborted()
    const response = await new Promise((resolve, reject) => {
      const req = http.request({
        hostname: '127.0.0.1', port: 8188, path, agent: false,
        method: body ? 'POST' : 'GET', signal: AbortSignal.any([signal, timeout]),
        headers: body ? { 'Content-Type': 'application/json' } : {},
      }, resolve)
      req.on('error', reject)
      req.end(body && JSON.stringify(body))
    })
    if (response.statusCode !== 200) {
      response.destroy()
      throw new Error(failed)
    }
    const chunks = []
    let bytes = 0
    for await (const chunk of response) {
      bytes += chunk.length
      if (bytes > limit) throw new Error(invalid)
      chunks.push(chunk)
    }
    const data = Buffer.concat(chunks)
    return image ? data : JSON.parse(data.toString('utf8'))
  } catch (error) {
    signal.throwIfAborted()
    if (error.message === failed || error.message === invalid) throw error
    throw new Error(error instanceof SyntaxError ? invalid : unavailable)
  }
}

function safeCheckpoint(name) {
  return typeof name === 'string' && name.length <= 255 &&
    /^[^\x00-\x1f<>:"/\\|?*]+\.safetensors$/i.test(name)
}

async function listCheckpoints(signal = AbortSignal.timeout(15000)) {
  const info = await request('/object_info/CheckpointLoaderSimple', signal)
  const names = info?.CheckpointLoaderSimple?.input?.required?.ckpt_name?.[0]
  if (!Array.isArray(names)) throw new Error(invalid)
  return [...new Set(names.filter(safeCheckpoint))]
}

function isRandomImage(prompt) {
  return /^(?:please,? )?(?:(?:can|could|would|will) you )?(?:please,? )?(?:generate|create|make|draw|paint|render) (?:me )?(?:a |an )?random (?:image|picture|photo|illustration)(?: for me)?[.!?]*$/i.test(prompt)
}

function checkpointSize(name) {
  return name.toLowerCase() === 'sd_xl_base_1.0.safetensors' ? 1024 : 512
}

function imageSubject(prompt) {
  const subject = prompt.replace(/^\/image\s+/i, '').replace(
    /^(?:please,? )?(?:(?:can|could|would|will) you )?(?:please,? )?(?:generate|create|make|draw|paint|render) (?:me )?(?:(?:a|an|one) )?(?:image|picture|photo|illustration) of\s+/i, '')
  const scenes = [
    'A cat sleeping at a gaming desk, mountain sunset, warm light, photograph',
    'A tiny glass greenhouse on a floating island, clouds, watercolor illustration',
    'A neon night market in the rain, cinematic reflections, detailed photograph',
    'A red fox walking through a misty pine forest, soft morning light, wildlife photography',
  ]
  return isRandomImage(prompt) ? scenes[randomInt(scenes.length)] : subject
}

function workflow({ positive, negative }, checkpoint, prefix, size) {
  return {
    1: { class_type: 'CheckpointLoaderSimple', inputs: { ckpt_name: checkpoint } },
    2: { class_type: 'CLIPTextEncode', inputs: { text: positive, clip: ['1', 1] } },
    3: { class_type: 'CLIPTextEncode', inputs: { text: negative, clip: ['1', 1] } },
    4: { class_type: 'EmptyLatentImage', inputs: { width: size, height: size, batch_size: 1 } },
    5: { class_type: 'KSampler', inputs: {
      seed: randomInt(2 ** 32), steps: 26, cfg: 6, sampler_name: 'dpmpp_2m', scheduler: 'karras',
      denoise: 1, model: ['1', 0], positive: ['2', 0], negative: ['3', 0], latent_image: ['4', 0],
    } },
    6: { class_type: 'VAEDecode', inputs: { samples: ['5', 0], vae: ['1', 2] } },
    7: prefix ? { class_type: 'SaveImage', inputs: { images: ['6', 0], filename_prefix: prefix } }
      : { class_type: 'PreviewImage', inputs: { images: ['6', 0] } },
  }
}

function checkedPng(data, expectedSize) {
  if (!Buffer.isBuffer(data) || data.length > maxPngBytes) throw new Error(invalid)
  const signature = data.subarray(0, 8)
  if (signature.toString('hex') !== '89504e470d0a1a0a') throw new Error(invalid)
  const output = [signature]
  const compressed = []
  let size, stride
  for (let offset = 8; offset + 12 <= data.length;) {
    const length = data.readUInt32BE(offset)
    const end = offset + 12 + length
    if (end > data.length || crc32(data.subarray(offset + 4, end - 4)) !== data.readUInt32BE(end - 4)) {
      throw new Error(invalid)
    }
    const type = data.toString('latin1', offset + 4, offset + 8)
    const content = data.subarray(offset + 8, end - 4)
    if (offset === 8) {
      if (type !== 'IHDR' || length !== 13) throw new Error(invalid)
      size = content.readUInt32BE(0)
      if (![512, 1024].includes(size) || content.readUInt32BE(4) !== size ||
        (expectedSize !== undefined && size !== expectedSize) ||
        content[8] !== 8 || ![2, 6].includes(content[9]) || content[10] || content[11] || content[12]) throw new Error(invalid)
      stride = 1 + size * (content[9] === 2 ? 3 : 4)
      output.push(data.subarray(offset, end))
    } else if (type === 'IDAT') {
      compressed.push(content)
      output.push(data.subarray(offset, end))
    } else if (type === 'IEND' && !length && end === data.length && compressed.length) {
      try {
        const pixels = inflateSync(Buffer.concat(compressed), { maxOutputLength: stride * size })
        if (pixels.length !== stride * size) throw new Error(invalid)
        for (let row = 0; row < size; row++) if (pixels[row * stride] > 4) throw new Error(invalid)
      } catch {
        throw new Error(invalid)
      }
      output.push(data.subarray(offset, end))
      const png = Buffer.concat(output)
      if (size === 512 && png.length > 2 * 1024 * 1024) throw new Error(invalid)
      return png
    } else if (!/^[a-z]/.test(type)) throw new Error(invalid)
    offset = end
  }
  throw new Error(invalid)
}

async function generateImage({ prompt, checkpoint, signal, onProgress, preview = false, discardPreview, nativeImage }) {
  if (typeof prompt !== 'string' || !prompt.trim() || prompt.length > 4000 || !safeCheckpoint(checkpoint)) {
    throw new Error('Choose a local checkpoint and enter a prompt of up to 4,000 characters.')
  }
  const deadline = AbortSignal.timeout(600000)
  const active = signal ? AbortSignal.any([signal, deadline]) : deadline
  if (!(await listCheckpoints(active)).includes(checkpoint)) throw new Error('The selected checkpoint is unavailable.')
  const subject = imageSubject(prompt.trim())
  const size = checkpointSize(checkpoint)
  const framing = framePrompt(subject, size)
  const options = { checkpoint, size, preview, discardPreview, active }
  let result = await render(framing, options)
  if (preview && framing.automatic && nativeImage) {
    try {
      const risk = clippingRisk(nativeImage, result)
      if (risk > 0) {
        active.throwIfAborted()
        const wider = await render(framePrompt(subject, size, true), options)
        if (clippingRisk(nativeImage, wider) < risk) result = wider
      }
    } catch {
      active.throwIfAborted()
    }
  }
  active.throwIfAborted()
  onProgress?.(100)
  return result
}

async function render(framing, { checkpoint, size, preview, discardPreview, active }) {
  const prefix = preview ? undefined : 'Redstein_' + randomUUID()
  const type = preview ? 'temp' : 'output'
  const filename = preview ? /^ComfyUI_temp_[a-z]{5}_\d{5,10}_\.png$/ : new RegExp('^' + prefix + '_[0-9]{5,10}_\\.png$')
  const queued = await request('/prompt', active, { prompt: workflow(framing, checkpoint, prefix, size) })
  const id = queued?.prompt_id
  if (typeof id !== 'string' || !/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i.test(id)) throw new Error(invalid)
  while (true) {
    const history = await request('/history/' + id, active)
    if (!history || typeof history !== 'object' || Array.isArray(history)) throw new Error(invalid)
    const job = history[id]
    if (!job) {
      await delay(1000, undefined, { signal: active })
      continue
    }
    if (job.status?.status_str !== 'success' || job.status.completed !== true) throw new Error(failed)
    const images = job.outputs?.['7']?.images
    const file = images?.[0]
    if (!Array.isArray(images) || images.length !== 1 || file?.type !== type || file.subfolder !== '' ||
      typeof file.filename !== 'string' || !filename.test(file.filename)) {
      throw new Error(invalid)
    }
    const data = await request('/view?type=' + type + '&filename=' + file.filename, active, undefined, true)
    active.throwIfAborted()
    const result = checkedPng(data, size)
    if (preview && discardPreview) await discardPreview(file.filename, data).catch(() => {})
    return result
  }
}

module.exports = { listCheckpoints, generateImage, checkedPng, isRandomImage, checkpointSize, maxPngBytes }
