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
