# Redstein desktop architecture

Follow a desktop message from React through Electron to FastAPI, or jump to [projects, Canvas and downloads](#projects-canvas-and-downloads). The [backend guide](backend.md) covers the API and SQLite. The [desktop plan](../plan.md#build-order) tracks milestones and review checks.

## Runtime boundaries

```mermaid
flowchart LR
    UI[Desktop React] -->|Preload bridge| Main[Electron main]
    Main -->|ChatGPT sign-in| Auth[OpenAI authorization]
    Main -->|Encrypted session| Profile[Redstein profile]
    Main -->|Local HTTP| API[FastAPI]
    Web[Browser app] -->|Local HTTP| API
    API --> DB[(SQLite)]
    API -->|Desktop AI requests| OpenAI
    API -->|Browser chat| Ollama
    UI -->|Local export| Files[Word, PDF, Markdown]
```

| Layer | Responsibility |
|---|---|
| React renderer | [App](../../apps/desktop/src/App.tsx) keeps [ChatScreen](../../apps/desktop/src/screens/ChatScreen.tsx) mounted while the user visits Finance or Settings. Each chat has an independent [session](../../apps/desktop/src/hooks/useChatSession.ts) for draft text, streaming, retries, cancellation and partial saves. |
| Electron | The [preload bridge](../../apps/desktop/preload.cjs) exposes specific operations to React. [Main](../../apps/desktop/main.cjs) registers [chat and project handlers](../../apps/desktop/ipc/chat-handlers.cjs) and [provider handlers](../../apps/desktop/ipc/provider-handlers.cjs). Handlers check the calling frame. FastAPI requests use a shared [API client](../../apps/desktop/ipc/api-client.cjs). The [local launcher](../../apps/desktop/local-api.cjs) manages FastAPI startup and shutdown. |
| FastAPI and SQLite | [Routes](backend.md#request-boundaries) validate requests. The conversation and project repositories manage [local storage](backend.md#sqlite-ownership-and-migrations). |
| AI providers | Desktop chat still requires an OpenAI API key. FastAPI stores the encrypted key in SQLite and uses the [OpenAI client](../../services/api/app/ai/openai_client.py) for replies. [Browser chat](../guides/web.md) uses Ollama and has its own history and memory behavior. Manual Finance uses sample data and works without a provider key. |

## ChatGPT sign-in and storage

[Settings](../../apps/desktop/src/screens/ProviderSettings.tsx) uses `window.chatGPTSignIn` to start or cancel sign-in and read the saved account. Electron accepts these calls only from the main frame. React receives status, name, email and a plan permission flag. Tokens stay in Electron’s main process and encrypted local storage.

1. The [sign-in handler](../../apps/desktop/chatgpt-sign-in.cjs) checks that protected storage is available, starts a callback listener on `127.0.0.1` and opens the system browser. Each attempt uses fresh OAuth state, a nonce and a PKCE verifier. Electron checks the returned state before exchanging the code.
2. The [identity verifier](../../apps/desktop/chatgpt-identity.cjs) checks the ID token’s signature, issuer, audience, expiry and nonce. Settings shows **Granted** only when the [token response](https://developers.openai.com/siwc/token-sharing-open-source/sign-in) includes the exact scope `chatgpt.tokens.use.direct`. Without it, a verified account remains signed in with **Not granted**.
3. The [storage module](../../apps/desktop/chatgpt-storage.cjs) encrypts the verified identity, client ID, tokens, scopes and expiry before atomically replacing `chatgpt-session.enc`. On startup, Electron checks the decrypted record against the installation ID in `chatgpt-host-id`. Expired or unreadable sessions prompt for sign-in.

The [product name](../../apps/desktop/package.json) sets the Windows profile to `%APPDATA%\Redstein`. The rename from `redstein-desk` was a one-time local migration. Keep the whole profile together, including Electron’s `Local State`. On Windows, [Electron safeStorage](https://www.electronjs.org/docs/latest/api/safe-storage) uses DPAPI. Other apps running under the same Windows account may be able to decrypt the file.

P1.1–P1.6 cover the connection through protected storage. The [desktop plan](../plan.md#build-order) schedules automatic refresh for P1.7, local disconnect for P1.8 and plan-powered conversations for P2.

## How a message travels

1. The [composer](../../apps/desktop/src/components/chat/ChatComposer.tsx) holds a draft with selected files. Previewing an attachment stays local. Choosing project context copies the selected text or files into the draft for review.
2. On send, the desktop saves the question, model and attachments locally. Electron passes the chat and turn IDs to [FastAPI](backend.md#what-happens-when-you-send-a-desktop-message) to request a reply.
3. Sending, retrying or regenerating can share that turn’s text and attachments with OpenAI. Web search remains available. The provider instructions ask for public search terms and omission of sensitive details.
4. Electron forwards streamed updates to the matching request. React displays progress and saves visible text at intervals and on completion. Sessions with active work stay mounted and keyed by chat ID so background replies and drafts stay with their chat.

## Projects, Canvas and downloads

**Projects** group chats, reusable instructions, files and documents. The selector can reassign a chat. Project membership alone grants no access to Finance records. See [project storage](backend.md#projects-and-canvas) for deletion and version checks.

**Canvas** uses [one panel per opened project](../../apps/desktop/src/screens/useProjectCanvas.ts). The [editor](../../apps/desktop/src/screens/CanvasPanel.tsx) opens saved Markdown or copies a reply into a draft. Hiding the panel keeps changes in memory. Explicit saves persist the title and body in SQLite. Inserting content copies text into the composer for review. Opening and saving a document never sends its contents to a model.

**Chat exports** run in the renderer. [Export chat](../../apps/desktop/src/components/chat/exportChat.ts) reads the saved conversation through the bridge and includes attachment names only. Export reply uses just the selected reply. Both create a local download without calling a provider or including Canvas edits.

The [Markdown exporter](../../apps/desktop/src/components/chat/exportMarkdown.ts) preserves the source of individual replies. For whole chats it checks for link, image and footnote labels shared across messages. It parses each affected message separately and edits only conflicting labels in the download. [Regression tests](../../apps/desktop/tests/export-markdown.test.tsx) render the exported Markdown and check where the references lead.

The [Word writer](../../apps/desktop/src/components/chat/exportWord.ts) and [PDF writer](../../apps/desktop/src/components/chat/exportPdf.ts) load on demand. Both consume the same [document blocks](../../apps/desktop/src/components/chat/exportTypes.ts). The parser marks struck text within a line or table cell and collects numbered footnotes under **Notes** for each reply.

## Step 1 — Protect conversation history

These regression checks cover three issues fixed in the desktop chat flow.

### Retrying a failed message can repeat the question

Fail a text-only request before any reply appears. Resend the restored question with the same model and verify that the transcript and provider request contain it once. Editing the question or changing the model starts a new turn. Two intentional sends of identical text should remain distinct. Interrupt a reply after some text appears and verify the visible portion survives reopening.

### A delayed save can recreate a deleted chat

Delete a chat, then replay its initial save, partial reply, final reply and summary. Confirm the chat stays out of Recents and its messages and summaries stay deleted. A new chat with a fresh ID must still save successfully.

### The recorded model can differ from the requested model

Save a turn with one model and request a reply with another. Verify that FastAPI rejects the mismatch before contacting the provider. Older turns with no recorded model should still work. Repeated saves must preserve the original model and the longest valid reply.

## Engineering sequence

Steps 1–7 are complete. Use the table to find the relevant regression checks and [run the desktop and backend suites](../setup.md#useful-checks). The [build order](../plan.md#build-order) tracks upcoming work.

| Step | Change | How to verify it |
|---|---|---|
| 2 | Add desktop regression tests using a simulated Electron bridge. | Cover retry, cancellation, background replies, reopening and independent drafts without live provider calls. |
| 3 | Extract the composer, transcript, Markdown reply and model-change notice from `ChatScreen.tsx`. | Render the same components in a full screen and a narrow panel. Check keyboard controls, citations and model notices. |
| 4 | Move sending, streaming, cancellation and partial saves into a chat session hook. Keep model preferences separate from each chat's draft. | Switch chats mid-reply and confirm that text, drafts and cancellation stay with the correct chat. |
| 5 | Move desktop SQL into a conversation repository and coordinate replies in a chat service. Keep FastAPI request validation in the routes and OpenAI communication in the provider client. | Run the existing API tests plus the Step 1 cases. Check streamed and standard replies against the same history. |
| 6 | Group the handlers in [main.cjs](../../apps/desktop/main.cjs) by chat and provider settings. | Check sender validation, model caching, provider changes and cancellation through the existing preload bridge. |
| 7 | Replicate the [Phase 3 Finance workflows](../guides/finance.md) with labeled sample data. | Verify the [Step 7 milestones](finance-review.md#step-7-milestones) with AI off. |
| 8.1 | Expand [Ask Redstein](../design/ask-redstein.md) with attachments, projects, Canvas and chat exports. | Verify [bridge calls](../../apps/desktop/tests/ipc.test.js), [project document isolation](../../apps/desktop/tests/canvas.test.tsx), [export scope](../../apps/desktop/tests/export-chat.test.ts) and generated [Word](../../apps/desktop/tests/export-word.test.ts) and [PDF](../../apps/desktop/tests/export-pdf.test.ts) files. |

## Reuse across workspaces

Before adding the Finance panel, assign existing desktop chats to Ask Redstein. Use stable workspace and assistant IDs so renaming an assistant preserves its history. Enforce access in FastAPI for every operation, including history retrieval and export.

Reuse chat controls, streaming logic and history storage. Give each assistant its own session, instructions, permitted tools and workspace context.

## Finance records and reporting

The [planned Finance phases](../plan.md#product-phases) keep sample records separate from saved SQLite records. The Finance screen and both assistants should use one FastAPI reporting function that checks group access before returning totals or expense details.

Verify the workflow with RedTally unavailable. Use known local expenses to check that the screen and both assistants agree on the group, period, currency, total and underlying transactions. Test zero spending, unavailable reports and denied access separately.
