const { execFile } = require('node:child_process')
const { freemem } = require('node:os')
const { join } = require('node:path')
const { promisify } = require('node:util')
const { catalogEntry } = require('./chat-catalog.cjs')

const MiB = 1024 ** 2
const GiB = 1024 ** 3
const splitAllowance = 128 * MiB
const minSplitVram = 2 * GiB
const cudaWorkingMemory = 768 * MiB
const run = promisify(execFile)

async function queryGpu(signal) {
  const { SystemRoot, ProgramW6432 } = process.env
  const { stdout } = await run(join(SystemRoot, 'System32', 'nvidia-smi.exe'), [
    '--query-gpu=uuid,memory.free', '--format=csv,noheader,nounits', '-i', '0',
  ], {
    env: { SystemRoot, WINDIR: SystemRoot, ProgramW6432 }, windowsHide: true, timeout: 5000, maxBuffer: 4096, signal,
  })
  return stdout
}

async function readGpu(gpu, signal) {
  try {
    const report = (await gpu(signal)).trim()
    const match = /^(GPU-[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}),\s*(\d+)$/i.exec(report)
    if (match && Number.isSafeInteger(Number(match[2]) * MiB)) {
      return { gpuId: match[1], freeVram: Number(match[2]) * MiB }
    }
    return { error: 'NVIDIA did not report free memory.' }
  } catch {
    return { error: 'Could not check NVIDIA memory. Check the NVIDIA driver.' }
  }
}

function projectorSize(projectorBytes) {
  if (projectorBytes === undefined) return 0
  if (!Number.isSafeInteger(projectorBytes) || projectorBytes <= 0) throw new Error('Invalid projector size')
  const block = 256 * MiB
  return Math.ceil(projectorBytes / block) * block
}

function visionReserve(projectorBytes) {
  return projectorBytes === undefined ? 0 : projectorSize(projectorBytes) + 512 * MiB
}

function chooseSplit(size, { layers, embeddingBytes, outputBytes }, { freeRam, freeVram }, projectorBytes) {
  const ramReserve = 4 * GiB + visionReserve(projectorBytes) + splitAllowance
  const vramReserve = minSplitVram + cudaWorkingMemory + projectorSize(projectorBytes) + splitAllowance
  // The output layer moves first. With tied weights the embedding also stays on the CPU.
  let cpuBytes = size - outputBytes
  let gpuBytes = outputBytes || embeddingBytes
  let best
  let bestMargin = -1
  for (let gpuLayers = 1; gpuLayers <= layers.length; gpuLayers++) {
    const requiredRam = cpuBytes + ramReserve
    const requiredVram = gpuBytes + vramReserve
    if (requiredVram > freeVram) break
    const margin = Math.min(freeRam - requiredRam, freeVram - requiredVram)
    if (margin >= 0 && margin > bestMargin) {
      bestMargin = margin
      best = { requiredRam, requiredVram, split: { gpuLayers, totalLayers: layers.length + 1, cpuBytes, gpuBytes } }
    }
    const next = layers[layers.length - gpuLayers]
    cpuBytes -= next
    gpuBytes += next
  }
  return best
}

async function checkMemory(size, backend, { available = freemem, gpu = queryGpu, projectorBytes, readLayout } = {}) {
  if (!Number.isSafeInteger(size) || size <= 0 || !['cuda', 'cpu'].includes(backend)) {
    throw new Error('Invalid model or backend')
  }
  const reserve = visionReserve(projectorBytes)
  const result = { freeRam: available(), requiredRam: size + 4 * GiB + reserve }
  const lowRam = 'Not enough free RAM. Close other apps or choose a smaller model.'
  if (result.freeRam < result.requiredRam &&
      (backend === 'cpu' || !readLayout || result.freeRam <= 4 * GiB + reserve + splitAllowance)) {
    return { ...result, error: lowRam }
  }
  if (backend === 'cpu') return result
  result.requiredVram = size + 2 * GiB + reserve
  const device = await readGpu(gpu)
  result.freeRam = available()
  if (device.error) {
    const advice = result.freeRam < result.requiredRam ? 'Free more RAM to load without a GPU.' : 'Try loading on CPU.'
    return { ...result, error: device.error + ' ' + advice }
  }
  result.freeVram = device.freeVram
  if (result.freeRam < result.requiredRam) {
    if (!readLayout) return { ...result, error: lowRam }
    const layout = await readLayout()
    result.freeRam = available()
    const split = chooseSplit(size, layout, result, projectorBytes)
    if (split) return { ...result, ...split, gpuId: device.gpuId }
    return { ...result, error: 'Not enough free RAM and NVIDIA memory to split this model. Close other apps or choose a smaller model.' }
  }
  if (result.freeVram >= result.requiredVram) return { ...result, gpuId: device.gpuId }
  return { ...result, error: 'Not enough free NVIDIA memory. Choose CPU or a smaller model.' }
}

function selectContext(model, backend, memory, projectorBytes) {
  const reserve = visionReserve(projectorBytes)
  const windows = catalogEntry(model)?.contextWindows?.[backend] ?? []
  const selected = windows.find(window =>
    memory.freeRam >= window.ramGiB * GiB + reserve &&
    (backend === 'cpu' || memory.freeVram >= window.vramGiB * GiB + reserve))
  if (!selected) return { contextSize: 4096, memory }
  return {
    contextSize: selected.tokens,
    memory: {
      ...memory,
      requiredRam: selected.ramGiB * GiB + reserve,
      ...(backend === 'cuda' && { requiredVram: selected.vramGiB * GiB + reserve }),
    },
  }
}

function watchMemory(onLow, { available = freemem, splitGpuId, gpu = queryGpu } = {}) {
  let lowSamples = 0
  const controller = new AbortController()
  let gpuTimer
  function cancel() {
    clearInterval(timer)
    clearTimeout(gpuTimer)
    controller.abort()
  }
  function stop(reason) {
    cancel()
    onLow(reason)
  }
  async function checkGpu() {
    const device = await readGpu(gpu, controller.signal)
    if (controller.signal.aborted) return
    if (device.gpuId !== splitGpuId) return stop('Unloaded the model because NVIDIA memory could no longer be verified.')
    if (device.freeVram < minSplitVram) return stop('Unloaded the model because available NVIDIA memory was too low.')
    scheduleGpuCheck()
  }
  function scheduleGpuCheck() {
    gpuTimer = setTimeout(checkGpu, 2000)
    gpuTimer.unref()
  }
  const timer = setInterval(() => {
    const free = available()
    lowSamples = free < GiB ? lowSamples + 1 : 0
    if (lowSamples >= 3 || (splitGpuId && free < 2.5 * GiB)) {
      stop('Unloaded the model because available RAM was too low.')
    }
  }, 200)
  timer.unref()
  if (splitGpuId) scheduleGpuCheck()
  return cancel
}

module.exports = { checkMemory, selectContext, watchMemory, splitAllowance }
