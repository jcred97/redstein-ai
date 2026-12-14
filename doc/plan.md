# Redstein desktop plan

Redstein is one desktop app with workspaces you can use by hand or with an assistant. The app launches into a new **Ask Redstein** chat, with saved chats in **Recents** and **My desk** available in the rail. Each workspace has its own screens, business records, and a specialist whose name you choose.

## Starting point

The Windows app has a navigation rail and an Ask Redstein chat screen that uses the OpenAI key saved through Settings. FastAPI stores the key encrypted in local SQLite. The browser app uses Ollama for chat and stores its conversations, messages, and memories in SQLite. [Run the desktop preview](setup.md#windows-desktop-preview) · [Use the browser app](web.md)

## A day in Finance

Finance is a standalone replica of the current RedTally inside Redstein. Match its interface, workflows, business rules and calculations. RedTally serves only as a development reference. Finance has no RedTally integration, API calls, shared database or synchronization.

Select **Finance** in Redstein’s main rail to open **Overview**. The Finance rail has two destinations.

- **Overview** reports spending across the selected expense groups.
- **Expense Groups** opens individual groups. Within a group, follow RedTally’s tab order of **Dashboard**, **Expenses**, **Recurring**, **Billing**, **Categories**, and **Payment Provider**.

Phase 3 covers [Overview and the expense group workflows](#step-7-milestones). Keep Finance usable with AI turned off.

In Phase 4, a lower-right chat button opens the named Finance assistant over the current screen. It receives the selected expense groups, period, and filters. Minimizing it preserves the draft, conversation, and page position. Returning to **Ask Redstein** restores the main assistant’s separate thread.

Redstein owns all Finance records and reporting calculations. Ask Redstein and the Finance assistant can request data through Redstein’s backend, which enforces access to the selected groups. The Finance screen and both assistants use the same reporting query. An answer gives the currency, period and a way to inspect the underlying records. A failed lookup is reported as unavailable. Zero spending is a successful result.

## Finance Overview (Phase 3)

Engineering Step 7 builds a working Overview with clearly labeled **Sample data**. Use RedTally’s desktop layout as the visual reference. Keep Redstein’s window controls and main rail. Inside Finance, match RedTally’s dark background, rounded bordered panels, red accents, spacing, labeled controls and right-aligned Philippine peso amounts.

1. **Choose the scope.** Start with the current month in Manila and the first expense group. Let users select multiple groups and show the included groups above the report. Clearing all groups prompts the user to select one. A selected group with no spending shows ₱0.00.
2. **Review spending.** Start with RedTally’s three summary cards. Show spending, expense count and the prior-period comparison in the first card. Follow with **Budget progress** and **Upcoming expenses**. Upcoming expenses start from today regardless of the reporting month. Show **Needs attention** when relevant.
3. **Compare trends.** Place the cumulative spending chart and **Recent expenses** on the left, with **Spending by category** and **Spending by merchant** on the right. Use a solid red line for the selected period and a dashed gray line for the previous one. Stack panels as the window narrows.
4. **Inspect a category.** Show the group name beside each category. Selecting a total opens the matching expenses for that group, category and period. The rows must add up to the selected amount. Returning to Overview preserves the month and group selections.

Use the same sample records for totals and details. In Step 7.10, add an expense, change its amount and confirm deletion. Verify that the original totals return. Phase 5 introduces local SQLite reporting and Phase 7 saves real expense entries.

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
| 7.20 | Planned | Final regression and parity verification |

## Build order

Steps 7.1–7.19 and 7.19.1 are complete. **Step 7.20 is next.** Verify all Finance workflows at wide and narrow widths with AI off and RedTally unavailable. Recheck the fixes from the [December 14 parity review](architecture-review.md#phase-3-parity-review). Engineering Step 8 then introduces workspace and assistant identities before Phase 4.

The [architecture review](architecture-review.md) records the proposed chat fixes and refactoring steps for sharing code with the Finance assistant.

| Phase | Deliverable | Review check |
|---|---|---|
| 1. Local provider setup | Connect the existing Settings field to FastAPI. Test the OpenAI key and save it encrypted in SQLite with the encryption secret in the backend environment. | Reopen Settings and see the key suffix. A failed replacement preserves the working key. Disconnect removes it. |
| 2. Ask Redstein | Answer using the active chat, summarizing older messages when the conversation grows long. | Reopen a chat and ask a follow-up about an early message. Start a new chat and verify it has its own context. |
| 3. Manual Finance workspace | Replicate [Finance workflows](#step-7-milestones) with labeled sample data. | With AI off, select a month and multiple groups. Open a category, reconcile the expenses to its total, then return with the filters intact. Check each group workflow against the sample records. |
| 4. Finance chat panel | Add the lower-right launcher and specialist panel with a temporary display name. | Type a draft, minimize, and reopen. The draft and selected Finance view survive. The main Redstein chat retains its own draft. |
| 5. Local Finance records | Store Finance records in Redstein’s SQLite database. Use Redstein’s FastAPI backend for Overview and expense details. | With RedTally unavailable, restart Redstein and verify that saved test expenses still add up to the Overview total for the selected group and month. Verify an inaccessible group returns no private records. |
| 6. Answers backed by records | Give the Finance assistant and Redstein access to that report. Scope conversation history and memory retrieval to the active context. | Ask both assistants for the total shown on screen and follow each answer to its records. Check an unavailable report separately from an empty period. |
| 7. Saved expense entry | Connect the Step 7.10 entry form to Redstein’s FastAPI validation and SQLite storage. | Reject invalid entries. Restart Redstein and verify a valid expense appears once in the list and updated total. |
| 8. Additional workspaces | Choose Health or Fitness. Define its first manual task, record types, and named assistant before adding the next workspace. | Complete the task by hand, then ask the specialist about the same saved record. |

## Storage decisions

Keep Redstein’s own data in SQLite initially. Add provider credentials when Settings needs persistence. Introduce workspace and assistant identities as specialist conversations come online. Use stable identifiers so renaming an assistant preserves its threads. Preserve existing messages and memories during schema changes.

Keep Finance records in Redstein’s local database, separate from the preview’s sample data. Health and Fitness can define their own records when their first workflows are chosen. A later move of Redstein storage to Supabase can sit behind FastAPI so desktop screens keep the same API.
