export function chatGPTTitle(question: string) {
  const title = question.replace(/[\p{White_Space}\u001c-\u001f]+/gu, ' ').trim()
  const characters = Array.from(title)
  if (characters.length <= 60) return title

  const prefix = characters.slice(0, 59).join('')
  const boundary = prefix.lastIndexOf(' ')
  const cut = characters[59] !== ' ' && boundary > 0 ? prefix.slice(0, boundary) : prefix
  return cut.trimEnd() + '…'
}
