export function ollamaModelName(name: string) {
  const parts = name.split('/')
  const [base] = parts.pop()!.split(':')
  const publisher = parts.at(-1)?.toLowerCase()
  const words = base.split(/[-_]+/).filter(Boolean)
  const variants = ['Uncensored', 'Abliterated'].filter(label => name.toLowerCase().includes(label.toLowerCase()))
  const title = words
    .filter((word, index) => index === 0 || word.toLowerCase() !== publisher)
    .filter(word => !/^(uncensored|abliterated|aggressive|balanced)$/i.test(word))
    .map(word => word[0].toUpperCase() + word.slice(1))
    .join(' ')
    .replace(/^(qwen|llama)(?=\d)/i, '$1 ')
  return [title, ...variants].filter(Boolean).join(' ') || base
}
