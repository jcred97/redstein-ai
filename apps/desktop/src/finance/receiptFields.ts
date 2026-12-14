import { parseAmount } from './format'
import type { SampleExpense } from './sampleData'
import { validScheduleDate } from './sampleSchedules'

export type ReceiptSuggestions = Partial<Pick<SampleExpense, 'title' | 'merchant' | 'date' | 'time' | 'paymentMethod'> & {
  amount: string
  bank: string
}>

const titleLabel = /^(?:(?:expense|transaction|payment|purchase) (?:title|description)(?=$|[\s:=])|title(?=$|\s*[:=])|description(?=\s*[:=]))/i
const merchantLabel = /^(?:(?:merchant|vendor|payee|biller|store)(?: name)?|paid to)(?=$|[\s:=])/i
const paymentLabel = /^(?:payment (?:method|mode)|(?:mode|method) of payment|tender type|paid (?:by|via|with))(?=$|[\s:=])/i
const bankLabel = /^(?:(?:bank name|issuing bank|payment bank|card issuer)(?=$|[\s:=])|bank(?=$|\s*[:=]))/i
const totalLabel = /^(?:total amount paid|amount paid|total paid|amount charged|grand total|total amount|net total|total|kabuuang halaga|halagang binayaran)\b/i
const currencyLabel = /^(?:(?:transaction|receipt|account) )?(?:currency|ccy)(?=$|[\s:=])/i
const dateLabel = /^(?:(?:(?:payment|purchase|receipt|transaction|invoice) )?date(?:\s*(?:and|[&/])\s*time)?|paid on)\b/i
const timeLabel = /^(?:(?:payment|purchase|receipt|transaction|invoice) time|time of (?:payment|purchase|transaction)|time|paid at)(?=$|\s*[:=]|\s+\d)/i
const zoneLabel = /^(?:(?:receipt|transaction) )?(?:time\s*zone|tz)(?=$|[\s:=])/i
const orderLabel = /^(?:order (?:date(?:\s*(?:and|[&/])\s*time)?|time|(?:placed|created)(?: (?:date|time|on|at))?)|ordered (?:on|at)|placed on|(?:date|time) ordered)\b/i
const deliveryLabel = /^(?:(?:date|time) (?:of )?)?(?:order |parcel (?:has been )?)?(?:deliver(?:ed|y)|ship(?:ping|ment|ped)|dispatch(?:ed)?|received|complet(?:e|ed|ion)|tracking|estimated delivery|eta)\b/i
const notExpense = /^(?:(?:full |partial )?refund(?:ed)?|(?:payment|transaction|order)(?: status)?\s*[:=]?\s*(?:failed|cancelled|canceled|pending|declined|refunded|reversed)|(?:money|payment) received|cash[ -]?in (?:successful|completed|receipt))\b/i
const currencies = new Set(Intl.supportedValuesOf('currency'))

function linesOf(text: string) {
  return text.normalize('NFKC').split(/[\r\n]+/).map(line => line.replace(/\s+/g, ' ').trim()).filter(Boolean)
}

function values(lines: string[], label: RegExp) {
  return lines.flatMap((line, index) => {
    const match = label.exec(line)
    if (!match) return []
    return [line.slice(match.index + match[0].length).replace(/^\s*[:=]?\s*/, '') || lines[index + 1] || '']
  })
}

function unique<T>(items: (T | undefined)[]) {
  const distinct = new Set(items.filter(item => item !== undefined))
  if (distinct.size === 1) return distinct.values().next().value
}

function usableName(text: string) {
  const labels = [titleLabel, merchantLabel, paymentLabel, bankLabel, totalLabel, currencyLabel, dateLabel, timeLabel, zoneLabel, orderLabel, deliveryLabel]
  return text.length <= 100 && /\p{L}.*\p{L}/u.test(text) && !text.includes('\0') &&
    !labels.some(label => label.test(text)) &&
    !/^(?:gcash|maya|receipt|invoice|transaction|info|details|n\/?a|(?:payment|transaction) successful)$/i.test(text) &&
    !/^(?:receipt|invoice|transaction|ref(?:erence)?)(?:\s*[:=]| (?:no\.?|number|date|\d))/i.test(text)
}

