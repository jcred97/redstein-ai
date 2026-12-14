# Desktop and backend architecture review

Originally reviewed on December 10, 2026 at commit `6490b50`. **Steps 1–6 and 7.1–7.13 are complete. Step 7.14 is in review.** The [desktop plan](plan.md#build-order) defines the product phases and review checks. The steps below describe the engineering sequence within that plan.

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
| 7.14 | In review | — | **Billing.** The expense preview and Billing share one SPayLater calculator. Group installments by expense group and due date, excluding interest and fees. Check that each installment opens its purchase and that marking a bill paid or unpaid updates Incoming bills without changing spending. The window session retains paid status until the last installment for that bill is removed. |

For Step 7.10, use one set of sample expenses for history and reports. Edit an amount and verify the difference in both views. Cancel deletion first, then confirm it and check that the original totals return. Keep saved SQLite records untouched.

## Reuse across workspaces

For each new assistant, supply its identity, instructions, permitted tools and workspace context. Reuse the same chat controls, streaming logic and history storage. Keep workspace access checks in FastAPI.

## Finance records and reporting

In Phase 5, store expense groups, expenses and budgets in Redstein’s local SQLite database. Implement the reporting calculations in Redstein’s FastAPI backend. Keep the preview’s sample records separate from saved records.

In Phase 6, have Ask Redstein and the Finance assistant use the same reporting function as the Finance screen. Check group access before returning totals or expense details. In Phase 7, validate expense entries in Redstein and save them to the same local database.

Verify the workflow with RedTally unavailable. Use known local expenses to check that the screen and both assistants agree on the group, period, currency, total and underlying transactions. Test zero spending, unavailable reports and denied access separately.
