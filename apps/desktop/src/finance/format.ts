const pesos = new Intl.NumberFormat('en-PH', { style: 'currency', currency: 'PHP' })

export function amount(centavos: number) {
  return pesos.format(centavos / 100)
}
