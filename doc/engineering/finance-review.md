# Finance implementation and verification

This record covers Phase 3 of the [desktop plan](../plan.md#build-order). For current instructions, see the [Finance guide](../guides/finance.md). For the wider engineering sequence, see [architecture](architecture.md#engineering-sequence).

## Step 7 — Finance implementation reference

Finance uses RedTally as a development reference for layout, navigation, workflows, validation and reporting rules. Redstein builds and runs without the RedTally repository, services or credentials. It never calls RedTally APIs, shares its database or synchronizes records with it.

The paths below are relative to the RedTally repository.

| RedTally source | What to match in Redstein |
|---|---|
| `app/(dashboard)/_components/DashboardHeader.tsx` and `app/(dashboard)/expense-groups/[id]/[[...tab]]/page.tsx` | Overview and Expense Groups at the top level, with Expenses and other tabs inside a group. |
| `app/(dashboard)/page.tsx` and `app/(dashboard)/_home/dashboard/DashboardFilters.tsx` | Manila month, first group selected initially, multiple group selection and a distinct prompt when no groups are selected. |
| `app/(dashboard)/_home/dashboard/DashboardReport.tsx` and `app/globals.css` | Panel order, typography, color, peso amounts and links from category totals to filtered expenses. |

Keep sample data local to the desktop preview. Test two groups with identically named categories. Selecting a category row must show only that group’s expenses through the report’s cutoff date. Confirm the totals on a wide and a narrow window. Step 7 requires no provider key or live financial account.

### Step 7 milestones

Use local sample data with AI off. For Step 7.19.1, simulate a connected provider to exercise the optional OpenAI controls. Steps 7.19 and 7.19.1 shipped together. Step 7.20 records the application revision tested.

| Step | Status | Commit | Review check |
|---|---|---|---|
| 7.1 | Complete | `7fca0d9` | **Finance navigation and Overview.** Open Finance from the rail and return to the same Ask Redstein draft. |
| 7.2 | Complete | `6594457` | **Sample data and filters.** Check Manila month defaults, multiple groups, no selection and zero spending. |
| 7.3 | Complete | `0d4e097` | **Summary cards.** Compare equivalent periods and check budget progress and upcoming expenses. |
| 7.4 | Complete | `a36be8e` | **Spending trends and breakdowns.** Check the cumulative chart, recent expenses and totals by category and merchant. |
| 7.5 | Complete | `c770a18` | **Category drill-down.** Reconcile filtered expenses to the category total and restore Overview filters on return. |
| 7.6 | Complete | `1e1cb66` | **Expense Groups navigation.** Switch groups and check all six tabs in RedTally order. |
| 7.7 | Complete | `e479eef` | **Group Dashboard.** Change a monthly budget, inspect a category and open incoming bills. |
| 7.8 | Complete | `be2a94c` | **Expense search and filters.** Combine search, date, category, payment method and provider filters. |
| 7.9 | Complete | `41875d0` | **Grouped expense summaries and pagination.** Switch between table and daily groups. Check daily totals across a page boundary. |
| 7.10 | Complete | `6a58dfa` | **Create, edit and delete sample expenses.** Verify validation and cancellation. Check that each change updates history, Dashboard and Overview once. |
| 7.11 | Complete | `d24d38c` | **Categories and monthly budgets.** Create a category, use it for an expense and rename it. Verify unchanged monthly totals and targets. Only categories without expenses or recurring schedules can be deleted. |
| 7.12 | Complete | `af9067c` | **Payment Provider.** Configure bank methods and Pay Later products per group. Switch groups and reopen Finance in the same session. Verify that disabled providers remain searchable in history and existing expenses retain their recorded provider when edited. |
| 7.13 | Complete | `849bdf0` | **Recurring expenses.** Create, edit, pause, resume and delete schedules. Run due entries twice, reopen Finance and check totals. Verify missed dates, short months, end dates and unavailable banks. Deleting a schedule preserves posted expenses. |
| 7.14 | Complete | `05fea8f` | **Billing.** The expense preview and Billing share one SPayLater calculator. Group installments by expense group and due date, excluding interest and fees. Check that each installment opens its purchase and that marking a bill paid or unpaid updates Incoming bills without changing spending. The window session retains paid status until the last installment for that bill is removed. |
| 7.15 | Complete | `37c0860` | **Dashboard calculations and Manila date fixes.** Reconcile all eleven categories in the group dashboard while keeping Overview’s ten-row limit. Cross Manila midnight with Finance open and verify that the report cutoff advances and newly due expenses post exactly once. |
| 7.16 | Complete | `b631ee9` | **Navigation, filters and Overview drill-down parity.** Preserve grouped mode across tabs and carry the Expenses month into Dashboard. Open a recent purchase, a merchant’s exact expenses and a group budget from Overview. Verify filters on return. |
| 7.17 | Complete | `ec32b5f` | **Expense group management.** Create, rename, duplicate and delete a sample group. Check that changes to the copy leave the original intact and that the group selector and reports reflect each operation. |
| 7.18 | Complete | `59cb580` | **Expense import and export.** Import sample CSV, TSV, XLSX and text-based PDF files into one group. Check invalid rows and reconcile filtered CSV, PDF and XLSX exports with the displayed expenses and totals. |
| 7.19 | Complete | `7d86321` | **Receipt scanning and OCR.** Select or paste a sample receipt image, review and correct locally recognized fields, then save one expense. Verify that canceling leaves totals unchanged. |
| 7.19.1 | Complete | `7d86321` | **OpenAI receipt scanning.** Choose a compatible receipt model independently of chat. Send the preview only on explicit scan. Keep local OCR available offline. |
| 7.20 | Complete | Tested `7d86321` | **[Final regression and parity verification](#step-720-verification).** Recheck all Finance workflows and the December 14 findings at wide and narrow widths with AI off and RedTally unavailable. |

### Phase 3 parity review

On December 14, 2026, we compared Redstein `05fea8f` with the local RedTally source at `203c995`. The desktop build and all 82 tests passed. A separate comparison of 192 SPayLater inputs matched for both due days, all four terms, cutoff dates, centavo rounding and date boundaries. Finance uses local sample data and has no RedTally runtime dependency.

In Electron, Personal and Household totaled ₱4,499.75. Personal Groceries opened two expenses totaling ₱552.25 at desktop width. At 610 pixels, Household Groceries opened one expense for ₱1,599.50. Returning preserved both groups and the report total.

Steps 7.15 and 7.16 addressed all four findings below. [Step 7.20](#step-720-verification) repeated the checks at wide and narrow widths.

| Priority | Original finding at `05fea8f` | Regression check |
|---|---|---|
| High | The group dashboard reused the Overview limit in `summary.ts`. An isolated run with eleven ₱1 categories produced ₱11 spent but only ten visible categories totaling ₱10. | Keep Overview limited and show all eleven categories on the group dashboard. Reconcile their sum and open the last category. |
| High | `FinanceScreen.tsx` supplied a render-time date to `sampleSchedules.ts`. A window left open across Manila midnight could miss newly due entries. | Advance the clock past midnight without reopening Finance. Verify the report cutoff and due list refresh, then run twice and check for one posting. |
| Medium | In Electron, Expenses → Grouped by day → Categories → Expenses reset to Table. The month filter in `GroupExpenses.tsx` also stayed local when switching to Dashboard. | Preserve grouped mode across tabs and carry the selected expense month into Dashboard. Keep Overview independent. |
| Medium | `FinanceSummary.tsx` rendered recent expenses, merchants and group budgets as static rows. RedTally’s `DashboardReport.tsx` linked them to details. | Open the exact purchase, the exact merchant within its group and period, and the corresponding monthly group dashboard. Check the return path. |

**Step 7.15 verification.** All 86 desktop tests and the production build passed. The Dashboard test reconciled eleven ₱1 categories to ₱11 and opened the last category's expense list. Overview showed ten categories. Simulated Manila midnights advanced the report cutoff and moved an overdue schedule to Needs attention. Running due expenses twice posted one newly due entry.

**Step 7.16 verification.** All 90 desktop tests passed with four workers, and the production build passed. Group tabs retain the applied filters and grouped view. Dashboard follows the selected Expenses month and keeps the last valid month when All months is selected. Overview links open one purchase by ID, exact merchant matches within the group and period, or the group’s monthly Dashboard. Returning restores focus and preserves the Overview month and groups.

**Step 7.17 verification.** All 96 desktop tests passed with four workers, and the production build passed. Create a group from Expense Groups. Open Settings on a group card or inside a group to rename, duplicate or delete it. A copy includes categories, purchases, monthly budgets, payment providers and bill payment status. Recurring schedules stay in the original group. Deletion requires an empty group with no categories, expenses, recurring schedules or active budgets. Tests covered independent edits, Overview totals, reopening Finance and recovery from a failed copy.

**Step 7.18 verification.** The desktop build and all 114 tests passed. In an isolated Electron window, CSV, TSV, XLSX and a selectable-text PDF statement imported into Personal. A filtered export of 500 purchases at ₱1.25 each produced 500 rows totaling ₱625.00 in both CSV and XLSX. The PDF report contained all 500 purchases and the same total.

**Step 7.19 verification.** The production build and all 128 desktop tests passed. An isolated Electron test with external network access blocked exercised file selection and paste using a synthetic receipt. Both scans recognized ₱224.00 with zero external requests. Canceling left ₱737.25 unchanged. Correcting the amount to ₱225.25 and saving once brought the total to ₱962.50.

The [expense editor](../../apps/desktop/src/finance/ExpenseEditor.css) places the [suggestions panel](../../apps/desktop/src/finance/ReceiptImageInput.css) after the scanner when a scan returns fields. The preview and scanner controls stay visible. Long suggestion lists scroll independently.

**Step 7.19.1 verification.** The desktop build, 141 desktop tests and 27 backend tests passed. A network-blocked Electron check simulated a connected provider, selected GPT-6.3 Astra, reopened the editor and switched to Tesseract and back. The model list loaded once, and the selection stayed available. Tesseract ran real offline OCR. OpenAI responses were simulated. Live recognition quality and account access remain unverified.

### Step 7.20 verification

On December 15, 2026, the production desktop build passed against application code at `7d86321`. All 144 desktop tests and 27 backend tests passed. Vite warned about bundles larger than 500 kB. Isolated Electron windows used sample data with no provider key, HTTP(S) blocked and no RedTally service. The checks recorded zero external requests. The comparison used the [December 14 findings](#phase-3-parity-review) and expected sample results. Live OpenAI recognition was outside this offline check.

| Workflow | Window widths in pixels | Results |
|---|---|---|
| Overview and Dashboard | 1380, 610 | Personal and Household totaled ₱4,499.75. Groceries opened ₱552.25 and ₱1,599.50 respectively. The group Dashboard reconciled eleven ₱1 categories and opened the last one. Overview kept its ten-row limit. |
| Navigation and groups | 1380, 610 | Purchase, merchant and budget links returned to the saved selection and focus. Grouped November expenses retained ₱215 across tabs. Dashboard followed November while Overview stayed in December. Creating, renaming, deleting and copying groups preserved the original. Including the Personal copy brought the total to ₱5,237.00. |
| Expenses and offline receipts | 1366, 610 | Selecting and pasting a synthetic receipt each produced ₱224.00 with Tesseract. Cancel preserved ₱737.25. Saving ₱225.25 raised spending to ₱962.50. Editing to ₱72.75 gave ₱810.00 and deletion restored ₱737.25. Combined filters, grouped history, the separate suggestions panel and the unsent Ask Redstein draft passed. |
| Categories, budgets and providers | 1440, 610 | Created and renamed a category, checked the deletion guard, changed and removed a budget, and enabled a bank transfer provider and a Pay Later product. |
| Recurring and Billing | 1440, 610 | With Finance open across simulated Manila midnight, two runs posted one ₱250.25 expense. A ₱1,000 SPayLater purchase split into ₱333.34, ₱333.33 and ₱333.33. Paid and unpaid toggles worked. An independent calendar check matched all 1,056 installments across 192 cases. |
| Import and export | 1280, 390 | CSV accepted 27 of 29 rows, disabling a negative amount and leaving a duplicate unchecked. TSV, XLSX and a selectable-text PDF brought the filtered count to 30. From grouped page two, CSV, XLSX and PDF exports each contained the same 30 titles and ₱45.50 total. |

The [recurring regression test](../../apps/desktop/tests/recurring-expenses.test.tsx) covers a 501-day backlog with a second schedule waiting. The first run posted 500 entries and prompted another run. The next posted both remaining entries. A third posted none. History showed 502 expenses totaling ₱526.00.

**Preview limitations.** The comparison used source code and sample records without a live RedTally instance. Each manual recurring run stops at 500 postings, so a large backlog can delay another schedule until the next run. Finance records still use browser storage inside Electron. Phase 5 will introduce SQLite reporting.

| Storage | What survives |
|---|---|
| Window session (`sessionStorage`) | Group changes, categories, expenses including imports, payment providers, recurring schedules, bill payment status and budgets for new or copied groups survive a reload in the same window. Closing the window ends the session. |
| Local preferences (`localStorage`) | Monthly budget overrides for the original Personal, Household and Travel groups, the chosen scanning method and the last successful OpenAI receipt model persist between launches of the same preview. |