function merchantHeading(lines: string[]) {
  const first = lines.slice(0, 4).find(line => !/^(?:(?:official|sales|cash|vat|tax) )*(?:receipt|invoice)\b/i.test(line))
  if (first && usableName(first) && /\b(?:cafe|restaurant|mart|store|market|supermarket|pharmacy|bakery|shop|diner|grill|inc|corp)\b|café/i.test(first)) return first
}

function shopDetails(footer: string[]) {
  const link = footer.findIndex(line => /\bview shop\b/i.test(line))
  if (link < 0) return {}
  const name = footer[link].split(/\bview shop\b/i)[0].replace(/^[^\p{L}\p{N}]+|[^\p{L}\p{N}.]+$/gu, '')
    .replace(/^preferred /i, '').replace(/ chat$/i, '')
  const end = footer.findIndex((line, index) => index > link && /^(?:shop rating|merchandise subtotal)\b/i.test(line))
  const items = end < 0 ? [] : footer.slice(link + 1, end)
    .map(line => line.replace(/\s*\(exp(?:iry)?\s*:[^)]*\)$/i, ''))
    .filter(line => usableName(line) && (line.match(/\b\p{L}{2,}\b/gu)?.length ?? 0) >= 3)
  return { merchant: usableName(name) ? name : undefined, title: items.length === 1 ? items[0] : undefined }
}

function cents(text: string) {
  const number = /^(?:(?:₱|PHP\b|P)\s*)?((?:\d{1,3}(?:,\d{3})+|\d+)(?:\.\d{1,2})?)(?:\s*(?:PHP|pesos?))?$/i.exec(text)?.[1]
  if (!number) return
  const parsed = parseAmount(number.replaceAll(',', ''))
  if (typeof parsed === 'number') return parsed
}

function foreignCurrency(lines: string[]) {
  if (values(lines, currencyLabel).some(value => !/^(?:php\b.*|philippine pesos?|₱)$/i.test(value))) return true
  return lines.some(line => {
    if (/[$€£¥₩฿₹₫₽]\s*\d|\d[\d,.]*\s*[$€£¥₩฿₹₫₽]/.test(line)) return true
    for (const match of line.matchAll(/\b([a-z]{3})(?=\s*[-+]?\d)|\d[\d,.]*\s*\b([a-z]{3})\b/gi)) {
      const code = (match[1] ?? match[2]).toUpperCase()
      if (code !== 'PHP' && currencies.has(code)) return true
    }
    return false
  })
}

function verifiedShopTotal(lines: string[], footer: string[], totals: string[]) {
  const breakdown = [/^merchandise subtotal\b/i, /^shipping fee\b/i, /\bshipping discount subtotal(?:\s*\([^)]*\))?/i, /^shopee voucher applied\b/i]
  const parts = breakdown.map(pattern => values(lines, pattern))
  if (!parts.every(rows => rows.length === 1) || !parts.slice(0, 2).every(([row]) => /^(?:₱|P(?:HP)?)\s*\d/i.test(row))) return
  const corrected = [...lines, ...footer].map(line =>
    breakdown[2].test(line) || /^order total\b/i.test(line) || totals.includes(orderValue(line))
      ? line.replace(/£(?=\s*\d)/g, '₱') : line)
  if (foreignCurrency(corrected)) return
  const amounts = parts.map(([part]) => cents(part.replace(/^-\s*/, '').replace(/^£/, '₱')))
  if (amounts.every(value => value !== undefined)) {
    const total = unique(totals.map(value => cents(value.replace(/^£/, '₱'))))
    if (total === amounts[0] + amounts[1] - amounts[2] - amounts[3]) return total
  }
}

