export function modelName(id: string) {
  return id.replace(/^gpt-/, 'GPT-')
    .replace(/-([a-z]+)/g, (_, word: string) => ' ' + word[0].toUpperCase() + word.slice(1))
    .replace(/-(\d{4}-\d{2}-\d{2})$/, ' ($1)')
}
