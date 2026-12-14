# Desktop and backend architecture review

Originally reviewed on December 10, 2026 at commit `6490b50`. **Steps 1–6, 7.1–7.19 and 7.19.1 are implemented. Step 7.20 is next.** Phase 3 remains open through Step 7.20 following the [parity review](#phase-3-parity-review). The [desktop plan](plan.md#build-order) defines the product phases and review checks. The steps below describe the engineering sequence within that plan.

## Overall assessment

Keep the existing React, Electron, FastAPI and SQLite architecture. The main opportunity for reuse is to separate the chat interface, conversation state and data access before a second assistant needs them. The manual Finance overview can proceed independently of the chat refactoring.

The desktop already has a narrow [Electron bridge](../apps/desktop/preload.cjs), a separate [local API launcher](../apps/desktop/local-api.cjs) and shared [model controls](../apps/desktop/src/components/chat/ModelPicker.tsx). The backend separates [application setup](../services/api/app/main.py), [history compaction](../services/api/app/ai/chat_context.py), [citation handling](../services/api/app/ai/search_citations.py) and [SQLite migrations](../services/api/app/db/session.py). Keep these boundaries and preserve the browser app's Ollama conversations and memories.

At review time, the desktop TypeScript check and all 15 backend tests passed. The desktop had no automated test suite checked into the repository. The review reproduced the delayed-save issue below with an in-memory database.

## Step 1 — Protect conversation history

The findings below describe the original behavior. The desktop now reuses the failed turn when you resend the restored question with the same model before any reply appeared. Editing the question or changing the model starts a separate turn. Interrupted replies keep their visible text. SQLite retains only the deleted chat ID to reject delayed saves. FastAPI checks the requested model against the saved model when present.

### Retrying a failed message can repeat the question

[ChatScreen.tsx](../apps/desktop/src/screens/ChatScreen.tsx) saves the question before requesting a reply. If the request fails before any text arrives, the composer restores the draft. Sending it again creates a new turn ID. The history query in [ask.py](../services/api/app/api/ask.py) includes the earlier unanswered question, so the model can receive the same question twice.

**Review check.** Simulate failure before the first reply, retry and reopen the chat. Verify one logical question in both the transcript and the provider request. Send identical text intentionally in two separate turns and verify both survive. Test interrupted partial replies separately.

### A delayed save can recreate a deleted chat

The desktop blocks deletion during active saves. At the API level, [save_turn](../services/api/app/api/desktop_chats.py) creates a conversation whenever the supplied chat ID is missing. An isolated test counted zero chats after deletion and one after replaying a delayed save.

**Review check.** Delete a chat, then replay its initial save, partial reply, final reply and summary. Confirm the chat stays out of Recents and its messages and summaries stay deleted. A new chat with a fresh ID must still save successfully.

### The recorded model can differ from the requested model

The desktop normally supplies the same model for saving and sending. The backend stores the model on the user message, but [active_history](../services/api/app/api/ask.py) checks only the question against the saved turn. A conflicting request could make a model-change notice inaccurate.

**Review check.** Save a turn with one model and request a reply with another. Reject the mismatch before contacting the provider. Preserve older turns with no recorded model. Repeated saves must preserve the original model and the longest valid reply.

## Proposed work after Step 1

The [desktop regression suite](../apps/desktop/tests/) covers retries, streaming, cancellation, concurrent chats, drafts, reopening, deletion, model selection, intelligence levels and model-change notices. [Run the tests](setup.md#useful-checks) when changing the chat components.

The [shared chat components](../apps/desktop/src/components/chat/) render the composer, transcript, Markdown replies, model controls and model-change notices. Each chat uses its own [useChatSession](../apps/desktop/src/hooks/useChatSession.ts) hook for draft text, sending, streaming, cancellation, retries and partial saves.

Keep the session component keyed by chat ID and mounted while a reply, save or draft is active. This lets a background reply finish when the user switches chats. [ChatScreen](../apps/desktop/src/screens/ChatScreen.tsx) manages navigation, Recents and focus. The shared model picker remembers the last model and intelligence level used for sending.

The [desktop chat routes](../services/api/app/api/desktop_chats.py) and [ask route](../services/api/app/api/ask.py) validate requests and format responses. The [conversation repository](../services/api/app/db/conversation_repository.py) owns desktop SQLite queries and transactions. The [chat service](../services/api/app/services/chat_service.py) prepares the same history and model settings for standard and streamed replies. The [OpenAI client](../services/api/app/ai/openai_client.py) sends requests and reads provider responses.

Run `..\..\.venv\Scripts\python.exe -m unittest discover -s tests` from `services/api` to check the backend with an in-memory database and simulated provider responses.

[Electron startup](../apps/desktop/main.cjs) registers the [chat handlers](../apps/desktop/ipc/chat-handlers.cjs) and [provider settings handlers](../apps/desktop/ipc/provider-handlers.cjs) for the desktop window. Both use the same [local API client](../apps/desktop/ipc/api-client.cjs). The [bridge tests](../apps/desktop/tests/ipc.test.js) exercise the existing preload functions with simulated Electron events and local API responses.

Review each change separately. Steps 2–6 prepare the existing chat for reuse. Steps 7–9 connect that work to the product phases.

| Step | Change | How to verify it |
|---|---|---|
| 2 | Add desktop regression tests using a simulated Electron bridge. | Cover retry, cancellation, background replies, reopening and independent drafts without live provider calls. |
| 3 | Extract the composer, transcript, Markdown reply and model-change notice from `ChatScreen.tsx`. | Render the same components in a full screen and a narrow panel. Check keyboard controls, citations and model notices. |
| 4 | Move sending, streaming, cancellation and partial saves into a chat session hook. Keep model preferences separate from each chat's draft. | Switch chats mid-reply and confirm that text, drafts and cancellation stay with the correct chat. |
| 5 | Move desktop SQL into a conversation repository and coordinate replies in a chat service. Keep FastAPI request validation in the routes and OpenAI communication in the provider client. | Run the existing API tests plus the Step 1 cases. Check streamed and standard replies against the same history. |
| 6 | Group the handlers in [main.cjs](../apps/desktop/main.cjs) by chat and provider settings. | Check sender validation, model caching, provider changes and cancellation through the existing preload bridge. |
| 7 | Replicate the [Phase 3 Finance workflows](plan.md#step-7-milestones) with labeled sample data. | Verify the [Step 7 milestones](#step-7-milestones) with AI off. |
| 8 | Introduce stable workspace and assistant IDs before Phase 4. Assign existing desktop chats to Ask Redstein. | Scope list, open, save, delete and history queries on the server. Test cross-workspace access, legacy data and assistant renaming. |
| 9 | Build the Phase 4 Finance panel with the shared chat components and its own session. | Minimize and reopen the panel. Verify the draft, scroll position and Finance filters survive, and Ask Redstein retains its own thread. |

## Step 7 — Finance implementation reference

Finance is a standalone replica of the current RedTally. Use its repository only to compare layout, navigation, workflows, validation and reporting rules during development. Redstein must build and run without the RedTally repository, services or credentials. It never calls RedTally APIs, shares its database or synchronizes records with it.

The paths below are relative to the RedTally repository.

| RedTally source | What to match in Redstein |
|---|---|
| `app/(dashboard)/_components/DashboardHeader.tsx` and `app/(dashboard)/expense-groups/[id]/[[...tab]]/page.tsx` | Overview and Expense Groups at the top level, with Expenses and other tabs inside a group. |
| `app/(dashboard)/page.tsx` and `app/(dashboard)/_home/dashboard/DashboardFilters.tsx` | Manila month, first group selected initially, multiple group selection and a distinct prompt when no groups are selected. |
| `app/(dashboard)/_home/dashboard/DashboardReport.tsx` and `app/globals.css` | Panel order, typography, color, peso amounts and links from category totals to filtered expenses. |

Keep sample data local to the desktop preview. Test two groups with identically named categories. Selecting a category row must show only that group’s expenses through the report’s cutoff date. Confirm the totals on a wide and a narrow window. Step 7 requires no provider key or live financial account.

### Step 7 milestones

These checks follow the [Phase 3 milestones](plan.md#step-7-milestones). Run them with AI off and local sample data.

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
| 7.15 | Complete | — | **Dashboard calculations and Manila date fixes.** Reconcile all eleven categories in the group dashboard while keeping Overview’s ten-row limit. Cross Manila midnight with Finance open and verify that the report cutoff advances and newly due expenses post exactly once. |
| 7.16 | Complete | — | **Navigation, filters and Overview drill-down parity.** Preserve grouped mode across tabs and carry the Expenses month into Dashboard. Open a recent purchase, a merchant’s exact expenses and a group budget from Overview. Verify filters on return. |
| 7.17 | Complete | — | **Expense group management.** Create, rename, duplicate and delete a sample group. Check that changes to the copy leave the original intact and that the group selector and reports reflect each operation. |
| 7.18 | Complete | — | **Expense import and export.** Import sample CSV, TSV, XLSX and text-based PDF files into one group. Check invalid rows and reconcile filtered CSV, PDF and XLSX exports with the displayed expenses and totals. |
| 7.19 | Complete | — | **Receipt scanning and OCR.** Select or paste a sample receipt image, review and correct locally recognized fields, then save one expense. Verify that canceling leaves totals unchanged. |
| 7.19.1 | Complete | — | **OpenAI receipt scanning.** Choose a compatible receipt model independently of chat. Send the preview only on explicit scan. Keep local OCR available offline. |
| 7.20 | Planned | — | **Final regression and parity verification.** Run the desktop tests and build. Recheck the [review findings](#phase-3-parity-review) and all Finance workflows at wide and narrow widths with AI off and RedTally unavailable. Record any remaining differences before closing Phase 3. |

For Step 7.10, use one set of sample expenses for history and reports. Edit an amount and verify the difference in both views. Cancel deletion first, then confirm it and check that the original totals return. Keep saved SQLite records untouched.

### Phase 3 parity review

On December 14, 2026, we compared Redstein `05fea8f` with the local RedTally source at `203c995`. The desktop build and all 82 tests passed. A separate comparison of 192 SPayLater inputs matched for both due days, all four terms, cutoff dates, centavo rounding and date boundaries. Finance uses local sample data and has no RedTally runtime dependency.

In Electron, Personal and Household totaled ₱4,499.75. Personal Groceries opened two expenses totaling ₱552.25 at desktop width. At 610 pixels, Household Groceries opened one expense for ₱1,599.50. Returning preserved both groups and the report total.

| Priority | Finding and evidence | Check before closing |
|---|---|---|
| High | The group dashboard reuses the Overview limit in `summary.ts`. An isolated run with eleven ₱1 categories produced ₱11 spent but only ten visible categories totaling ₱10. | Keep Overview limited and show all eleven categories on the group dashboard. Reconcile their sum and open the last category. |
| High | Code inspection found that `FinanceScreen.tsx` supplies a render-time date to `sampleSchedules.ts`. A window left open across Manila midnight can miss newly due entries. | Advance the clock past midnight without reopening Finance. Verify the report cutoff and due list refresh, then run twice and check for one posting. |
| Medium | In Electron, Expenses → Grouped by day → Categories → Expenses reset to Table. By inspection, the month filter in `GroupExpenses.tsx` also stays local when switching to Dashboard. | Preserve grouped mode across tabs and carry the selected expense month into Dashboard. Keep Overview independent. |
| Medium | `FinanceSummary.tsx` renders recent expenses, merchants and group budgets as static rows. RedTally’s `DashboardReport.tsx` links them to details. | Open the exact purchase, the exact merchant within its group and period, and the corresponding monthly group dashboard. Check the return path. |

**Step 7.15 verification.** All 86 desktop tests and the production build passed. The Dashboard test reconciled eleven ₱1 categories to ₱11 and opened the last category's expense list. Overview showed ten categories. Simulated Manila midnights advanced the report cutoff and moved an overdue schedule to Needs attention. Running due expenses twice posted one newly due entry.

**Step 7.16 verification.** All 90 desktop tests passed with four workers, and the production build passed. Group tabs retain the applied filters and grouped view. Dashboard follows the selected Expenses month and keeps the last valid month when All months is selected. Overview links open one purchase by ID, exact merchant matches within the group and period, or the group’s monthly Dashboard. Returning restores focus and preserves the Overview month and groups.

**Step 7.17 verification.** All 96 desktop tests passed with four workers, and the production build passed. Create a group from Expense Groups. Open Settings on a group card or inside a group to rename, duplicate or delete it. A copy includes categories, purchases, monthly budgets, payment providers and bill payment status. Recurring schedules stay in the original group. Remove categories and budgets before deleting a group. Tests covered independent edits, Overview totals, reopening Finance and recovery from a failed copy.

**Step 7.18 verification.** The desktop build and all 114 tests passed. In an isolated Electron window, CSV, TSV, XLSX and a selectable-text PDF statement imported into Personal. A filtered export of 500 purchases at ₱1.25 each produced 500 rows totaling ₱625.00 in both CSV and XLSX. The PDF report contained all 500 purchases and the same total.

In a group’s **Expenses** tab, choose **Import Expenses**. Use sample files up to 5 MB with at most 500 expense rows per selected sheet. Map date, description, amount in PHP and optional merchant. Choose a date order for ambiguous dates. Statement PDFs support up to 30 pages with selectable text and separate debit, withdrawal or purchase columns. Scanned images require OCR. Review the selected rows and total, then choose one category. Invalid rows are disabled. Existing matches and repeated occurrences start unchecked. Imported expenses stay in the window session.

**Export Expenses** includes every page matching the applied filters. Use CSV or XLSX for tabular data. The PDF is a printable report with a total, separate from the statement layout used for imports. All file processing runs locally.

**Step 7.19 verification.** The production build and all 128 desktop tests passed. An isolated Electron test with external network access blocked exercised file selection and paste using a synthetic receipt. Both scans recognized ₱224.00 with zero external requests. Canceling left ₱737.25 unchanged. Correcting the amount to ₱225.25 and saving once brought the total to ₱962.50.

In **New Expense**, choose or paste a PNG, JPEG or WebP receipt up to 8 MB and 16 megapixels. Tesseract uses bundled English data on the device. Review the image and choose **Use** for each suggestion you want to apply. Check the category and correct any recognition errors before saving. The sample expense stores the reviewed fields only. Removing the image stops the scan and keeps the fields already applied.

**Step 7.19.1 verification.** The desktop build, 141 desktop tests and 27 backend tests passed. A network-blocked Electron check simulated a connected provider, selected GPT-6.3 Astra, reopened the editor and switched to Tesseract and back. The model list loaded once, and the selection stayed available. Tesseract ran real offline OCR. OpenAI responses were simulated. Live recognition quality and account access remain unverified.

In **New Expense → Receipt image**, **OpenAI Vision** is the default when a key is connected in **Settings → AI providers**. The app remembers an explicit choice of **Local OCR (Tesseract)**. The receipt picker lists GPT-6 and newer models from the saved key using the chat model names. It initially prefers GPT-6 Luna when available. Switching methods or reopening the dialog reuses the model list. Choose **Refresh models** to check again. Changing or disconnecting the key clears the cache. A successful scan remembers its model separately from chat. If that model disappears, select another or switch to local OCR.

Selecting or pasting an image previews it locally. **Scan with OpenAI** sends a JPEG copy through FastAPI using the encrypted key from Settings. API charges may apply. The request excludes chat history and other Finance records and sets `store` to false. Canceling stops the app from applying a late response. A request already sent may still be processed. Tesseract reads the image automatically on the device. Both methods let you review and correct fields before saving.

**Planned scope.** Step 7.20 verifies the full Phase 3 workflow before moving to workspace and assistant identities.

**Preview differences.** Group changes, expenses and budgets for new or duplicated groups use session storage. Budget overrides for the three original groups still use local storage. Manual recurring runs stop after 500 postings, so a large backlog can delay another schedule until the next run. Check these behaviors separately from the later SQLite work. The review compared source and exercised Redstein with samples. It did not run a live RedTally instance.

## Reuse across workspaces

For each new assistant, supply its identity, instructions, permitted tools and workspace context. Reuse the same chat controls, streaming logic and history storage. Keep workspace access checks in FastAPI.

## Finance records and reporting

In Phase 5, store expense groups, expenses and budgets in Redstein’s local SQLite database. Implement the reporting calculations in Redstein’s FastAPI backend. Keep the preview’s sample records separate from saved records.

In Phase 6, have Ask Redstein and the Finance assistant use the same reporting function as the Finance screen. Check group access before returning totals or expense details. In Phase 7, validate expense entries in Redstein and save them to the same local database.

Verify the workflow with RedTally unavailable. Use known local expenses to check that the screen and both assistants agree on the group, period, currency, total and underlying transactions. Test zero spending, unavailable reports and denied access separately.
