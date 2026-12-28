const invalid = { error: 'Check the spreadsheet and select a complete range of visible cells again.' }

function columnIndex(letters) {
  let index = 0
  for (const letter of letters) index = index * 26 + letter.charCodeAt(0) - 64
  return index
}

function dimensions(range) {
  if (typeof range !== 'string') return
  const match = /^([A-Z]{1,2})([1-9]\d{0,4}):([A-Z]{1,2})([1-9]\d{0,4})$/.exec(range)
  if (!match) return
  const lastColumn = columnIndex(match[3])
  const lastRow = Number(match[4])
  const width = lastColumn - columnIndex(match[1]) + 1
  const height = lastRow - Number(match[2]) + 1
  if (lastColumn > 256 || lastRow > 10_000 || width < 1 || height < 1) return
  return { width, height }
}

function decimalTotal(numbers) {
  let sum = 0n
  let places = 0
  for (const number of numbers) {
    const [whole, fraction = ''] = number.split('.')
    if (fraction.length > places) {
      sum *= 10n ** BigInt(fraction.length - places)
      places = fraction.length
    }
    sum += BigInt(whole + fraction.padEnd(places, '0'))
  }
  if (!places) return String(sum)
  const digits = String(sum < 0n ? -sum : sum).padStart(places + 1, '0')
  return (sum < 0n ? '-' : '') + digits.slice(0, -places) + '.' + digits.slice(-places)
}

function isDecimal(cell, csv) {
  if (!cell || typeof cell !== 'object' || Array.isArray(cell) || Object.keys(cell).length !== 1) return false
  const { number } = cell
  if (typeof number !== 'string' || number.length > 100 || !/^[+-]?\d+(?:\.\d+)?$/.test(number)) return false
  return !csv || !/^[+-]?0\d/.test(number)
}

function formatSelection(selection, csv) {
  if (!selection || typeof selection !== 'object' || Array.isArray(selection) ||
      Object.keys(selection).length !== 3) return invalid
  const { sheet, range, rows } = selection
  if (typeof sheet !== 'string' || !sheet.trim() || !sheet.isWellFormed() ||
      !/^[^\\/:?*[\]\x00-\x1f\x7f-\x9f\u2028\u2029]{1,31}$/u.test(sheet) || (csv && sheet !== 'CSV')) return invalid
  const size = dimensions(range)
  if (!size || !Array.isArray(rows) || rows.length !== size.height) return invalid
  const count = size.width * size.height
  if (count > 2_000) return { error: 'Select up to 2,000 spreadsheet cells at a time.' }
  if (Object.keys(rows).length !== rows.length) return invalid

  const values = []
  const numbers = []
  let hasValue = false
  let textLength = 0
  for (const row of rows) {
    if (!Array.isArray(row) || row.length !== size.width || Object.keys(row).length !== row.length) return invalid
    const cells = []
    for (const cell of row) {
      if (cell === null) {
        cells.push(null)
      } else if (typeof cell === 'string') {
        for (const _ of cell) {
          if (++textLength > 100_000) return { error: 'Choose a smaller range with up to 100,000 characters.' }
        }
        if (!cell.isWellFormed() || cell.includes('\0') || (csv && cell.trimStart().startsWith('='))) return invalid
        if (cell.trim()) hasValue = true
        cells.push(cell)
      } else {
        if (!isDecimal(cell, csv)) return invalid
        hasValue = true
        numbers.push(cell.number)
        cells.push(cell.number)
      }
    }
    values.push(cells)
  }
  if (!hasValue) return { error: 'Select a range with at least one visible value.' }
  const total = numbers.length === count ? decimalTotal(numbers) : undefined
  const summary = total === undefined ? 'No local total. Select only numeric cells without blanks.' : 'Local total: ' + total
  const text = '[Sheet ' + JSON.stringify(sheet) + ' · ' + range + ']\n' + summary + '\nSelected rows: ' + JSON.stringify(values)
  return total === undefined ? { text } : { text, total }
}

module.exports = { formatSelection }
