import type { OllamaModel } from '../../bridge/models'

function formatModel(model: Pick<OllamaModel, 'name' | 'parameterSize' | 'quantization'>) {
  const parts = model.name.split('/')
  const [base, tag = ''] = parts.pop()!.split(':')
  const publisher = parts.at(-1)?.toLowerCase()
  const words = base.split(/[-_]+/).filter(Boolean)
  const variants = ['Uncensored', 'Abliterated'].filter(label => model.name.toLowerCase().includes(label.toLowerCase()))
  const edition = model.name.match(/(?:^|[-_:])(aggressive|balanced)(?=$|[-_:])/i)?.[1]
  const title = words
    .filter((word, index) => index === 0 || word.toLowerCase() !== publisher)
    .filter(word => !/^(uncensored|abliterated|aggressive|balanced)$/i.test(word))
    .map(word => word[0].toUpperCase() + word.slice(1))
    .join(' ')
    .replace(/^(qwen|llama)(?=\d)/i, '$1 ')
  const displayName = [title, ...variants].filter(Boolean).join(' ') || base
  const size = /\b\d+(?:\.\d+)?[bm]\b/i.test(title)
    ? undefined : model.parameterSize ?? tag.match(/^\d+(?:\.\d+)?[bm]\b/i)?.[0]
  const detail = [
    edition && edition[0].toUpperCase() + edition.slice(1).toLowerCase(),
    size?.replace(/\.0([bm])$/i, '$1').toUpperCase(),
    model.quantization || tag.match(/^I?Q\d\w*$/i)?.[0],
  ].filter(Boolean).join(' · ')
  return { slug: model.name, displayName, detail }
}

export function ollamaModelName(slug: string) {
  return formatModel({ name: slug }).displayName
}

export function ollamaModelLabels(models: OllamaModel[]) {
  const labels = models.map(formatModel)
  return labels.map(label => {
    const duplicate = labels.some(other => other !== label &&
      other.displayName === label.displayName && other.detail === label.detail)
    return duplicate ? { ...label, detail: label.slug } : label
  })
}
