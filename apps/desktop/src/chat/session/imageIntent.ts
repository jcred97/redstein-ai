import type { Exchange } from '../../bridge/chat'
import type { LocalChoice } from '../models/localConnections'

const textRequest = /\b(?:prompts?|tutorial|code|script|url|generator|description|explanation|how to|image processing|emojis?|ascii|svg|text only|image viewer|image editor|image gallery|image carousel|image upload|image recognition|docker|container|disk image|iso image|virtual machine|image generation|image classifier|image converter)\b/i

function instruction(question: string) {
  return question.trim().replace(/\s+/g, ' ')
    .replace(/^(?:please,? )?(?:(?:can|could|would|will) you )?(?:please,? )?/i, '')
}

export function wantsImage(question: string) {
  const text = instruction(question)
  if (/^\/image .+/i.test(text)) return true
  return /^(?:generate|create|make|draw|paint|render) (?:me )?(?:(?:a|an|one) )?(?:[\w-]+ ){0,3}(?:image|picture|photo|illustration|painting|portrait|artwork)\b/i.test(text)
    && !textRequest.test(text)
}

function phrase(question: string) {
  return instruction(question).replace(/[.!?]+$/, '').replace(/,? please$/i, '')
}

export function localImageSubject(question: string, previous?: Exchange, choice?: LocalChoice) {
  if (!choice || !previous || previous.connection !== choice.connection || previous.model !== choice.model ||
      previous.replyImage || previous.attachments?.length || !previous.reply.trim() ||
      (previous.activity?.length && previous.activity.at(-1)?.stage !== 'received')) return
  if (!/^(?:as |make it )?(?:an? )?(?:image|picture|photo|illustration)(?: of it)?(?: instead)?$/i.test(phrase(question))) return

  const request = phrase(previous.question)
  if (textRequest.test(request) || /\b(?:text|canvas|markdown)\b/i.test(request)) return
  return /^(?:generate|create|make|draw|paint|render) (?:me )?(.+)$/i.exec(request)?.[1]
}

export function localImageCheckpoint() {
  return window.localImages && localStorage.getItem('redstein.localImageCheckpoint')
}

export function subscribeToImageSettings(refresh: () => void) {
  window.addEventListener('local-image-settings', refresh)
  return () => window.removeEventListener('local-image-settings', refresh)
}
