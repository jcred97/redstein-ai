export function wantsImage(question: string) {
  const text = question.trim().replace(/\s+/g, ' ')
    .replace(/^(?:please,? )?(?:(?:can|could|would|will) you )?(?:please,? )?/i, '')
  if (/^\/image .+/i.test(text)) return true
  if (!/^(?:(?:generate|create|make|draw|paint|render) (?:me )?(?:(?:a|an|one) )?(?:[\w-]+ ){0,3}(?:image|picture|photo|illustration|painting|portrait|artwork)\b)/i.test(text)) return false
  if (/\b(?:prompts?|tutorial|code|script|url|generator|description|explanation|how to|image processing|emoji|ascii|svg|text only|image viewer|image editor|image gallery|image carousel|image upload|image recognition|docker|container|disk image|iso image|virtual machine|image generation|image classifier|image converter)\b/i.test(text)) return false
  return true
}

export function localImageCheckpoint() {
  return window.localImages && localStorage.getItem('redstein.localImageCheckpoint')
}

export function subscribeToImageSettings(refresh: () => void) {
  window.addEventListener('local-image-settings', refresh)
  return () => window.removeEventListener('local-image-settings', refresh)
}
