# Desktop and backend architecture review

Originally reviewed on December 10, 2026 at commit `6490b50`. **Engineering Steps 1–7 are complete. Step 8 is next.** The [final Finance verification](finance-review.md#step-720-verification) closed Phase 3 on December 15. The [desktop plan](../plan.md#build-order) defines the product phases and review checks. The steps below describe the engineering sequence within that plan.

## Overall assessment

React components, chat sessions and SQLite access now have separate responsibilities. The desktop Finance workspace runs on sample data with AI turned off. Step 8 will scope desktop chats to a workspace and assistant before Step 9 adds the Finance chat panel.

The desktop already has a narrow [Electron bridge](../../apps/desktop/preload.cjs), a separate [local API launcher](../../apps/desktop/local-api.cjs) and shared [model controls](../../apps/desktop/src/components/chat/ModelPicker.tsx). The backend separates [application setup](../../services/api/app/main.py), [history compaction](../../services/api/app/ai/chat_context.py), [citation handling](../../services/api/app/ai/search_citations.py) and [SQLite migrations](../../services/api/app/db/session.py). Keep these boundaries and preserve the browser app's Ollama conversations and memories.

**December 10 baseline.** The desktop TypeScript check and all 15 backend tests passed. The first review reproduced the delayed-save issue below with an in-memory database. Step 2 added the desktop regression suite. See [Step 7.20](finance-review.md#step-720-verification) for the latest test counts.

## Step 1 — Protect conversation history

The findings below describe the original behavior. The desktop now reuses the failed turn when you resend the restored question with the same model before any reply appeared. Editing the question or changing the model starts a separate turn. Interrupted replies keep their visible text. SQLite retains only the deleted chat ID to reject delayed saves. FastAPI checks the requested model against the saved model when present.

### Retrying a failed message can repeat the question

Originally, the desktop saved the question before requesting a reply. If the request failed before any text arrived, resending the restored draft created a new turn ID. History included the earlier unanswered question, so the model could receive the same question twice.

**Review check.** Simulate failure before the first reply, retry and reopen the chat. Verify one logical question in both the transcript and the provider request. Send identical text intentionally in two separate turns and verify both survive. Test interrupted partial replies separately.

### A delayed save can recreate a deleted chat

The desktop blocked deletion during active saves, but the original API created a conversation whenever the supplied chat ID was missing. An isolated test counted zero chats after deletion and one after replaying a delayed save.

**Review check.** Delete a chat, then replay its initial save, partial reply, final reply and summary. Confirm the chat stays out of Recents and its messages and summaries stay deleted. A new chat with a fresh ID must still save successfully.

### The recorded model can differ from the requested model

The original backend stored the model on the user message but checked only the question against the saved turn. A conflicting request could make a model-change notice inaccurate.

**Review check.** Save a turn with one model and request a reply with another. Reject the mismatch before contacting the provider. Preserve older turns with no recorded model. Repeated saves must preserve the original model and the longest valid reply.

## Engineering sequence

The [desktop regression suite](../../apps/desktop/tests/) covers retries, streaming, cancellation, concurrent chats, drafts, reopening, deletion, model selection, intelligence levels and model-change notices. [Run the tests](../setup.md#useful-checks) when changing the chat components.

The [shared chat components](../../apps/desktop/src/components/chat/) render the composer, transcript, Markdown replies, model controls and model-change notices. Each chat uses its own [useChatSession](../../apps/desktop/src/hooks/useChatSession.ts) hook for draft text, sending, streaming, cancellation, retries and partial saves.

Keep the session component keyed by chat ID and mounted while a reply, save or draft is active. This lets a background reply finish when the user switches chats. [ChatScreen](../../apps/desktop/src/screens/ChatScreen.tsx) manages navigation, Recents and focus. The shared model picker remembers the last model and intelligence level used for sending.

The [desktop chat routes](../../services/api/app/api/desktop_chats.py) and [ask route](../../services/api/app/api/ask.py) validate requests and format responses. The [conversation repository](../../services/api/app/db/conversation_repository.py) owns desktop SQLite queries and transactions. The [chat service](../../services/api/app/services/chat_service.py) prepares the same history and model settings for standard and streamed replies. The [OpenAI client](../../services/api/app/ai/openai_client.py) sends requests and reads provider responses.

Run `..\..\.venv\Scripts\python.exe -m unittest discover -s tests` from `services/api` to check the backend with an in-memory database and simulated provider responses.

[Electron startup](../../apps/desktop/main.cjs) registers the [chat handlers](../../apps/desktop/ipc/chat-handlers.cjs) and [provider settings handlers](../../apps/desktop/ipc/provider-handlers.cjs) for the desktop window. Both use the same [local API client](../../apps/desktop/ipc/api-client.cjs). The [bridge tests](../../apps/desktop/tests/ipc.test.js) exercise the existing preload functions with simulated Electron events and local API responses.

Steps 2–6 prepared chat for reuse. Step 7 completed manual Finance. Steps 8 and 9 remain planned.

| Step | Change | How to verify it |
|---|---|---|
| 2 | Add desktop regression tests using a simulated Electron bridge. | Cover retry, cancellation, background replies, reopening and independent drafts without live provider calls. |
| 3 | Extract the composer, transcript, Markdown reply and model-change notice from `ChatScreen.tsx`. | Render the same components in a full screen and a narrow panel. Check keyboard controls, citations and model notices. |
| 4 | Move sending, streaming, cancellation and partial saves into a chat session hook. Keep model preferences separate from each chat's draft. | Switch chats mid-reply and confirm that text, drafts and cancellation stay with the correct chat. |
| 5 | Move desktop SQL into a conversation repository and coordinate replies in a chat service. Keep FastAPI request validation in the routes and OpenAI communication in the provider client. | Run the existing API tests plus the Step 1 cases. Check streamed and standard replies against the same history. |
| 6 | Group the handlers in [main.cjs](../../apps/desktop/main.cjs) by chat and provider settings. | Check sender validation, model caching, provider changes and cancellation through the existing preload bridge. |
| 7 | Replicate the [Phase 3 Finance workflows](../guides/finance.md) with labeled sample data. | Verify the [Step 7 milestones](finance-review.md#step-7-milestones) with AI off. |
| 8 | Introduce stable workspace and assistant IDs before Phase 4. Assign existing desktop chats to Ask Redstein. | Scope list, open, save, delete and history queries on the server. Test cross-workspace access, legacy data and assistant renaming. |
| 9 | Build the Phase 4 Finance panel with the shared chat components and its own session. | Minimize and reopen the panel. Verify the draft, scroll position and Finance filters survive, and Ask Redstein retains its own thread. |

## Reuse across workspaces

For each new assistant, supply its identity, instructions, permitted tools and workspace context. Reuse the same chat controls, streaming logic and history storage. Keep workspace access checks in FastAPI.

## Finance records and reporting

In Phase 5, store expense groups, expenses and budgets in Redstein’s local SQLite database. Implement the reporting calculations in Redstein’s FastAPI backend. Keep the preview’s sample records separate from saved records.

In Phase 6, have Ask Redstein and the Finance assistant use the same reporting function as the Finance screen. Check group access before returning totals or expense details. In Phase 7, validate expense entries in Redstein and save them to the same local database.

Verify the workflow with RedTally unavailable. Use known local expenses to check that the screen and both assistants agree on the group, period, currency, total and underlying transactions. Test zero spending, unavailable reports and denied access separately.
