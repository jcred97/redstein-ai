import { expect, test } from 'vitest'
import { suggestReceiptFields } from '../src/finance/receipts/receiptFields'

test('a printed receipt uses the paid total, local time and explicit labels', () => {
  const receipt = [
    'SALES INVOICE', 'MABINI MARKET', 'Title: Family groceries', 'Date/Time: 15/12/2026 6:02 PM PHT',
    'Subtotal 1,000.00', 'VAT 120.00', 'Total: PHP 1,120.00', 'Amount paid: ₱1120',
    'Cash tendered 1500.00', 'Change 380.00', 'Payment method: Cash',
  ].join('\n')
  expect(suggestReceiptFields(receipt)).toEqual({
    merchant: 'MABINI MARKET', title: 'Family groceries', amount: '1120.00',
    date: '2026-12-15', time: '18:02', paymentMethod: 'Cash',
  })
})

test('a wallet receipt can split label and value without confusing the wallet and the merchant', () => {
  const receipt = 'GCash\nPayment Successful\nPaid to\n7-Eleven\nDec 15, 2026 · 12:03 AM\nTotal Amount\nP 78.5'
  expect(suggestReceiptFields(receipt)).toEqual({
    merchant: '7-Eleven', amount: '78.50', date: '2026-12-15', time: '00:03',
  })
})

test('conflicts, ambiguous calendar days and non-Manila clocks stay blank', () => {
  expect(suggestReceiptFields('Amount paid 199.90\nGrand Total 100\nMerchant: A-Mart\nStore: B-Mart')).toEqual({})
  expect(suggestReceiptFields('Date: 02/03/2026 15:00')).toEqual({ time: '15:00' })
  expect(suggestReceiptFields('Date: 2026-02-29\nTime: 24:00')).toEqual({})
  expect(suggestReceiptFields('Date: 2026-12-13T11:22:03-08:00')).toEqual({ date: '2026-12-13' })
  expect(suggestReceiptFields('Date: 2026-12-13T11:22:03+08:00')).toEqual({ date: '2026-12-13', time: '11:22' })
  expect(suggestReceiptFields('Time: 3:00 PM\nTime: 3:15 PM')).toEqual({})
  expect(suggestReceiptFields('Transaction time: 3:00 PM\nTimezone: UTC')).toEqual({})
})

test('non-expenses, foreign money, malformed or out-of-range totals are never suggested as peso amounts', () => {
  for (const status of ['Payment pending', 'Partial refund', 'Transaction status: declined', 'Money received', 'Cash-in successful']) {
    expect(suggestReceiptFields(status + '\nMerchant: Star Market\nTotal: PHP 190')).toEqual({})
  }
  for (const amount of ['-10', '(12.00)', '0', '1,23.00', '1.234', '21474836.48', '20 USD', '€25', '12\nCurrency: EUR']) {
    expect(suggestReceiptFields('Total: ' + amount)).toEqual({})
  }
  expect(suggestReceiptFields('Kabuuang Halaga: 21,474,836.47 pesos')).toEqual({ amount: '21474836.47' })
})

test('order placement takes precedence over fulfillment, delivery and payment events', () => {
  expect(suggestReceiptFields('12/15/2026 05:23 Delivered\n12/14/2026 03:14 Order placed\nPaid on: Dec 15, 2026'))
    .toEqual({ date: '2026-12-14', time: '03:14' })
  expect(suggestReceiptFields('Delivered\nDate: 2026-12-15\nTime: 12:48')).toEqual({})
  expect(suggestReceiptFields('Order Date: 2026-12-15\nOrdered on: 2026-12-14 05:45')).toEqual({})
})

test('masked cards and explicit bank labels suggest desktop payment choices without inferring the card issuer', () => {
  expect(suggestReceiptFields('Paid via: BDO Credit Card ending in 1234')).toEqual({ paymentMethod: 'Credit card', bank: 'BDO' })
  expect(suggestReceiptFields('Payment Method: Debit card - Visa')).toEqual({ paymentMethod: 'Debit card' })
  expect(suggestReceiptFields('Payment method: Bank Transfer\nBank name\nBPI')).toEqual({ paymentMethod: 'Bank transfer', bank: 'BPI' })
  expect(suggestReceiptFields('Payment method: Bank Payment - GoTyme')).toEqual({ paymentMethod: 'Bank payment', bank: 'GoTyme' })
  expect(suggestReceiptFields('Payment Method: Credit or Debit card')).toEqual({})
  expect(suggestReceiptFields('Payment Method: Cash & Credit card')).toEqual({})
  expect(suggestReceiptFields('Bank: BPI 1234')).toEqual({})
})

test('a second shop scan supplies the item and verifies a misread peso sign against checkout arithmetic', () => {
  const text = [
    'Merchandise Subtotal P500', 'Shipping Fee P40', 'Shipping Discount Subtotal £20',
    'Shopee Voucher Applied -P50', 'Order Total £470', 'Payment Method: SPayLater',
  ].join('\n')
  const footer = 'Preferred Valley Depot © View Shop\nRound Glass Dining Plates\nShop Rating\nOrder Total £470'
  expect(suggestReceiptFields(text, footer)).toEqual({
    merchant: 'Valley Depot', title: 'Round Glass Dining Plates', amount: '470.00', paymentMethod: 'Pay Later',
  })
  expect(suggestReceiptFields(text.replace('P500', 'P501'), footer).amount).toBeUndefined()
  expect(suggestReceiptFields('Currency: GBP\n' + text, footer).amount).toBeUndefined()
  expect(suggestReceiptFields(text, 'Currency: GBP\n' + footer).amount).toBeUndefined()
  expect(suggestReceiptFields('Order Total £470').amount).toBeUndefined()
})
