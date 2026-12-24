const colors = new Map([
  ['⬛', '#302e39'], ['⬜', '#f4f5f7'], ['🟥', '#ed4245'],
  ['🟧', '#ff9838'], ['🟨', '#ffd542'], ['🟩', '#48c78e'],
  ['🟦', '#4093ee'], ['🟪', '#9c66db'], ['🟫', '#9b684c'],
])

export function pixelArt(text: string): string[][] | undefined {
  const rows: string[][] = []
  let ended = false
  for (const line of text.split(/\r\n?|\n/)) {
    const row: string[] = []
    let hasOtherText = false
    for (const symbol of line) {
      if (/\s/u.test(symbol) || symbol === '\uFE0F') continue
      const color = colors.get(symbol)
      if (!color) hasOtherText = true
      else if (row.length === 128) return
      else row.push(color)
    }
    if (!row.length) {
      if (rows.length) ended = true
      continue
    }
    if (ended || hasOtherText || rows.length === 128 || row.length < 3) return
    if (rows.length && rows[0].length !== row.length) return
    rows.push(row)
  }
  return rows.length >= 3 ? rows : undefined
}
