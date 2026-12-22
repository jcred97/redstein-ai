import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { expect, test } from 'vitest'
import { architectureErrors, isModule } from './architecture'

function scan(entries) {
  return architectureErrors(new Map(Object.entries(entries)))
}

test('desktop renderer and Electron follow the architecture guide', () => {
  const files = new Map()
  for (const root of ['src', 'electron']) {
    for (const entry of readdirSync(root, { recursive: true, withFileTypes: true })) {
      if (!entry.isFile()) continue
      const file = join(entry.parentPath, entry.name).replaceAll('\\', '/')
      files.set(file, isModule(file) ? readFileSync(file, 'utf8') : null)
    }
  }
  expect(files.has('src/main.tsx')).toBe(true)
  expect(files.has('electron/main.cjs')).toBe(true)
  expect(architectureErrors(files)).toEqual([])
})

test('cycles include the full loop through a re-export and a lazy import', () => {
  expect(scan({
    'src/chat/a.ts': "export * from './b'",
    'src/chat/b/index.ts': "import '../c'",
    'src/chat/c.tsx': "const load = () => import('./a.js')",
  })).toEqual(['Circular import: src/chat/a.ts -> src/chat/b/index.ts -> src/chat/c.tsx -> src/chat/a.ts'])
})

test('the checker visits disconnected Electron modules and reports self imports', () => {
  expect(scan({
    'electron/main.cjs': "require('electron')",
    'electron/ipc/helper.cjs': "require('./helper.cjs')",
  })).toEqual(['Circular import: electron/ipc/helper.cjs -> electron/ipc/helper.cjs'])
})

test.each([
  ['src/coding/tools/view.tsx', "import type { View } from '../../screens/View'", 'src/screens/View.tsx', 'app shell'],
  ['src/shared/ui/base.ts', "export * from '/src/finance/format'", 'src/finance/format.ts', 'Shared code'],
  ['src/shared/ui/base.css', "@import url('../../chat/view.css');", 'src/chat/view.css', 'Shared code'],
  ['src/documents/writer.ts', "import('../chat/history')", 'src/chat/history/index.ts', 'Document tools'],
  ['src/bridge/window.d.ts', "type X = import('../chat/model').X", 'src/chat/model.ts', 'Bridge declarations'],
  ['src/chat/view.ts', "import '../app/App'", 'src/app/App.tsx', 'renderer entry'],
  ['electron/main.cjs', "require('../src/chat/view')", 'src/chat/view.ts', 'renderer and Electron'],
  ['electron/agent-harness/turn.cjs', "require('../ipc/chat.cjs')", 'electron/ipc/chat.cjs', 'harness independent'],
  ['electron/agent-harness/turn.cjs', "require('../agents/plan.cjs')", 'electron/agents/plan.cjs', 'harness independent'],
  ['electron/agent-harness/turn.cjs', "require('../codex/turn.cjs')", 'electron/codex/turn.cjs', 'harness independent'],
  ['electron/agents/plan.cjs', "require('../ipc/chat.cjs')", 'electron/ipc/chat.cjs', 'adapters independent'],
])('%s cannot depend on %s', (file, code, target, reason) => {
  const errors = scan({ [file]: code, [target]: '' })
  expect(errors).toHaveLength(1)
  expect(errors[0]).toContain(reason)
  expect(errors[0]).toContain(file + ' -> ' + target)
})

test('missing local modules are reported instead of silently skipping a dependency', () => {
  expect(scan({ 'src/chat/view.ts': "import './missing'" }))
    .toEqual(['Unresolved local import: src/chat/view.ts -> ./missing'])
})

test('features can share dependencies and reuse attachment controls', () => {
  expect(scan({
    'src/app/App.tsx': "import '../screens/Home'",
    'src/screens/Home.tsx': "import '../projects/list'; import '../chat/attachments'",
    'src/projects/list.tsx': "import '../chat/attachments'; import '../shared/format'",
    'src/chat/attachments.tsx': "import 'react'; import '../shared/format'; import './files.css?inline'; import './icon.svg?url'",
    'src/chat/icon.svg': null,
    'src/chat/files.css': '',
    'src/shared/format.ts': "const example = \"import '../screens/Home'\"",
  })).toEqual([])
})
