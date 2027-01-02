# Finance implementation and verification

This record covers Phase 3 of the [desktop plan](../plan.md#build-order). For current instructions, see the [Finance guide](../guides/finance.md). For the wider engineering sequence, see [architecture](../engineering/architecture.md#engineering-sequence).

## Step 7 — Finance implementation reference

Finance uses RedTally as a development reference for layout, navigation, workflows, validation and reporting rules. Redstein builds and runs without the RedTally repository, services or credentials. It never calls RedTally APIs, shares its database or synchronizes records with it.

The paths below are relative to the RedTally repository.

| RedTally source | What to match in Redstein |
|---|---|
| `app/(dashboard)/_components/DashboardHeader.tsx` and `app/(dashboard)/expense-groups/[id]/[[...tab]]/page.tsx` | Overview and Expense Groups at the top level, with Expenses and other tabs inside a group. |
| `app/(dashboard)/page.tsx` and `app/(dashboard)/_home/dashboard/DashboardFilters.tsx` | Manila month, first group selected initially, multiple group selection and a distinct prompt when no groups are selected. |
| `app/(dashboard)/_home/dashboard/DashboardReport.tsx` and `app/globals.css` | Panel order, typography, color, peso amounts and links from category totals to filtered expenses. |

### Step 7 milestones

Repeat these checks at wide and narrow widths with sample data, AI off and RedTally unavailable. Use a simulated provider for the optional OpenAI controls.

| Steps | Regression checks |
|---|---|
| 7.1–7.5 · Overview | Preserve the Ask Redstein draft. Check Manila month defaults, equivalent periods, budget progress, upcoming expenses, cumulative spending and merchant totals. Distinguish no selected groups from zero spending. Give two groups the same category name and reconcile each link to its own group through the cutoff date. |
| 7.6–7.9 · Groups and history | Switch groups and visit all [six tabs](../guides/finance.md#a-day-in-finance). Change a budget and open incoming bills. Combine search, date, category, method and provider filters. Reconcile daily totals across a page boundary. |
| 7.10–7.12 · Editing | Invalid or canceled entries leave totals unchanged. Creating, editing and deleting an expense updates history, Dashboard and Overview once. Category renames preserve totals and targets. Check deletion guards. Disable a provider in one group and confirm past expenses remain searchable and retain it when edited. |
| 7.13 · Recurring | Create, edit, pause, resume and delete schedules. Check missed dates, short months, end dates and unavailable banks. Run twice and reopen Finance. Each due entry posts once and survives schedule deletion. |
| 7.14 · Billing | Compare the SPayLater preview and Billing by group and due date. Open each installment’s purchase. Toggling paid status changes Incoming bills without changing spending. Keep the status until the last installment for that bill is removed. |
| 7.15–7.16 · Reports and navigation | Repeat the four [parity checks](#phase-3-parity-review). |
| 7.17 · Group management | Create, rename, duplicate and delete groups. Verify [copy and deletion rules](../guides/finance.md#a-day-in-finance), independent edits, report totals and recovery after a failed copy. |
| 7.18 · Files | Import each [supported format](../guides/finance.md#import-and-export-expenses). Check rejected rows and unchecked duplicates. Reconcile every export format across filtered pages. |
| 7.19–7.19.1 · Receipts | Test selection, paste, corrections and cancellation offline. Check [scanner layout](../guides/finance.md#receipt-scanning) and independent scrolling for long suggestions. With a simulated provider, verify the model selection is independent of chat, reopening reuses the list and only an explicit scan sends the image. |

### Phase 3 parity review

The December 14, 2026 comparison of Redstein `05fea8f` and RedTally `203c995` found four issues. Steps 7.15 and 7.16 fixed them. Keep these cases in the regression suite.

- **Category limit.** Create eleven categories with ₱1 each. Overview shows ten rows. Dashboard shows all eleven, totals ₱11 and opens the last category.
- **Manila midnight.** Leave Finance open across midnight. Check the cutoff, overdue list and newly due entries. Run twice to rule out duplicate postings.
- **Tab state.** Switch from grouped Expenses to Categories and back. Dashboard follows the selected Expenses month and keeps the last valid month when All months is selected. Overview retains its own month.
- **Overview links.** Open a purchase by ID, an exact merchant within its group and period, and a group budget for the selected month. Returning restores filters and keyboard focus.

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

Earlier checks included a 500-row export at ₱1.25 per purchase. CSV, XLSX and PDF each totaled ₱625.00. In a network-blocked provider simulation, GPT-6.3 Astra remained available after switching to Tesseract and back, with one model-list request. Live model access and recognition quality remain unverified.

For window-session limits and persistent preferences, see [local data](../setup.md#local-data).
