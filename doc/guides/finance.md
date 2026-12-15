# Finance preview

Open the [Windows desktop preview](../setup.md#windows-desktop-preview) and select **Finance**. Use sample records. Most changes last for the window session. [Check what persists](../setup.md#local-data) before closing it.

## A day in Finance

Start in [Overview](#finance-overview-phase-3). Open **Expense Groups** to create a group or choose one such as **Personal**. Each group has six tabs.

| Tab | What you can do |
|---|---|
| Dashboard | Review the selected month, adjust the budget, open a category and inspect incoming bills. |
| Expenses | Search, filter, group by day, import or export purchases, and add, edit or delete an expense. |
| Recurring | Create, edit, pause or resume schedules. Select **Run due expenses** to post due entries. |
| Billing | Review SPayLater installments, open the purchase and mark a bill paid or unpaid. Estimates exclude interest and fees. |
| Categories | Create or rename a category. Move or remove its purchases and schedules before deleting it. |
| Payment Provider | Choose the banks and Pay Later providers available to the group. |

## Finance Overview (Phase 3)

The **Sample data** label identifies the preview. The desktop layout keeps Redstein’s main rail and window controls and follows RedTally’s dark panels, red accents and right-aligned peso amounts. The cumulative chart and recent expenses sit beside the category and merchant breakdowns on wide screens. The panels stack as the window narrows.

1. **Choose the scope.** Overview starts with the current Manila month and the first expense group. Select multiple groups to combine them. Clearing all groups prompts you to select one. A group with no spending shows ₱0.00.
2. **Read the totals.** The current month includes spending through today in Manila. The comparison uses the equivalent part of the previous month, ending at its last day if necessary. Future months omit the comparison. **Budget progress** separates spending in groups without a target.
3. **Check schedules.** **Upcoming expenses** starts from today regardless of the report month. Blocked or overdue schedules appear under **Needs attention**. The date refreshes at Manila midnight and when the window regains focus.
4. **Inspect a charge.** Follow a recent purchase, merchant or category to the matching expenses. Overview shows up to ten categories. The group Dashboard shows the full breakdown. Returning to Overview restores the month and groups. In **Budgets by group**, select a group to open its Dashboard for the report month.

## Import and export expenses

In a group’s **Expenses** tab, choose **Import Expenses**. Use sample CSV, TSV, XLSX or selectable-text PDF files up to 5 MB with at most 500 expense rows per selected sheet. Map date, description, amount in PHP and optional merchant. Choose a date order for ambiguous dates. Statement PDFs support up to 30 pages with selectable text and separate debit, withdrawal or purchase columns. Scanned images require OCR. Review the selected rows and total, then choose one category. Invalid rows are disabled. Existing matches and repeated occurrences start unchecked. Imported expenses stay in the window session.

**Export Expenses** includes every page matching the applied filters. Use CSV or XLSX for tabular data. The PDF is a printable report with a total, separate from the statement layout used for imports. All file processing runs locally.

## Receipt scanning

Open **Expenses → + New Expense**. Under **Receipt image**, choose or paste a PNG, JPEG or WebP image up to 8 MB and 16 megapixels.

In **New Expense → Receipt image**, [**OpenAI Vision**](../setup.md#configure-openai) is the default when a key is connected in **Settings → AI providers**. The app remembers an explicit choice of **Local OCR (Tesseract)**. The receipt picker lists GPT-6 and newer models from the saved key using the chat model names. It initially prefers GPT-6 Luna when available. Switching methods or reopening the dialog reuses the model list. Choose **Refresh models** to check again. Changing or disconnecting the key clears the cache. A successful scan remembers its model separately from chat. If that model disappears, select another or switch to local OCR.

Selecting or pasting an image previews it locally. **Scan with OpenAI** sends a JPEG copy through FastAPI using the encrypted key from Settings. API charges may apply. The request excludes chat history and other Finance records and sets `store` to false. Canceling stops the app from applying a late response. A request already sent may still be processed. Without a connected key, local OCR is the default. Tesseract reads the image automatically on the device using bundled English data. Both methods let you review and correct fields before saving.

Choose **Use** for each suggestion you want, correct any errors, check the category and select **Save expense**. The app saves the reviewed fields without attaching the receipt. **Remove** clears the image and suggestions while keeping fields already applied. **Cancel** discards the draft.

| Window width | New Expense layout |
|---|---|
| 1024 px and wider | Expense details, optional SPayLater fields, receipt scanner and suggestions share one row. Suggestions occupy column four with SPayLater and column three otherwise. |
| 768–1023 px | Two columns. With SPayLater, the scanner and suggestions share the second row. Otherwise suggestions span the second row. |
| Below 768 px | The same panels stack in one column. |

See the [Finance verification record](../engineering/finance-review.md#step-720-verification) for tested workflows and limitations.
