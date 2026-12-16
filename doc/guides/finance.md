# Finance preview

Open the [Windows desktop preview](../setup.md#windows-desktop-preview) and select **Finance**. **Finance uses sample data.** Most changes last only for this window. [Export expenses](#import-and-export-expenses) before closing it and [check which preferences persist](../setup.md#local-data). Manual entry and local receipt scanning work without an OpenAI key.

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

Open **Settings** on a group card or inside the group to rename, duplicate or delete it. A copy has independent categories, purchases, monthly budgets, payment providers and bill payment status. Recurring schedules stay in the original. To delete a group, first clear its categories, expenses, recurring schedules and active budgets.

**Run due expenses** posts up to 500 entries at a time. If prompted, run it again to finish the backlog. Deleting a schedule leaves posted expenses in place.

## Finance Overview (Phase 3)

1. **Choose the scope.** Overview starts with the current Manila month and the first expense group. Select multiple groups to combine them. Clearing all groups prompts you to select one. A group with no spending shows ₱0.00.
2. **Read the totals.** The current month includes spending through today in Manila. The comparison uses the equivalent part of the previous month, ending at its last day if necessary. Future months omit the comparison. **Budget progress** separates spending in groups without a target.
3. **Check schedules.** **Upcoming expenses** starts from today regardless of the report month. Blocked or overdue schedules appear under **Needs attention**. The date refreshes at Manila midnight and when the window regains focus.
4. **Inspect a charge.** Follow a recent purchase, merchant or category to the matching expenses. Overview shows up to ten categories. The group Dashboard shows the full breakdown. Returning to Overview restores the month and groups. In **Budgets by group**, select a group to open its Dashboard for the report month.

## Import and export expenses

In a group’s **Expenses** tab, choose **Import Expenses**. File processing stays on your device.

1. Select a sample CSV, TSV, XLSX or selectable-text PDF up to 5 MB. Each selected sheet can contain up to 500 expense rows. PDF statements can have up to 30 pages and need a separate debit, withdrawal or purchase column. Scanned statements require OCR before import.
2. Map the date, description, PHP amount and optional merchant. Choose a date order for ambiguous dates.
3. Review the selected rows and total, then choose one category. Invalid rows are disabled. Existing matches and repeated occurrences start unchecked.

**Export Expenses** includes every page matching the applied filters. Use CSV or XLSX for tabular data. The PDF is a printable report with a total, separate from the statement layout used for imports.

## Receipt scanning

Open **Expenses → + New Expense**. Under **Receipt image**, choose or paste a PNG, JPEG or WebP image up to 8 MB and 16 megapixels.

Selecting or pasting an image previews it locally. The scanner depends on your choice and whether you have [connected OpenAI](../setup.md#configure-openai).

- **Local OCR (Tesseract)** runs automatically on your device using bundled English data. It is the default without a key. The app remembers an explicit choice of local OCR even after you connect a key.
- **OpenAI Vision** is the default with a connected key unless you chose local OCR. Only **Scan with OpenAI** sends a JPEG copy through FastAPI. API charges may apply. The request sets `store` to false and excludes chat history and other Finance records. Canceling prevents late results from changing the draft. OpenAI may still process a request already sent.

**Model selection.** The receipt picker lists available GPT-6 and newer models and initially prefers GPT-6 Luna. After a successful scan, it remembers the model independently of chat. If the model disappears, choose another or switch to local OCR. Reopening the editor or switching methods reuses the list. Choose **Refresh models** to reload it. Changing or disconnecting the key clears the cache.

Choose **Use** for each suggestion you want, correct any errors, check the category and select **Save expense**. The app saves the reviewed fields without attaching the receipt. **Remove** clears the image and suggestions while keeping fields already applied. **Cancel** discards the draft.

| Window width | New Expense layout |
|---|---|
| 1024 px and wider | Expense details, optional SPayLater fields, receipt scanner and suggestions share one row. Suggestions occupy column four with SPayLater and column three otherwise. |
| 768–1023 px | Two columns. With SPayLater, the scanner and suggestions share the second row. Otherwise suggestions span the second row. |
| Below 768 px | The same panels stack in one column. |

See the [Finance verification record](../engineering/finance-review.md#step-720-verification) for tested workflows and limitations.
