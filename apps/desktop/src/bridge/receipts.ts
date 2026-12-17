export type ReceiptSuggestions = {
  title?: string
  merchant?: string
  amount?: string
  date?: string
  time?: string
  paymentMethod?: 'Cash' | 'Debit card' | 'Credit card' | 'Bank transfer' | 'Bank payment' | 'Pay Later' | ''
  bank?: string
}

export interface ReceiptBridge {
  listReceiptModels(refresh?: boolean): Promise<{ models: string[] } | { error: string }>
  scanOpenAIReceipt(model: string, image: string): Promise<{ suggestions: ReceiptSuggestions } | { error: string }>
  cancelReceiptScan(): Promise<void>
}
