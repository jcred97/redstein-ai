const createRequest = /^(?:write|draft|create|make|build|compose|generate|prepare|develop|implement|design|rewrite|revise|refactor|code|produce)\b/
const canvasCommand = /^(?:open|use) (?:a |the )?(?:new |blank )?canvas\b/
const canvasApi = /\b(?:html5? canvas|canvas (?:api|element|context)|getcontext|webgl|canvas to (?:draw|render|animate|paint))\b/

const documentInstructions = [
  '',
  'Draft a structured Markdown document based on this conversation. Start with a single # title, then use relevant sections.',
  'Preserve the facts discussed and flag unknowns. Return only the document without a preamble or enclosing code fence.',
].join('\n\n')

export function composePrompt(question: string, document: boolean) {
  const text = question.trim()
  return text && document ? text + documentInstructions : text
}

export function savedDocumentDraft(prompt: string) {
  if (!prompt.endsWith(documentInstructions)) return
  const draft = prompt.slice(0, -documentInstructions.length)
  if (canvasIntent(draft) === 'draft') return draft
}

function instruction(question: string) {
  return question.trim().toLowerCase().replace(/\s+/g, ' ')
    .replace(/^(?:please,? )?(?:(?:can|could|would|will) you )?(?:please,? )?/, '')
    .replace(/[.!?]+$/, '').replace(/,? please$/, '')
}

export function canvasIntent(question: string): 'open' | 'draft' | null {
  const text = instruction(question)
  const command = canvasCommand.exec(text)
  if (command?.[0] === text) return 'open'
  if (canvasApi.test(text)) return null

  if (command && /^(?: (?:and|to|for|with) |[,:\u2014-] ?).+/.test(text.slice(command[0].length))) return 'draft'
  if (/^in (?:a |the )?canvas[,:]? \S/.test(text)) return 'draft'
  const directRequest = createRequest.test(text) || /^(?:put|open|show|edit|turn|save|format|summarize)\b/.test(text)
  if (!directRequest) return null
  if (/ (?:in|into|using) (?:a |the )?(?:new )?canvas$/.test(text)) return 'draft'
  if (/(?:[,;.!]| and) (?:please )?(?:use|open) (?:a |the )?canvas$/.test(text)) return 'draft'
  return null
}

export function shouldOpenCanvas(question: string, reply: string): boolean {
  const request = instruction(question)
  if (!createRequest.test(request) || /\b(?:canvas|list|explanation|example|snippet|chat only)\b/.test(request)) return false

  const text = reply.trim()
  let fence = ''
  let codeLines = 0
  for (const line of text.split('\n')) {
    if (!fence) {
      fence = /^ {0,3}(`{3,}|~{3,})/.exec(line)?.[1] ?? ''
    } else if (line.trim() === fence) {
      if (codeLines >= 12) return true
      fence = ''
      codeLines = 0
    } else if (line.trim()) {
      codeLines++
    }
  }

  return text.length >= 600 && /^#{1,2}[ \t]+\S/.test(text) && /\n#{2,3}[ \t]+\S/.test(text)
}
