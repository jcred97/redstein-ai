const pesos = new Intl.NumberFormat('en-PH', { style: 'currency', currency: 'PHP' })
export const monthLabel = new Intl.DateTimeFormat('en-PH', { month: 'long', year: 'numeric', timeZone: 'UTC' })
const dateLabel = new Intl.DateTimeFormat('en-PH', {
  month: 'short', day: 'numeric', year: 'numeric', timeZone: 'UTC',
})

export function date(day: string) {
  return dateLabel.format(new Date(day))
}

export function amount(centavos: number) {
  return pesos.format(centavos / 100)
}

export function parseAmount(input: string) {
  const value = input.trim()
  if (!/^\d+(\.\d{1,2})?$/.test(value)) return 'Enter a positive peso amount with at most two decimal places.'
  const [pesos, fraction = ''] = value.split('.')
  const cents = Number(pesos) * 100 + Number(fraction.padEnd(2, '0'))
  if (cents === 0) return 'Amount must be greater than zero.'
  if (cents > 2_147_483_647) return 'Amount must not exceed ₱21,474,836.47.'
  return cents
}
