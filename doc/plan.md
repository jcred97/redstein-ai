# Redstein desktop plan

**Phase 3 is complete.** The Windows preview includes **Ask Redstein** and a manual **Finance** workspace with sample data. [Engineering Step 8](#build-order) prepares separate conversation histories for future workspace assistants.

## Available today

- [The Windows preview](setup.md#windows-desktop-preview) opens a new **Ask Redstein** chat. **Recents** reopens saved chats. Connect OpenAI in **JR → Settings** to send a message. You can switch to Finance and return to your draft. **My desk** is a placeholder.
- **Finance** works without a provider key. Its sample reports, expense entry, file tools and local receipt scanner run on the desktop. RedTally is a design and calculation reference only. Redstein does not connect to it or share its database.
- [The browser app](web.md) uses Ollama for replies and supports saved memories. Desktop and browser chat have separate interfaces and conversation histories.

## A day in Finance

Select **Finance** in the main rail to see [Overview](#finance-overview-phase-3). Open **Expense Groups** to create a group or choose one such as **Personal**. Each group has six tabs.

| Tab | What you can do |
|---|---|
| Dashboard | Review the selected month, adjust the budget, open a category and inspect incoming bills. |
| Expenses | Search, filter, group by day, import or export purchases, and add, edit or delete an expense. |
| Recurring | Create, edit, pause or resume schedules. Select **Run due expenses** to post due entries. |
| Billing | Review SPayLater installments, open the purchase and mark a bill paid or unpaid. Estimates exclude interest and fees. |
| Categories | Create or rename a category. Move or remove its purchases and schedules before deleting it. |
| Payment Provider | Choose the banks and Pay Later providers available to the group. |

To try a receipt, select **+ New Expense** in **Dashboard** or **Expenses**. Enter details manually or [scan a receipt](setup.md#receipt-scanning). Review the suggestions and choose **Use** for each field you want. With SPayLater selected, a wide window shows expense details, installment fields, the scanner and suggestions in four columns. The layout stacks on smaller screens.

Use sample records for this workflow. See [Storage decisions](#storage-decisions) for what survives a restart.

## Finance Overview (Phase 3)

The **Sample data** label identifies the preview. The desktop layout keeps Redstein’s main rail and window controls and follows RedTally’s dark panels, red accents and right-aligned peso amounts. The cumulative chart and recent expenses sit beside the category and merchant breakdowns on wide screens. The panels stack as the window narrows.

1. **Choose the scope.** Overview starts with the current Manila month and the first expense group. Select multiple groups to combine them. Clearing all groups prompts you to select one. A group with no spending shows ₱0.00.
2. **Read the totals.** The current month includes spending through today in Manila. The comparison uses the equivalent part of the previous month, ending at its last day if necessary. Future months omit the comparison. **Budget progress** separates spending in groups without a target.
3. **Check schedules.** **Upcoming expenses** starts from today regardless of the report month. Blocked or overdue schedules appear under **Needs attention**. The date refreshes at Manila midnight and when the window regains focus.
4. **Inspect a charge.** Follow a recent purchase, merchant or category to the matching expenses. Overview shows up to ten categories. The group Dashboard shows the full breakdown. Returning to Overview restores the month and groups. In **Budgets by group**, select a group to open its Dashboard for the report month.

### Step 7 milestones

See the [engineering checks and commits](architecture-review.md#step-7-milestones) for each milestone.

| Step | Status | Finance workflow |
|---|---|---|
| 7.1 | Complete | Finance navigation and Overview |
| 7.2 | Complete | Sample data and filters |
| 7.3 | Complete | Summary cards |
| 7.4 | Complete | Spending trends and breakdowns |
| 7.5 | Complete | Category drill-down |
| 7.6 | Complete | Expense Groups navigation |
| 7.7 | Complete | Group Dashboard |
| 7.8 | Complete | Expense search and filters |
| 7.9 | Complete | Grouped expense summaries and pagination |
| 7.10 | Complete | Create, edit and delete sample expenses |
| 7.11 | Complete | Categories and monthly budgets |
| 7.12 | Complete | Payment Provider settings for Banks and Pay Later |
| 7.13 | Complete | Recurring expenses |
| 7.14 | Complete | Billing |
| 7.15 | Complete | Dashboard calculations and Manila date fixes |
| 7.16 | Complete | Navigation, filters and Overview drill-down parity |
| 7.17 | Complete | Expense group management |
| 7.18 | Complete | Expense import and export |
| 7.19 | Complete | Receipt scanning and OCR |
| 7.19.1 | Complete | OpenAI receipt scanning with a separate model picker and offline Tesseract option |
| 7.20 | Complete | Final regression and parity verification |

## Build order

The [Step 7.20 review](architecture-review.md#step-720-verification) closed Phase 3. Product phases describe what users can do. The [engineering sequence](architecture-review.md#engineering-sequence) lists the implementation steps.

**Engineering Step 8 is next.** Before Phase 4, assign stable workspace and assistant IDs to conversations. Existing desktop chats belong to Ask Redstein. Scope list, open, save, delete and history operations on the server. Verify that renaming an assistant preserves its threads and that one workspace cannot read or change another workspace’s chats.

**Engineering Step 9** will add the Phase 4 Finance assistant panel. The lower-right launcher will open it over the current Finance screen with the selected groups, period and filters. Minimizing it should preserve the conversation, draft and page position. Ask Redstein will keep its own thread. The long-term goal is a specialist for each workspace whose display name the user can choose.

| Phase | Deliverable | Review check |
|---|---|---|
| 1. Local provider setup · Complete | FastAPI tests the OpenAI key and saves it encrypted in SQLite. | Reopen Settings and see the key suffix. A failed replacement preserves the working key. Disconnect removes it. |
| 2. Ask Redstein · Complete | The active chat supplies conversation context. Older messages are summarized as the conversation grows. | Reopen a chat and ask a follow-up about an early message. Start a new chat and verify it has its own context. |
| 3. Manual Finance workspace · Complete | [Finance workflows](#step-7-milestones) use labeled sample data. | With AI off, select a month and multiple groups. Open a category, reconcile the expenses to its total, then return with the filters intact. |
| 4. Finance chat panel | Add the lower-right launcher and specialist panel with a temporary display name. | Type a draft, minimize, and reopen. The draft and selected Finance view survive. The main Redstein chat retains its own draft. |
| 5. Local Finance records | Store Finance records in Redstein’s SQLite database. Use Redstein’s FastAPI backend for Overview and expense details. | With RedTally unavailable, restart Redstein and verify that saved test expenses still add up to the Overview total for the selected group and month. Verify an inaccessible group returns no private records. |
| 6. Answers backed by records | Give the Finance assistant and Redstein access to that report. Scope conversation history and memory retrieval to the active context. | Ask both assistants for the total shown on screen and follow each answer to its records. Check an unavailable report separately from an empty period. |
| 7. Saved expense entry | Connect the Step 7.10 entry form to Redstein’s FastAPI validation and SQLite storage. | Reject invalid entries. Restart Redstein and verify a valid expense appears once in the list and updated total. |
| 8. Additional workspaces | Choose Health or Fitness. Define its first manual task, record types, and named assistant before adding the next workspace. | Complete the task by hand, then ask the specialist about the same saved record. |

## Storage decisions

**Current storage.** FastAPI stores desktop chats, the encrypted OpenAI key, browser conversations and memories in [local SQLite](setup.md#local-data). Keep the encryption secret with your private backups. Preserve messages and memories during schema changes.

**Finance preview.** The window session holds sample group changes, expenses, imports, schedules, categories, payment providers and bill status. Budget changes for new or copied groups also last for the session. Budget overrides for the three original groups and receipt scanner preferences use local storage. Export expenses before closing the window to retain a copy.

**Planned storage.** Phase 5 introduces SQLite Finance records separate from the sample data. In Phase 6, both assistants and the Finance screen will share the same authorized reporting query. Answers should show currency, period and a way to inspect the records. A failed lookup must remain distinguishable from zero spending. Phase 7 connects expense entry to persistent records. Future workspaces can define their own records. A later move to Supabase could stay behind FastAPI to preserve the desktop API.
