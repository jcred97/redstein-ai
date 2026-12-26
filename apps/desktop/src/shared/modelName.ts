import type { LocalModel } from '../bridge/localModels'

export function modelName(id: string) {
  return id.replace(/^gpt-/, 'GPT-')
    .replace(/-([a-z]+)/g, (_, word: string) => ' ' + word[0].toUpperCase() + word.slice(1))
    .replace(/-(\d{4}-\d{2}-\d{2})$/, ' ($1)')
}

export function localModelName(model: LocalModel) {
  const name = model.name.trim()
  if (model.redsteinStandard && /^(Redstein Standard$|(?:Meta[- ])?Llama[- ]3\.1[- ]8B\b)/i.test(name)) {
    return 'Llama 3.1 8B'
  }
  if (model.redsteinUncensored && /^(Redstein Uncensored$|Qwen[- ]?3\.5[- ]9B\b)/i.test(name)) {
    return 'Qwen 3.5 9B Uncensored'
  }
  if (model.category !== 'uncensored') return name
  const qwen = /^Qwen ?(3\.\d+) 35B A3B Uncensored HauhauCS Aggressive$/i.exec(name.replaceAll('-', ' '))
  if (qwen) return 'Qwen ' + qwen[1] + ' 35B A3B Uncensored'
  if (/(?:^|[\W_])(?:uncensored|abliterated)(?:$|[\W_])/i.test(name)) return name
  const variant = /(?:^|[\W_])abliterated(?:$|[\W_])/i.test(model.fileName) ? 'Abliterated' : 'Uncensored'
  return name + ' ' + variant
}