function orderValue(text: string) {
  return text.replace(/^.*\byou['’]ve saved\b.*\bon this order\s+/i, '').replace(/,\s+(?=\d{3}\b)/g, ',')
}

function totalCents(lines: string[], footer: string[]) {
  const orders = [...values(lines, /^order total\b/i), ...values(footer, /^order total\b/i)].map(orderValue)
  if (foreignCurrency(lines) || foreignCurrency(footer)) {
    return orders.length ? verifiedShopTotal(lines, footer, orders) : undefined
  }
  return unique((orders.length ? orders : values(lines, totalLabel)).map(cents))
}

function calendarDay(text: string) {
  let year, month, day
  const iso = /^(\d{4})([-/])(\d{1,2})\2(\d{1,2})$/.exec(text)
  const numeric = /^(\d{1,2})([-/.])(\d{1,2})\2(\d{4})$/.exec(text)
  if (iso) {
    year = iso[1]
    month = iso[3]
    day = iso[4]
  } else if (numeric) {
    const [, a, , b, yyyy] = numeric
    if (+a <= 12 && +b <= 12 && +a !== +b) return
    year = yyyy
    month = +a > 12 ? b : a
    day = +a > 12 ? a : b
  } else {
    const named = /^([a-z]+)\.? (\d{1,2}),? (\d{4})$/i.exec(text)
    const reversed = /^(\d{1,2})[ -]([a-z]+)\.?[ -](\d{4})$/i.exec(text)
    const name = named?.[1] ?? reversed?.[2]
    if (!name || !/^(?:jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|jun(?:e)?|jul(?:y)?|aug(?:ust)?|sep(?:t(?:ember)?)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)$/i.test(name)) return
    const months = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec']
    year = named?.[3] ?? reversed![3]
    month = String(months.indexOf(name.slice(0, 3).toLowerCase()) + 1)
    day = named?.[2] ?? reversed![1]
  }
  const date = year + '-' + month.padStart(2, '0') + '-' + day.padStart(2, '0')
  if (validScheduleDate(date)) return date
}

function manila(zone: string) {
  return /^(?:pht|phst|asia\/manila|manila(?: time)?|philippine standard time|(?:utc|gmt)?\s*\+\s*0?8(?::?00)?)$/i.test(zone.replace(/^\((.+)\)$|^\[(.+)\]$/, '$1$2'))
}

function clock(text: string) {
  const parts = /^(\d{1,2}):([0-5]\d)(?::[0-5]\d)?(?:\s*([ap])\.?\s*m\.?)?\s*(.*)$/i.exec(text)
  if (!parts || (parts[4] && !manila(parts[4]))) return
  let hour = Number(parts[1])
  if (parts[3]) {
    if (hour < 1 || hour > 12) return
    hour = hour % 12 + (parts[3].toLowerCase() === 'p' ? 12 : 0)
  }
  if (hour < 24) return String(hour).padStart(2, '0') + ':' + parts[2]
}

function timestamp(text: string) {
  const parts = /^(.+?)(?:\s*[,·|]\s*|\s+|(?<=\d)T)(?:at |(?:order )?time\s*[:=]\s*)?(\d{1,2}:\d{2}.*)$/i.exec(text)
  const value = parts?.[1] ?? text
  const date = calendarDay(value)
  const ambiguous = /^(?:0?[1-9]|1[0-2])([-/.])(?:0?[1-9]|1[0-2])\1(?!0000)\d{4}$/.test(value)
  return { date, time: date || ambiguous ? parts?.[2] : undefined }
}

function purchaseTime(lines: string[]) {
  const orders = values(lines, orderLabel)
  let delivery = lines.some(line => deliveryLabel.test(line))
  for (const line of lines) {
    const event = /(?:^| )(\d{4}[-/]\d{1,2}[-/]\d{1,2}|\d{1,2}[-/.]\d{1,2}[-/.]\d{4}) (\d{1,2}:\d{2}(?::\d{2})?(?:\s*[ap]\.?\s*m\.?)?)\s*[.·|–—-]?\s+(.+)$/i.exec(line)
    if (event && deliveryLabel.test(event[3])) delivery = true
    if (/\d.* order (?:is )?placed[.!]?$/i.test(line)) orders.push(event ? event[1] + ' ' + event[2] : '')
  }

  let skip = false
  const transactions = delivery ? lines.map(line => {
    if (deliveryLabel.test(line)) {
      skip = true
      return ''
    }
    if (skip && (/^(?:time|date)\b/i.test(line) || timestamp(line).date || clock(line))) return ''
    skip = false
    return line
  }) : lines
  const dates = orders.length ? orders : values(transactions, dateLabel)
  const times = orders.length ? [] : values(transactions.map(line => delivery && /^time\b/i.test(line) ? '' : line), timeLabel)
  const candidates = dates.length || delivery ? dates : lines
  const days = new Set<string>()
  for (const value of candidates) {
    const stamp = timestamp(value)
    if (stamp.date) days.add(stamp.date)
    if (stamp.time) times.push(stamp.time)
    else if (orders.length && /^\d{1,2}:\d{2}\b/.test(value)) times.push(value)
  }
  if (orders.length && days.size > 1) return {}
  const clocks = times.map(clock)
  const safe = clocks.every(Boolean) && values(lines, zoneLabel).every(manila)
  return { date: unique([...days]), time: safe ? unique(clocks) : undefined }
}

const methods = [
  ['Cash', /^(?:cash(?: on delivery)?|cod|c\.o\.d\.?)$/i],
  ['Debit card', /\bdebit card\b/i],
  ['Credit card', /\bcredit card\b/i],
  ['Bank transfer', /\bbank transfer\b/i],
  ['Bank payment', /\bbank payment\b/i],
  ['Pay Later', /^(?:s\s*pay\s*later|shopee pay later|pay\s*later|buy now,? pay later|bnpl)$/i],
] as const

function bankName(value: string) {
  const name = value.replace(/^[\s:=(–—-]+|[\s)=–—-]+$/g, '')
  if (!usableName(name) || !/^\p{L}[\p{L}\p{M} .&'’-]+$/u.test(name)) return
  if (/^(?:(?:visa|master\s*card|jcb|amex|american express|unionpay)(?: (?:credit|debit))?(?: card)?|bank|card|(?:credit|debit)(?: card)?|none|unknown)$/i.test(name)) return
  return name
}

function paymentDetails(lines: string[]) {
  const unmask = (text: string) => text.replace(/ (?:ending in \d{4}|[x*•]{2,}[-\s]*\d{4})\)?$/i, '')
  const inline: string[] = []
  const payments = values(lines, paymentLabel).map(unmask).map(value => {
    if (/\bor\b|\/|\b(?:credit|debit|cash) (?:and|&) (?:credit|debit|cash)\b|\bcard (?:and|&) cash\b/i.test(value)) return
    const matches = methods.filter(([, pattern]) => pattern.test(value))
    if (matches.length !== 1) return
    const [method, pattern] = matches[0]
    const [before, after] = value.split(pattern).map(part => part.trim())
    if (!before || !after) inline.push(before || after)
    return method
  })
  const paymentMethod = payments.every(Boolean) ? unique(payments) : undefined
  if (paymentMethod === 'Cash' || paymentMethod === 'Pay Later') return { paymentMethod }
  const labeled = values(lines, bankLabel).map(unmask)
  const names = (labeled.length ? labeled : paymentMethod ? inline : []).map(bankName).filter(name => name !== undefined)
  return { paymentMethod, bank: unique(names.map(name => name.toLowerCase())) ? names[0] : undefined }
}

export function suggestReceiptFields(text: string, shopFooter = ''): ReceiptSuggestions {
  const lines = linesOf(text)
  const footer = linesOf(shopFooter)
  if ([...lines, ...footer].some(line => notExpense.test(line))) return {}

  const shop = shopDetails(footer)
  const titles = values(lines, titleLabel)
  const merchants = values(lines, merchantLabel)
  const title = titles.length ? unique(titles.filter(usableName)) : shop.title
  const merchant = merchants.length ? unique(merchants.filter(usableName)) : shop.merchant ?? merchantHeading(lines)
  const amount = totalCents(lines, footer)
  const { date, time } = purchaseTime(lines)
  const payment = paymentDetails(lines)
  const fallback = payment.paymentMethod ? payment : paymentDetails(footer)
  const paymentMethod = payment.paymentMethod ?? fallback.paymentMethod
  const bank = paymentMethod === 'Cash' || paymentMethod === 'Pay Later' ? undefined : payment.bank ?? fallback.bank
  return {
    ...(title && { title }),
    ...(merchant && { merchant }),
    ...(amount && { amount: (amount / 100).toFixed(2) }),
    ...(date && { date }),
    ...(time && { time }),
    ...(paymentMethod && { paymentMethod }),
    ...(bank && { bank }),
  }
}
