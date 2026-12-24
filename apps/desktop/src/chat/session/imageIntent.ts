export function localImageCheckpoint(question: string) {
  if (!window.localImages) return
  const text = question.trim().replace(/\s+/g, ' ')
    .replace(/^(?:please,? )?(?:(?:can|could|would|will) you )?(?:please,? )?/i, '')
  if (/^\/image .+/i.test(text)) return localStorage.getItem('redstein.localImageCheckpoint') || undefined
  if (!/^(?:(?:generate|create|make|draw|paint|render) (?:me )?(?:(?:a|an|one) )?(?:[\w-]+ ){0,3}(?:image|picture|photo|illustration|painting|portrait|artwork)\b)/i.test(text)) return
  if (/\b(?:prompt|tutorial|code|script|url|generator|description|explanation|how to|image processing)\b/i.test(text)) return
  return localStorage.getItem('redstein.localImageCheckpoint') || undefined
}
