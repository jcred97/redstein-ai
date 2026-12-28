const { execFile } = require('node:child_process')
const { freemem } = require('node:os')
const { join } = require('node:path')
const { promisify } = require('node:util')
const { catalogEntry } = require('./chat-catalog.cjs')

const MiB = 1024 ** 2
const GiB = 1024 ** 3
const run = promisify(execFile)

async function queryGpu() {
  const { SystemRoot, ProgramW6432 } = process.env
  const { stdout } = await run(join(SystemRoot, 'System32', 'nvidia-smi.exe'), [
    '--query-gpu=uuid,memory.free', '--format=csv,noheader,nounits', '-i', '0',
  ], {
    env: { SystemRoot, WINDIR: SystemRoot, ProgramW6432 }, windowsHide: true, timeout: 5000, maxBuffer: 4096,
  })
  return stdout
}

async function checkMemory(size, backend, { available = freemem, gpu = queryGpu } = {}) {
  if (!Number.isSafeInteger(size) || size <= 0 || !['cuda', 'cpu'].includes(backend)) {
    throw new Error('Invalid model or backend')
  }
  const result = { freeRam: available(), requiredRam: size + 4 * GiB }
  if (result.freeRam < result.requiredRam) {
    return { ...result, error: 'Not enough free RAM. Close other apps or choose a smaller model.' }
  }
  if (backend === 'cpu') return result
  result.requiredVram = size + 2 * GiB
  try {
    const report = (await gpu()).trim()
    const match = /^(GPU-[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}),\s*(\d+)$/i.exec(report)
    if (match && Number.isSafeInteger(Number(match[2]) * MiB)) {
      result.freeVram = Number(match[2]) * MiB
      if (result.freeVram >= result.requiredVram) return { ...result, gpuId: match[1] }
      return { ...result, error: 'Not enough free NVIDIA memory. Choose CPU or a smaller model.' }
    }
  } catch {
    return { ...result, error: 'Could not check NVIDIA memory. Check the NVIDIA driver or choose CPU.' }
  }
  return { ...result, error: 'NVIDIA did not report free memory. Choose CPU or check the driver.' }
}

function selectContext(model, backend, memory) {
  const windows = catalogEntry(model)?.contextWindows?.[backend] ?? []
  const selected = windows.find(window =>
    memory.freeRam >= window.ramGiB * GiB &&
    (backend === 'cpu' || memory.freeVram >= window.vramGiB * GiB))
  if (!selected) return { contextSize: 4096, memory }
  return {
    contextSize: selected.tokens,
    memory: {
      ...memory,
      requiredRam: selected.ramGiB * GiB,
      ...(backend === 'cuda' && { requiredVram: selected.vramGiB * GiB }),
    },
  }
}

function watchMemory(onLow, available = freemem) {
  let lowSamples = 0
  const timer = setInterval(() => {
    lowSamples = available() < GiB ? lowSamples + 1 : 0
    if (lowSamples >= 3) {
      clearInterval(timer)
      onLow()
    }
  }, 200)
  timer.unref()
  return () => clearInterval(timer)
}

module.exports = { checkMemory, selectContext, watchMemory }
