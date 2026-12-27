const languageByExtension: Record<string, string> = {
  cls: 'apex', trigger: 'apex', apex: 'apex',
  js: 'javascript', mjs: 'javascript', cjs: 'javascript', jsx: 'jsx',
  ts: 'typescript', mts: 'typescript', cts: 'typescript', tsx: 'tsx',
  html: 'html', htm: 'html', xml: 'xml', svg: 'svg', css: 'css', less: 'less', sass: 'sass', scss: 'scss',
  json: 'json', yaml: 'yaml', yml: 'yaml', ini: 'ini', md: 'markdown', markdown: 'markdown',
  py: 'python', pyi: 'python', java: 'java', kt: 'kotlin', kts: 'kotlin', sql: 'sql',
  c: 'c', h: 'c', cpp: 'cpp', cc: 'cpp', cxx: 'cpp', hpp: 'cpp', cs: 'csharp', vb: 'vbnet',
  go: 'go', rs: 'rust', rb: 'ruby', php: 'php', swift: 'swift', lua: 'lua', r: 'r', pl: 'perl',
  sh: 'bash', bash: 'bash', ps1: 'powershell', psm1: 'powershell', diff: 'diff', patch: 'diff',
}

export function codeLanguageForFile(path: string): string {
  const name = path.slice(Math.max(path.lastIndexOf('/'), path.lastIndexOf('\\')) + 1).toLowerCase()
  if (name === 'makefile') return 'makefile'
  const dot = name.lastIndexOf('.')
  if (dot < 1) return ''
  const extension = name.slice(dot + 1)
  return Object.hasOwn(languageByExtension, extension) ? languageByExtension[extension] : ''
}
