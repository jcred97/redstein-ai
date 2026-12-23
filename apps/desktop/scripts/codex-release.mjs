import { access, readFile } from 'node:fs/promises'
import { join } from 'node:path'
import { detectCodexCli } from '../electron/codex/detection.cjs'
import { matchesPinnedCli } from '../electron/codex/executable.cjs'
import { verify } from './release-files.mjs'

export { verifiedFile } from './release-files.mjs'

export const version = '0.179.0'
const target = 'x86_64-pc-windows-msvc'
const name = `codex-package-${target}.tar.gz`
const source = `https://raw.githubusercontent.com/openai/codex/rust-v${version}`
export const archive = {
  name, url: `https://github.com/openai/codex/releases/download/rust-v${version}/${name}`,
  sha256: '8de841b1c6a3615a95f573ea20825d8b1f7f3c545a8dc6ebc5c1e0fcb0c1cf16',
}
export const notices = [
  { name: 'LICENSE', url: source + '/LICENSE',
    sha256: 'd17f227e4df5da1600391338865ce0f3055211760a36688f816941d58232d8dc' },
  { name: 'NOTICE', url: source + '/NOTICE',
    sha256: '9d71575ecfd9a843fc1677b0efb08053c6ba9fd686a0de1a6f5382fd3c220915' },
  { name: 'ripgrep-LICENSE-MIT', url: 'https://raw.githubusercontent.com/BurntSushi/ripgrep/16.0.0/LICENSE-MIT',
    sha256: '0f96a83840e146e43c0ec96a22ec1f392e0680e6c1226e6f3ba87e0740af850f' },
  { name: 'ratatui-LICENSE-0.30', url: 'https://raw.githubusercontent.com/ratatui/ratatui/ratatui-v0.30.0/LICENSE',
    sha256: '50eb43e8d742c9c61a9391e42b2184fce54dbd1893a1bb1c85b8c9ee217ab1f5' },
]

export async function checkBundle(resourcesPath) {
  const directory = join(resourcesPath, 'codex')
  const manifest = JSON.parse(await readFile(join(directory, 'codex-package.json'), 'utf8'))
  if (manifest.version !== version || manifest.target !== target || manifest.entrypoint !== 'bin/codex.exe') {
    throw new Error('Unexpected Codex package layout or version')
  }
  for (const file of ['bin/codex-exec-server.exe', 'bin/codex-code-mode-host.exe', 'codex-path/rg.exe',
    'codex-resources/codex-command-runner.exe', 'codex-resources/codex-windows-sandbox-setup.exe',
    'codex-resources/voice/NOTICE.md', 'codex-resources/voice/licenses/LGPL-2.1.txt']) {
    await access(join(directory, file))
  }
  for (const notice of notices) await verify(join(directory, notice.name), notice.sha256)
  if (!await matchesPinnedCli(join(directory, manifest.entrypoint))) throw new Error('Codex executable SHA-256 mismatch')
  const result = await detectCodexCli({ resourcesPath, isPackaged: true, searchPath: '' })
  if (result.version !== version) throw new Error(`Codex ${version} check failed: ${result.status}`)
}
