import { spawnSync } from 'node:child_process'
import { lstat, readdir } from 'node:fs/promises'
import { join } from 'node:path'
import files from '../electron/local-models/llama-files.json' with { type: 'json' }
import { verify } from './release-files.mjs'

export const version = 'b13638'
const source = 'https://github.com/ggml-org/llama.cpp/releases/download/' + version + '/'
const runtime = ['cublas64_13.dll', 'cublasLt64_13.dll', 'cudart64_13.dll']
const cpu = Object.keys(files).filter(name => name !== 'ggml-cuda.dll' && !runtime.includes(name))

function archive(name, sha256, backend, members) {
  return { name, sha256, url: source + name, backend, members }
}

export const archives = [
  archive(`llama-${version}-bin-win-cpu-x64.zip`,
    'a95433848762a7c73f20f34df741c4b537e4b4b64b7807c09fd927f0ff731079', 'cpu', cpu),
  archive(`llama-${version}-bin-win-cuda-13.5-x64.zip`,
    'fd48ef33c75a1e04cd74f54668caff12edf4119885ee41a0ee20237bea649c64', 'cuda', [...cpu, 'ggml-cuda.dll']),
  archive('cudart-llama-bin-win-cuda-13.5-x64.zip',
    'c2bf4cc202bfbaaa7a0b75f5082457c3811326947bb216059b72839d844e9cba', 'cuda', runtime),
]

const upstream = `https://raw.githubusercontent.com/ggml-org/llama.cpp/${version}`
export const notices = [
  { name: 'LICENSE', url: upstream + '/LICENSE',
    sha256: '94f29bbed6a22c35b992c5c6ebf0e7c92f13b836b90f36f461c9cf2f0f1d010d' },
  { name: 'LICENSE-jsonhpp', url: upstream + '/licenses/LICENSE-jsonhpp',
    sha256: 'c0d068392ea65358b798b8c165103560f06e9e3b38c4ab4e2d8810a7b931af86' },
  { name: 'LICENSE-NVIDIA-CUDA.txt', url: 'https://developer.download.nvidia.com/compute/cuda/redist/cuda_cudart/LICENSE.txt',
    sha256: 'e2c71babfd18a8e69542dd7e9ca018f9caa438094001a58e6bc4d8c999bf0d07' },
]

async function checkDirectory(directory, expected) {
  if (!(await lstat(directory)).isDirectory()) throw new Error('Expected directory: ' + directory)
  const entries = await readdir(directory, { withFileTypes: true })
  if (entries.length !== expected.length || entries.some(entry => !expected.includes(entry.name) ||
    (['cpu', 'cuda'].includes(entry.name) ? !entry.isDirectory() : !entry.isFile()))) {
    throw new Error('Unexpected llama.cpp bundle contents in ' + directory)
  }
}

export async function checkLlamaBundle(resources) {
  const root = join(resources, 'llama')
  await checkDirectory(root, ['cpu', 'cuda', ...notices.map(file => file.name)])
  for (const notice of notices) await verify(join(root, notice.name), notice.sha256)
  for (const backend of ['cpu', 'cuda']) {
    const directory = join(root, backend)
    const names = archives.filter(asset => asset.backend === backend).flatMap(asset => asset.members)
    await checkDirectory(directory, names)
    for (const name of names) await verify(join(directory, name), files[name])
  }
}

export function checkLlamaVersion(resources) {
  const cwd = join(resources, 'llama', 'cpu')
  const { SystemRoot, TEMP, TMP } = process.env
  const result = spawnSync(join(cwd, 'llama-server.exe'), ['--version'], {
    cwd, windowsHide: true, timeout: 15000, encoding: 'utf8',
    env: { SystemRoot, WINDIR: SystemRoot, TEMP, TMP },
  })
  if (result.error) throw result.error
  if (result.status !== 0 || !(result.stdout + result.stderr).includes('build ' + version.slice(1) + ',')) {
    throw new Error('Unexpected llama.cpp build or failed version check')
  }
}
