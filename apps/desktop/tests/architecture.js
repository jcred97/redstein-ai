import { posix as path } from 'node:path'
import ts from 'typescript'

const extensions = ['.ts', '.tsx', '.js', '.jsx', '.mts', '.cts', '.mjs', '.cjs', '.d.ts', '.css']

export function isModule(file) {
  return extensions.includes(path.extname(file))
}

function imports(file, text) {
  if (file.endsWith('.css')) {
    const css = text.replace(/\/\*[\s\S]*?\*\//g, '')
    return Array.from(css.matchAll(/@import\s+(?:url\(\s*)?["']?([^"'\s);]+)/gi), match => match[1])
  }

  const names = new Set()
  function visit(node) {
    let specifier
    if (ts.isImportDeclaration(node) || ts.isExportDeclaration(node)) {
      specifier = node.moduleSpecifier
    } else if (ts.isExternalModuleReference(node)) {
      specifier = node.expression
    } else if (ts.isImportTypeNode(node)) {
      specifier = node.argument.literal
    } else if (ts.isCallExpression(node)) {
      const callee = node.expression
      if (callee.kind === ts.SyntaxKind.ImportKeyword || (ts.isIdentifier(callee) && callee.text === 'require')) {
        specifier = node.arguments[0]
      }
    }
    if (specifier && ts.isStringLiteralLike(specifier)) names.add(specifier.text)
    ts.forEachChild(node, visit)
  }
  visit(ts.createSourceFile(file, text, ts.ScriptTarget.Latest))
  return names
}

function resolveImport(files, from, name) {
  const [target] = name.split(/[?#]/)
  const base = target.startsWith('/') ? path.normalize(target).slice(1) : path.join(path.dirname(from), target)
  if (files.has(base)) return base
  const stem = base.replace(/\.(?:jsx?|mjs|cjs)$/, '')
  for (const prefix of [stem, base + '/index']) {
    for (const extension of extensions) {
      if (files.has(prefix + extension)) return prefix + extension
    }
  }
}

function boundary(from, to) {
  const [root, source] = from.split('/')
  const [otherRoot, target] = to.split('/')
  if (root !== otherRoot) return 'Keep renderer and Electron modules separate'
  if (root === 'electron' && source === 'agent-harness' && ['ipc', 'agents', 'codex'].includes(target)) {
    return 'Keep the harness independent of IPC and provider implementations'
  }
  if (root === 'electron' && source === 'agents' && target === 'ipc') return 'Keep adapters independent of IPC'
  if (root === 'electron' || source === target) return
  if (source === 'shared' && !['bridge', 'styles'].includes(target)) return 'Shared code must be feature-independent'
  if (source === 'bridge') return 'Bridge declarations must be independent of UI code'
  if (source === 'documents' && !['shared', 'styles'].includes(target)) return 'Document tools must be feature-independent'
  if (target === 'screens' && source !== 'app') return 'Only the app shell may import screens'
  if (target === 'app' && source !== 'main.tsx') return 'Only the renderer entry may import the app shell'
}

export function architectureErrors(files) {
  const errors = []
  const visited = new Set()
  const stack = []

  function visit(file) {
    const start = stack.indexOf(file)
    if (start !== -1) {
      errors.push('Circular import: ' + [...stack.slice(start), file].join(' -> '))
      return
    }
    if (visited.has(file)) return
    visited.add(file)
    stack.push(file)
    for (const name of imports(file, files.get(file))) {
      if (!name.startsWith('.') && !name.startsWith('/')) continue
      const target = resolveImport(files, file, name)
      if (!target) {
        errors.push('Unresolved local import: ' + file + ' -> ' + name)
        continue
      }
      const reason = boundary(file, target)
      if (reason) errors.push(reason + ': ' + file + ' -> ' + target)
      if (isModule(target)) visit(target)
    }
    stack.pop()
  }

  for (const file of files.keys()) {
    if (isModule(file)) visit(file)
  }
  return errors
}
