# Redstein desktop architecture

Use [feature ownership](#feature-ownership) to decide where code belongs and the [architecture cleanup](#architecture-cleanup) to find regression checks for future moves. The [desktop plan](../plan.md#build-order) tracks product milestones. The [backend guide](backend.md) covers FastAPI and SQLite.

## Redstein agent harness

Redstein is a local-first personal AI platform. Its agent harness coordinates a task from the user’s request through tool use, progress, cancellation and delivery of the result. [Coding is the first workspace](../plan.md#p4--local-repositories-and-coding-agents) to implement this design.

**Current state.** Electron coordinates turns and enforces project permissions. FastAPI owns the API key and SQLite persistence. In Coding, the [Codex adapter](../../apps/desktop/electron/agents/codex-agent.cjs) enables repository tools only for ChatGPT-plan turns with an approved grant and cloud consent. Reviewed sends and manual attachments stay tool-free. Other connections can use **Review files**. A failed plan turn never switches to an API key.

**Verification paused.** The [first live check](../verification/coding.md#p442362-live-codex-exploration) produced two file previews but failed the combined check for import order and the exact answer. The revised diagnostics have passed simulated tests only.

**Approved design.** Each agent turn has exactly one owner of the loop that requests model output, handles tool calls and feeds results back until the task ends.

| Coding connection | Loop owner | Redstein’s role |
|---|---|---|
| Codex via ChatGPT plan | Bundled Codex App Server | Host the native loop and handle approved tool requests over stdio. |
| Codex via OpenAI API | Same Codex App Server | Use the same adapter once FastAPI supports bounded continuations. Keep the API key in FastAPI. |
| Local and Uncensored | Redstein in Electron | Send tool schemas to a compatible llama.cpp model, execute authorized calls and return results through the temporary local conversation. |

For example, if a model reads an entry point and follows an import, Codex or Electron requests the next model response according to the table. In both cases Electron checks each read and its destination before releasing the result. Hosting Codex’s loop does not enable its native filesystem, shell, skills or MCP integrations. See the [capability investigation](../plan.md#p44231--codex-capability-comparison).

### Turn lifecycle and ownership

1. **Prepare.** Bind the request to the verified workspace, project, chat, connection and account. Assemble verified history and only the [skills and tools](#skills-and-tools) authorized for this turn. Reviewed sends, manual attachments and Ask Redstein stay tool-free.
2. **Run.** Route the turn to one adapter. Apply the [repository limits and permission checks](#hybrid-repository-exploration) in Electron, including separate consent for cloud sharing. Translate provider events into request-scoped progress for React. Keep raw tool data out of activity logs.
3. **Finish.** Reconcile the final answer once and save the completed exchange through FastAPI. On Stop, keep visible partial text or restore the draft if no text appeared. On disconnect or unexpected exit, discard incomplete output and restore the draft. Never resend automatically. Discard tool context and wait for cleanup before another send in that chat.

The [harness foundation](../plan.md#p442361--redstein-agent-harness-foundation) separates shared turn state from provider behavior.

| Electron module | Responsibility |
|---|---|
| [Turn coordinator](../../apps/desktop/electron/agent-harness/turn-coordinator.cjs) | Track requests per window, allow one reply per chat and deliver recognized statuses or text deltas for the current request. Stop aborts the request and waits for tracked Codex cleanup. |
| [Repository turns](../../apps/desktop/electron/agent-harness/repository-turns.cjs) | Issue, claim and invalidate one-use grants. Recheck the project, source positions and destination before releasing results. |
| [Repository limits](../../apps/desktop/electron/agent-harness/repository-limits.cjs) | Define the call, time and serialized output limits shared by the executor and Codex transport. |
| [Codex adapter](../../apps/desktop/electron/agents/codex-agent.cjs) | Combine turn and connection cancellation, translate verified inputs into a Codex request and report progress and text. The [Codex engine](#codex-engine) owns the protocol and the App Server drives the loop. |

IPC validates the caller, supplies guarded filesystem operations and verifies completed exchanges before saving. The harness receives project lookup, tool creation and update delivery as callbacks.

## Runtime boundaries

```mermaid
flowchart LR
    UI[Desktop React] -->|Preload bridge| Main[Electron main]
    Main -->|ChatGPT sign-in| Auth[OpenAI authorization]
    Main -->|Encrypted session| Profile[Redstein profile]
    Main -->|Local HTTP| API[FastAPI]
    API --> DB[(SQLite)]
    API -->|API key requests| OpenAI
    Main -->|ChatGPT plan requests| OpenAI
    Main -->|Desktop local chat| DesktopEngine[Private llama.cpp server]
    Main -->|Optional Ask image request| ComfyUI[Local ComfyUI]
    UI -->|Local export| Files[Word, PDF, Markdown]
```

| Layer | Responsibility |
|---|---|
| React renderer | [App](../../apps/desktop/src/app/App.tsx) keeps [ChatScreen](../../apps/desktop/src/screens/ChatScreen.tsx) mounted while the user visits Finance or Settings. Finance and Settings mount only while selected. This lets [chat sessions](#how-a-message-travels) continue working in the background. |
| Electron | The [preload bridge](../../apps/desktop/electron/preload.cjs) exposes specific operations to React. [Main](../../apps/desktop/electron/main.cjs) registers [chat and project handlers](../../apps/desktop/electron/ipc/chat-handlers.cjs) and [provider handlers](../../apps/desktop/electron/ipc/provider-handlers.cjs). Handlers check the calling frame. FastAPI requests use a shared [API client](../../apps/desktop/electron/ipc/api-client.cjs). The [local launcher](../../apps/desktop/electron/local-api.cjs) manages FastAPI startup and shutdown. |
| FastAPI and SQLite | [Routes](backend.md#request-boundaries) validate requests. The conversation, project and Canvas repositories manage [local storage](backend.md#sqlite-ownership-and-migrations). |
| AI connections | Electron streams ChatGPT replies using plan access. FastAPI saves completed ChatGPT turns alongside OpenAI API chats. FastAPI stores the encrypted key in SQLite and uses the [OpenAI client](../../services/api/app/ai/openai_client.py) for replies. Manual Finance uses sample data and works without a provider key. |
| Local inference | The [desktop runtime](../../apps/desktop/electron/local-models/runtime.cjs) runs llama.cpp on an authenticated loopback connection for Local and Uncensored chat. |

### Local chat models

The [catalog](../../apps/desktop/electron/local-models/chat-catalog.cjs) describes downloadable models. The [library](local-inference.md#l251-local-model-library) records files registered on this PC, including manually added GGUF files. Three values serve different purposes.

| Value | Where Redstein uses it |
|---|---|
| Catalog ID | Settings sends the selected IDs through [the bridge](../../apps/desktop/src/bridge/localModels.ts). [Electron](../../apps/desktop/electron/ipc/local-model-handlers.cjs) validates the caller and selections. The [installer](../../apps/desktop/electron/local-models/chat-manager.cjs) resolves pinned files and verifies them locally. The legacy `all` selection means the defaults only. |
| Category | `standard` places a model under **Local** and `uncensored` under **Uncensored**. Each category has one first-launch default and can contain several models. |
| Library UUID | Saved turns refer to this registration. Repairing a missing catalog file keeps its UUID. Removing the registration and adding the file again creates a new one. Editing a category leaves existing chat bindings and local-only restrictions intact. |

The [library](../../apps/desktop/electron/local-models/library.cjs) checks file availability and returns the filename and display metadata through `window.localModelLibrary`. The original category, GGUF extension, byte count and SHA-256 identify a matching catalog registration. Settings offers **Load with vision** for matching registrations with a listed projector, including models other than the defaults. Electron [verifies the projector](../../apps/desktop/electron/local-models/projector-files.cjs) before loading it. Browsing starts no inference. Users can load manually or press **Send** to load on demand.

See [how to add a model](local-chat-rollout.md#add-a-local-chat-model) and the [offline verification](local-chat-rollout.md#catalog-verification).

### Local image requests

[Settings](../../apps/desktop/src/settings/providers/LocalImagesCard.tsx) remembers a selected checkpoint locally. The user initiates discovery with **Check connection**. [Ask Redstein](../../apps/desktop/src/chat/session/imageIntent.ts) recognizes explicit `/image` requests and common creation phrases. Ordinary messages stay on the selected text model.

[Electron](../../apps/desktop/electron/ipc/chat-handlers.cjs) checks the sender, chat, connection and local-only lock. Only Local and Uncensored in Ask can submit an image request. The [ComfyUI client](../../apps/desktop/electron/local-models/image-generation.cjs) rechecks the checkpoint, sends a fixed workflow to `127.0.0.1:8188` and polls its own job for up to ten minutes. It accepts one matching output, validates the PNG and removes ancillary metadata before the [turn save](backend.md#generated-image-replies). Stop cancels the wait without interrupting other jobs on the server.

[Image Canvas](../../apps/desktop/src/canvas/ImageCanvas.tsx) loads the saved image by chat and turn ID or renders [square emoji art](../../apps/desktop/src/shared/pixelArt.ts) directly from reply text. Edits and PNG export stay in the renderer.

### Bundled Python

[Electron main](../../apps/desktop/electron/main.cjs) supplies the packaged flag and resources directory. The [runtime selector](../../apps/desktop/electron/python-runtime.cjs) resolves the development interpreter in `.venv` or the executable for a supported package target. An unknown target or missing packaged interpreter stops startup. The launcher never searches the user's `PATH` for Python.

The [Windows recipe](../../apps/desktop/scripts/python-release.mjs) owns the archive, checksums and `python314._pth` paths for the runtime, dependencies and API. The [shared build step](../../apps/desktop/scripts/bundle-python.mjs) installs pinned binary wheels into a staging folder and verifies it before replacing the previous bundle. Adding another operating system requires a target, a matching native runtime recipe, wheel hashes and platform tests. The FastAPI routes stay shared.

The [launcher](../../apps/desktop/electron/local-api.cjs) runs both `app.desktop_server` and `app.desktop_api_watch` with the same interpreter. Packaged launches use `-B` to skip bytecode writes. The [watcher](../../services/api/app/desktop_api_watch.py) recognizes that flag and still verifies the process owner, command and project directory. See [Windows verification](../setup.md#windows-python-bundle).

## ChatGPT sign-in and storage

[SettingsScreen](../../apps/desktop/src/screens/SettingsScreen.tsx) manages section navigation and heading focus. It mounts only the selected section. Leaving the OpenAI tab in **AI connections** cancels a pending browser sign-in and clears unsaved key input. The [API key row](../../apps/desktop/src/settings/providers/OpenAIAPICard.tsx) manages key changes independently of ChatGPT sign-in.

[AI connections](../../apps/desktop/src/settings/providers/AIConnections.tsx) and the chat model picker share the animated [provider tabs](../../apps/desktop/src/shared/ui/ProviderStrip.tsx). Each keeps its own selection. Browsing providers in Settings leaves the active chat unchanged.

The [ChatGPT row](../../apps/desktop/src/settings/providers/ChatGPTConnectionCard.tsx) uses [`window.chatGPTSignIn`](../../apps/desktop/src/bridge/providers.ts) to start or cancel sign-in, read the saved account and disconnect locally. Electron accepts these calls only from the main frame. React receives status, name, email and a plan permission flag. Tokens stay in Electron’s main process and encrypted local storage.

1. The [sign-in handler](../../apps/desktop/electron/auth/chatgpt-sign-in.cjs) checks that protected storage is available, starts a [callback listener](../../apps/desktop/electron/auth/chatgpt-callback.cjs) on `127.0.0.1` and opens the system browser. Each attempt uses fresh OAuth state, a nonce and a PKCE verifier. Electron checks the returned state before exchanging the code.
2. The [identity verifier](../../apps/desktop/electron/auth/chatgpt-identity.cjs) checks the ID token’s signature, issuer, audience, expiry and nonce. Settings shows **Granted** only when the [token response](https://developers.openai.com/siwc/token-sharing-open-source/sign-in) includes the exact scope `chatgpt.tokens.use.direct`. Without it, a verified account remains signed in with **Not granted**.
3. The [storage module](../../apps/desktop/electron/auth/chatgpt-storage.cjs) encrypts the verified identity, client ID, tokens, scopes and expiry before atomically replacing `chatgpt-session.enc`. On startup, Electron checks the decrypted record against the installation ID in `chatgpt-host-id`.
4. The ChatGPT row checks the account when it opens. While signed in, it repeats the check every minute and on window focus. If the session has expired, Electron shares one refresh request across concurrent checks and saves the replacement credentials before reporting success. A failed refresh or unreadable session prompts for sign-in. After a temporary network failure, reopening **AI connections** retries the check.
5. **Disconnect ChatGPT** cancels a pending browser sign-in and waits for any refresh to finish before removing `chatgpt-session.enc`. Electron blocks new sign-ins during removal and clears the in-memory session on success. If removal fails, it reports a storage error and allows a retry. Disconnect makes no remote revocation request and leaves FastAPI storage untouched.
6. Electron saves only the installation ID and issued client ID in `chatgpt-registration.enc` before exchanging the first authorization code. A later sign-in reuses that client ID when the installation ID matches. For older profiles, Electron copies the registration from the verified session on disconnect. If that copy fails, token removal still proceeds.

The [product name](../../apps/desktop/package.json) sets the Windows profile to `%APPDATA%\Redstein`. The rename from `redstein-desk` was a one-time local migration. Keep the whole profile together, including Electron’s `Local State`. On Windows, [Electron safeStorage](https://www.electronjs.org/docs/latest/api/safe-storage) uses DPAPI. Other apps running under the same Windows account may be able to decrypt the file.

### ChatGPT model discovery

The [Settings count](../../apps/desktop/src/settings/providers/ChatGPTModelCount.tsx) calls `window.listChatGPTModels()` when the account has plan access. The [main-frame handler](../../apps/desktop/electron/ipc/provider-handlers.cjs) uses the sign-in session and its existing refresh logic. The [catalog request](../../apps/desktop/electron/auth/chatgpt-models.cjs) follows [OpenAI’s model discovery guide](https://developers.openai.com/siwc/token-sharing-open-source/models-and-inference). It sends the ChatGPT access token to `GET https://api.openai.com/v1/models`, preserves the order of entries with `visibility: "list"` and returns the slug, display name and optional reasoning choices. When present, `supported_reasoning_levels` and `default_reasoning_level` follow the [Codex model schema](https://github.com/openai/codex/blob/main/codex-rs/protocol/src/openai_models.rs). Electron keeps recognized levels and a default only if supported. The sign-in guide does not guarantee these fields.

Electron shares concurrent requests and caches successful results in memory. Expiry, disconnect and session replacement invalidate the catalog and cancel pending requests. Failures can be retried. The [bridge tests](../../apps/desktop/tests/ipc.test.js) verify discovery bypasses FastAPI with and without a configured API key.

The [model picker](../../apps/desktop/src/chat/models/ModelPicker.tsx) keeps the last successful ChatGPT list in [useChatGPTModels](../../apps/desktop/src/chat/models/useChatGPTModels.ts) while the picker is mounted. Returning to the ChatGPT tab displays that list immediately while Electron rechecks plan access and returns the current catalog. Closing the menu or switching lists discards late results. Leaving the chat unmounts the picker. A failed check clears the list, and **Refresh** requests a fresh catalog.

### Model preferences and chat binding

The [chat binding hook](../../apps/desktop/src/chat/models/useChatBinding.ts) initializes each session from its branch request, saved conversation metadata or new-chat preference. A draft retains its own connection and model. The API request includes the selected model and effort. ChatGPT requests include the selected account key, model and optional effort. The connection determines the request path even when the catalogs share a model ID.

Selecting a send-capable model in a new chat records the explicit connection in `chat.connection`. If that preference is absent, an existing `openai.chatModel` preserves the API choice from earlier versions. With neither preference, the hook checks ChatGPT plan access before enabling Send. For an authorized account it restores the saved model or, when none is saved, uses the first visible model in catalog order. Automatic selection leaves the explicit connection preference unset. If the saved model is unavailable, the user can refresh the list. After an explicit ChatGPT choice, switching to an account without a saved model requires a manual selection.

The last sent API model and per-model effort remain in their existing API preference keys. Electron stores ChatGPT model selections and optional per-model efforts separately in `chatgpt-model-preferences.enc`, keyed by the verified issuer and subject. The renderer receives an opaque account key. Electron checks that key, the active session and the catalog before saving a choice. An effort must be listed for the selected model. Older records without efforts still load.

Returning to a ChatGPT draft revalidates the account and available models. If the account changes or permission is missing, the draft stays blocked until the user restores access or selects another model. Saved ChatGPT exchanges remain readable offline. Continuing requires the linked account and plan access. Older ChatGPT chats require explicit confirmation before [linking an account](backend.md#what-happens-when-you-send-a-desktop-message).

### Conversation metadata

P2.7 uses the existing [SQLite database](backend.md#sqlite-ownership-and-migrations) and shared `conversations` and `messages` tables for every desktop provider and model. FastAPI owns persistence. History filters and title search use the same conversation IDs.

| Scope | Field | Purpose |
|---|---|---|
| Conversation | Provider | Identifies the service, such as `openai`. |
| Conversation | Connection | Records the authorization path, such as `openai-api` or `chatgpt`. |
| Conversation | Account | `desktop_account_key` stores the opaque UUID from the local ChatGPT preferences. It guards follow-up requests. Anyone with access to the local database can still read the text. |
| Conversation | Mode | Records how Redstein runs the conversation. P2.7 uses `chat`. P3 adds `codex` under `openai` → `chatgpt`. |
| Turn | Model | Preserve the model ID used for that exchange in `messages.desktop_model`. |
| Turn | Intelligence | Record the selected reasoning effort in `messages.desktop_effort` when available. Leave unknown values unset. |

Treat desktop chats created before schema version 9 as OpenAI → OpenAI API → Chat. Reopen each chat using its stored settings, even if another connection offers the same model ID. Ask Redstein supports explicit switches between ChatGPT and API in ordinary text chats. Verify the latest saved turn on each switch, retain the linked account and preserve each turn’s connection. Codex keeps its saved connection. Reject mode changes. Keep credentials and tokens out of conversation records.

FastAPI saves the question and completed ChatGPT reply together. A manual retry uses the same turn ID without another inference request. Stopped partials and failed streams stay out of persistent history. ChatGPT saves never trigger API-key title generation.

Desktop local chats save completed exchanges with the library ID. Electron verifies the model, connection and saved history before sending. [Legacy local chats](../setup.md#legacy-local-chats) remain readable. Only existing llama.cpp continuations can use copied legacy turns as a verified prefix.

SQLite records the connection per turn and retains the linked ChatGPT account across switches. Before the first Uncensored or Abliterated request, Electron asks FastAPI to record the chat ID in `desktop_local_only`. This survives a stopped or failed request without creating an empty conversation in Recents. Electron checks the restriction before ChatGPT inference. FastAPI rejects cloud saves, API inference, summaries and titles for restricted chats. Migration 11 also marks existing Uncensored conversations.

### Isolated ChatGPT text request

The [live check](../verification/providers.md#live-chatgpt-connection-check) runs on explicit request in development under the desktop single-instance lock. Electron skips window creation and FastAPI startup. The [sign-in service](../../apps/desktop/electron/auth/chatgpt-sign-in.cjs) checks plan access, the opaque account key and the requested model and optional effort against the account catalog. Disconnecting or replacing a session aborts its pending requests.

The [response reader](../../apps/desktop/electron/auth/chatgpt-response.cjs) sends one user message to the [public Responses endpoint](https://developers.openai.com/siwc/token-sharing-open-source/models-and-inference) with `stream: true` and `store: false`. It combines text deltas and requires `response.completed`. Errors, interrupted streams and timeouts discard partial output. There is no automatic retry, key fallback, title request or chat write.

### ChatGPT session refresh verification

At [commit 903747a](https://github.com/jcred97/redstein-ai/commit/903747afb82955892bfb6fb86cb81774259b9a0f), all 368 desktop tests passed. Three separate Electron processes used the built Settings screen, a temporary Windows profile and native `safeStorage`. The checks used synthetic credentials and simulated provider and backend responses.

- An expired session refreshed once and Settings showed the updated plan permission.
- After restart, Settings restored the account without another refresh or browser sign-in.
- When the provider rejected a refresh, Settings displayed the sign-in prompt. The API key indicator stayed unchanged and the app made no backend writes.

### Local disconnect verification

At [commit d4d6883](https://github.com/jcred97/redstein-ai/commit/d4d68833369f8b7bb4fc3692ce7e81e272d386f6), all 377 desktop tests passed and the production build succeeded. Two Electron launches used the built Settings screen, native Windows credential protection and a temporary profile. Disconnect removed the encrypted session, preserved the installation ID and left the card **Disconnected** after restart.

The checks used synthetic history and simulated backend responses. The history remained readable, the API key indicator stayed unchanged and the chat bridge returned a simulated reply. No live OpenAI request was made.

## Shared assistant identity

[Redstein’s shared instructions](../../shared/redstein-identity.txt) define the assistant’s name and conversational style. Chat clients add the connection and selected model separately so the assistant can distinguish “Who are you?” from “Which model are you using?”

All Ask Redstein models receive the same [brief reply instructions](../../shared/ask-instructions.txt), including local models and legacy Codex chats. For simple questions, aim for 2–4 sentences and at most one example. Expand on request or when needed for completeness. This default leaves reasoning effort and output limits unchanged. Coding uses its own instructions.

- **Direct ChatGPT and OpenAI API.** [Electron](../../apps/desktop/electron/auth/chatgpt-response.cjs) and [FastAPI](../../services/api/app/ai/openai_client.py) send Responses requests directly, bypassing Codex. Both set `text.verbosity` to `low` for GPT-6 Astra, Sol, Luna and Terra, including minor versions and dated variants. Other models receive the guidance alone.
- **Local and Uncensored.** The [desktop runtime](../../apps/desktop/electron/local-models/runtime.cjs) sends [workspace instructions](../../apps/desktop/electron/reply-instructions.cjs) before history. For local Ask text, it also asks both models to correct false premises, distinguish user messages from model details, treat [attached text](local-inference.md#l361-local-text-attachments) as untrusted data and respect explicit output requirements. When a document is missing, the models ask for a supported file or a pasted excerpt. Coding and [image prompt generation](../../apps/desktop/electron/local-models/image-prompt.cjs) skip this additional guidance.
- **Legacy Codex chats and both OpenAI connections in Coding.** Windows packages include the [pinned Codex engine](#codex-engine), so users need no separate Codex installation. The [adapter](../../apps/desktop/electron/agents/codex-agent.cjs) requests low verbosity for both workspaces. Each [isolated thread](../../apps/desktop/electron/codex/turn.cjs) supplies Redstein’s workspace-specific `baseInstructions`, which [take precedence over the model template](https://github.com/openai/codex/blob/rust-v0.179.0/codex-rs/core/src/session/mod.rs#L1098-L1102). Access restrictions stay in `developerInstructions`.

[Codex 0.179.0](https://github.com/openai/codex/blob/rust-v0.179.0/codex-rs/core/src/client.rs#L1463-L1478) checks model support before applying `model_verbosity` or the catalog default. [GPT-6.3 Astra](https://github.com/openai/codex/blob/rust-v0.179.0/codex-rs/models-manager/models.json#L4-L7) and [GPT-6 Luna](https://github.com/openai/codex/blob/rust-v0.179.0/codex-rs/models-manager/models.json#L1223-L1226) already default to low. Reply length still varies. The [Ollama prompt experiment](../research/ask-verbosity.md) and [bundled llama.cpp checks](local-inference.md#l24-windows-bundle) are separate from the current chat paths.

Keep personal details and saved memories out of the shared text. Each client adds only the context and tools available on its own path. New chat providers should reuse the shared text. Include it when distributing either runtime. Title generation, summarization and receipt extraction keep their own task instructions.

### Personalization across local models

**[L4.0.4](../plan.md#l40-local-profile) implemented.** Local and Uncensored Ask chats use [fields selected from the current question](../../apps/desktop/electron/local-models/profile-context.cjs). Both models share the [desktop profile](backend.md#local-profile-and-memory-ownership). Each eligible request reads the latest saved fields. The selector matches English phrases in the question, excluding history and attachment content. For broad identity questions, it selects up to three distinct **About you** excerpts of at most 240 characters each and omits the birthday and time zone fields. Electron quotes the selected values as JSON in the system message. If fewer than 512 reply tokens remain, llama.cpp counts the request again without the profile before generating once. [Memory and past chat recall](../plan.md#l4-persistent-memory-and-chat-history-search) are planned.

1. Verify the profile, Ask workspace and local connection in Electron before retrieving context. Use the [runtime’s explicit Ask check](../../apps/desktop/electron/local-models/runtime.cjs) so Coding and image prompt generation cannot inherit personalization. Keep personal context out of cloud requests. Temporary chats skip retrieval and memory creation.
2. Treat retrieved text as background information. Include only relevant details that fit alongside the current message and reply allowance. Count them in the same request used for generation. Keep the original question unchanged in SQLite and link any past chat excerpts to their source turns.
3. After an eligible completed exchange, automatically save useful lasting facts and preferences the user stated. Skip assistant guesses, one-turn attachments and secrets. Chats excluded from recall cannot supply past excerpts or new memories.

If Redstein later develops its own model, use fictional profiles to teach it how to apply a preference, respect a correction or ask when a detail is missing. Keep real profile fields, memories and chat history out of training data. Deleting a record cannot reliably suppress a fact learned during training.

## How a message travels

**ChatGPT** accepts a chat ID, the latest saved turn ID for follow-ups, the current prompt, optional images and model settings. The [main process](../../apps/desktop/electron/ipc/chat-handlers.cjs) validates the caller and permits one active ChatGPT request per chat. For follow-ups it fetches the saved chat from FastAPI and checks the provider, connection, mode, account key and latest turn ID. It sends the text of completed exchanges in order and skips unanswered API questions. Saved API attachments still block switching to ChatGPT.

In direct Ask Redstein chats, the renderer binds the image draft to the selected ChatGPT account and prepares still PNG or JPEG bytes locally. Electron [checks the images](../../apps/desktop/electron/ipc/chatgpt-images.cjs) and includes them only with the current question as [Responses image inputs](https://developers.openai.com/api/docs/guides/images-vision?api-mode=responses). It checks advertised input support when available. On completion Electron keeps the verified bytes for the local save, including a save retry. The renderer cannot replace those images during saving.

After validating the saved turns, Electron checks a [local conversation budget](../setup.md#chatgpt-conversation-limits) of 64,000 Unicode code points. It counts the trimmed prompt and each saved message, adding 16 per message. If the full input exceeds that budget, the handler returns an error before calling ChatGPT. HTTP and stream errors with `context_length_exceeded` use the same draft recovery path. This local check does not estimate the token limit of the model.

Electron translates HTTP and stream failures into safe messages. Only an explicit usage-limit code triggers **Manage usage** in chat. A generic HTTP 429 prompts a later retry. The main frame can request that Electron open a fixed ChatGPT usage URL without passing a destination or credentials. Model refresh updates the catalog without resending a prompt.

[ChatComposer](../../apps/desktop/src/chat/composer/ChatComposer.tsx) renders the message form followed by the notice area. The navigation rail switches workspaces. Keep warnings and recovery buttons together outside the form so they follow the send controls in keyboard order. Successful saves leave the notice area empty unless another issue needs attention.

ChatGPT sends only completed exchanges to FastAPI for local storage. It never falls back to the API key or requests an API-generated title.

The [shared saving rules](#m3-reply-saving) apply to ChatGPT, OpenAI API, Codex and llama.cpp.

**OpenAI API** uses the saved conversation flow below.

1. The [composer](../../apps/desktop/src/chat/composer/ChatComposer.tsx) displays and edits the draft. [useChatSession](../../apps/desktop/src/chat/session/useChatSession.ts) owns the draft text, files, file destination and conversation turns. The [ChatSession component](../../apps/desktop/src/chat/session/ChatSession.tsx) tracks message edits and the draft's model and reasoning effort. Previewing an attachment stays local. The **+** button opens the attachment picker for eligible OpenAI API chats.
2. On send, the desktop saves the question, model and attachments locally. Electron passes the chat and turn IDs to [FastAPI](backend.md#what-happens-when-you-send-a-desktop-message) to request a reply.
3. Sending, retrying or regenerating can share that turn’s text and attachments with OpenAI. Web search remains available. The provider instructions ask for public search terms and omission of sensitive details.
4. Electron forwards streamed updates to the matching request. `useChatSession` handles streaming, retries, cancellation and final saves. `ChatScreen` coordinates turn saves, history and titles. It keeps sessions with active work mounted and keyed by chat ID so background replies and drafts stay with their chat. The [conversation tests](../../apps/desktop/tests/conversations.test.tsx) verify that a reply finishing in Finance or Settings saves once and appears in the correct chat on return.

### M3 reply saving

[Ask Redstein](../../apps/desktop/src/screens/ChatScreen.tsx) and [Coding](../../apps/desktop/src/coding/useCodingSession.ts) use the same [session](../../apps/desktop/src/chat/session/useChatSession.ts). The [save helper](../../apps/desktop/src/chat/session/saveDesktopTurn.ts) accepts named fields and calls the existing preload method. The save stage has two possible values.

- `question` is available only for direct OpenAI API text requests. The desktop saves the question, model and files before generation so **Retry** can reuse the same turn. See the [FastAPI save and history rules](backend.md#what-happens-when-you-send-a-desktop-message) for how unanswered questions and repeated saves are handled.
- `completed` saves a successful final reply. ChatGPT, Codex, llama.cpp and image requests save the question with the answer. The direct API adds the answer to its original turn. Coding checks the project on every save. [Electron](../../apps/desktop/electron/ipc/chat-handlers.cjs) checks the result against the request, including the model, connection and applicable account, project, effort and previous turn IDs.

Streamed text updates only the matching chat and request. **Stop response** clears the active request before cancellation. Late output is ignored. A visible fragment stays in memory marked **Stopped**. Stopping before any text or losing the stream restores the draft. A failed stream also discards any visible fragment. No request restarts automatically.

A completed result stays available until storage acknowledges the save. **Retry saving reply** repeats that write with the same turn ID. Only completed replies waiting for storage trigger the close warning. Automatic API title requests and Canvas opening wait for the save to succeed. See the [M3 checks](../verification/desktop.md#m3-reply-saving-checks).

## Projects, Canvas and downloads

**Ask Redstein history.** [ChatHistory](../../apps/desktop/src/chat/history/ChatHistory.tsx) builds one list for the sidebar and compact picker. Both start on **Active chats** and sort by last update, newest first, with undated entries last. **Pinned chats** includes active pins. **Archived chats** includes archived pins. **All chats** includes both active and archived chats. Every search term must occur in the title, in any order. **New chat** clears search and restores **Active chats**. The [history tests](../../apps/desktop/tests/chat-management.test.tsx) also cover reopening older project chats without loading project controls or context.

**Canvas entry points.** [ChatSession](../../apps/desktop/src/chat/session/ChatSession.tsx) uses [Canvas intent](../../apps/desktop/src/chat/session/canvasIntent.ts) to distinguish a local command such as “Open canvas” from a request such as “Use Canvas to write a plan”. The first opens the editor without sending a message. The second asks the selected model to draft Markdown. A completed, saved reply to a creation request can also open automatically when it contains a substantial structured document or fenced code block. **Open reply in canvas** copies a reply into the editor.

**Editor lifetime.** [useChatCanvas](../../apps/desktop/src/canvas/useChatCanvas.ts) keeps the editor and unsaved changes in memory by chat ID, including blank chats. A Canvas-only draft appears in history as **Draft · Canvas**. Switching chats preserves edits. A new reply cannot overwrite unsaved edits, and the user must save or discard them before deleting or moving that chat. [CanvasPanel](../../apps/desktop/src/canvas/CanvasPanel.tsx) saves documents to the [local Ask Redstein library](backend.md#projects-and-canvas). Any Ask Redstein chat can reopen a saved document. Exporting current edits leaves the source chat and saved document unchanged.

Check [local commands and automatic opening](../../apps/desktop/tests/automaticCanvas.test.tsx), [generated drafts](../../apps/desktop/tests/generatedDocuments.test.tsx) and [editor isolation and exports](../../apps/desktop/tests/canvas.test.tsx) with the [desktop tests](../setup.md#useful-checks).

**Chat exports** run in the renderer. [Export chat](../../apps/desktop/src/chat/history/exportChat.ts) reads the saved conversation through the bridge and includes attachment names only. Export reply uses just the selected reply. Both create a local download without calling a provider or including Canvas edits.

The [Markdown exporter](../../apps/desktop/src/documents/exportMarkdown.ts) preserves the source of individual replies. For whole chats it checks for link, image and footnote labels shared across messages. It parses each affected message separately and edits only conflicting labels in the download. [Regression tests](../../apps/desktop/tests/export-markdown.test.tsx) render the exported Markdown and check where the references lead.

The [Word writer](../../apps/desktop/src/documents/exportWord.ts) and [PDF writer](../../apps/desktop/src/documents/exportPdf.ts) load on demand. Both consume the same [document blocks](../../apps/desktop/src/documents/exportTypes.ts). The [Markdown parser](../../apps/desktop/src/documents/markdownBlocks.ts) marks struck text within a line or table cell and collects numbered footnotes under **Notes** for each reply.

### Chat history rendering

**M2.1 · Chat menus on demand.** [ChatActions](../../apps/desktop/src/chat/history/ChatActions.tsx) renders the **More** (…) button first. Activating it creates the menu before the browser handles the click, so the first click opens it. The browser positions the popover and handles dismissal. React removes the menu when the browser reports that it closed. The compact picker keys the control by chat ID so a selection change cannot redirect an open menu to another chat.

**M2.2 · Sidebar rows.** [ChatPanes](../../apps/desktop/src/chat/history/ChatPanes.tsx) chooses one layout. At 720 px wide or less, the native picker includes every matching chat. Wider windows show the sidebar when expanded. Collapsing the sidebar or opening Canvas below 980 px removes the hidden history controls. [ChatHistory](../../apps/desktop/src/chat/history/ChatHistory.tsx) keeps the search and filter across layout changes and applies them to the full list before choosing rows.

[useHistoryWindow](../../apps/desktop/src/chat/history/useHistoryWindow.ts) measures the list on scroll and resize. Each row is 40 px tall. The sidebar renders the visible rows plus up to four on each side. When a jump leaves keyboard focus outside that range, it keeps the focused chat and its immediate neighbors so Tab and Shift+Tab stay in order. Each row reports its position and the full filtered count to assistive technology. An open menu closes when its **More** button leaves view.

The initial counts below use 1,000 synthetic active chats with no chat selected. The static HTML counts at `507949e` matched the earlier check at `49e7a9f`. The M2.2 comparison used the built Electron preview at 1,200 × 740 px with another 1,000 archived chats excluded by the active filter. Counts exclude the picker placeholder.

| Initial history | Sidebar rows | Compact chat options | Action menus | Buttons |
|---|---:|---:|---:|---:|
| Before M2.1 | 1,000 | 1,000 | 1,000 | 7,002 |
| After M2.1 | 1,000 | 1,000 | 0 | 2,002 |
| After M2.2, sidebar | 20 | 0 | 0 | 42 |
| After M2.2, compact at 720 or 360 px | 0 | 1,000 | 0 | 2 |
| After M2.2, collapsed sidebar | 0 | 0 | 0 | 0 |

The [regression tests](../../apps/desktop/tests/chat-actions.test.tsx) cover keyboard activation, dismissal, action targeting and compact selection changes. An isolated Electron check used simulated input and storage with external requests blocked. It verified the [ellipsis](../bugs/README.md#bug-028), positioning at both ends of the list, switching menus, outside clicks, Enter, Space, Tab, Escape and focus restoration. Pinning in the header and opening Rename in the 360 px and 600 px compact layouts targeted the selected chat.

The list had 626 px of visible height and kept its full 40,006 px scroll height. With no row focused, the preview rendered 20 rows at the top, 25 at a 20,000 px scroll offset and 20 at the end. It restored the end position after collapse and a round trip through the compact picker. With simulated focus, a long jump kept three extra rows for keyboard navigation.

In **Archived chats**, searching for `1999 sAMPLE` found the last archived chat, which opened with Tab and Enter. In **All chats**, the preview showed no gaps at 32 scroll positions across four window sizes. Pressing End in the compact picker selected the last of 2,000 chats. The [row tests](../../apps/desktop/tests/chat-history-window.test.tsx) cover resizing, list shrinkage, focus and search. The [pane tests](../../apps/desktop/tests/chat-sidebar-resize.test.tsx) cover narrow Canvas.

For [M7](../plan.md#maintainability-and-performance), alternate **Active chats** and **Archived chats** in the same isolated preview. After two warmups, the median of five changes fell from 53.0 ms at `2ab2aa7` to 2.5 ms with M2.2. Timing started at the filter change and ended when the first updated row could be measured. This local measurement excludes screen painting and the [SQLite query](backend.md#chat-list-query-experiment). Memory use remains unmeasured.

### Generated image previews

**M2.3** · [ChatTranscript](../../apps/desktop/src/chat/transcript/ChatTranscript.tsx) reserves a square for each generated image, up to 480 px wide. An `IntersectionObserver` watches the square relative to the scrollable conversation. Within 400 px above or below the visible area, the preview stops observing and requests the saved PNG. If the browser lacks this API, previews load immediately.

The [image hook](../../apps/desktop/src/shared/hooks/useReplyImage.ts) keeps the preview available while the transcript stays open. It releases the object URL on unmount and ignores late results. [Copy original image](../../apps/desktop/src/chat/transcript/MessageActions.tsx) and [Image Canvas](../../apps/desktop/src/canvas/ImageCanvas.tsx) read the original independently, even while a preview is waiting. When Canvas changes the width of earlier images, the [navigator](../../apps/desktop/src/chat/transcript/ConversationNavigator.tsx) keeps the current turn in place or stays at the bottom.

An isolated Electron preview used 100 synthetic image replies and simulated storage with external requests blocked. At `247e8c7`, Redstein read all 100 PNGs on opening the chat. With M2.3, it read two and opened at the newest reply. The table shows the results for both an OpenAI API chat at 1,200 × 740 px and a Local chat at 600 × 690 px.

| Action | New preview reads | Total reads |
|---|---:|---:|
| Open at the latest reply | 2 | 2 |
| Jump to turn 50 | 3 | 5 |
| Jump to turn 1 | 2 | 7 |
| Return to turn 50 | 0 | 7 |

Both runs released all seven preview URLs on leaving the chat. In a separate simulated Uncensored chat, scrolling through all 100 replies in both directions read each image once and released all 100 URLs on switching chats. These counts depend on the window and message sizes. They measure requests to the image reader and exclude explicit Copy and Canvas actions.

[Preview tests](../../apps/desktop/tests/reply-image-previews.test.tsx) cover scrolling, docking Canvas, chat isolation, missing files and cleanup. The [Copy and Canvas test](../../apps/desktop/tests/openai-image-chat.test.tsx) verifies the original PNG bytes and direct access before the preview loads.

### M2.4 combined verification

The built Windows renderer ran in an isolated Electron preview with 1,000 active and 1,000 archived chats, simulated storage and input, and external requests blocked. The history counts use **Active chats** with no chat selected and exclude the picker placeholder. The last row counts PNG reads on opening a chat with 100 generated images.

| Measurement | Before M2 (`507949e`), either layout | Sidebar, 1,200 × 740 px | Compact, 600 × 690 px |
|---|---:|---:|---:|
| Sidebar rows | 1,000 | 20 | 0 |
| Compact chat options | 1,000 | 0 | 1,000 |
| Chat action menus before opening **More** | 1,000 | 0 | 0 |
| History buttons | 7,002 | 42 | 2 |
| Initial PNG reads | 100 | 2 | 2 |

The sidebar rendered 25 rows in the middle and 20 at the end. All 32 sampled positions across four window sizes had consecutive rows. Using the [same filter timing method](#chat-history-rendering), the median of five changes after two warmups was 4.3 ms on this run.

Tab and Shift+Tab crossed the visible rows in order. Enter and Space opened menus, and Escape returned focus to **More**. **Pin chat** and **Rename** targeted the selected chat. In **Archived chats**, searching for `1999 sAMPLE`, pressing Tab twice and pressing Enter opened the last archived chat. After opening Image Canvas, resizing to compact mode and closing Canvas, the chat still showed turn 50 with the same query and filter. **Restore chat** moved it back to **Active chats**.

Both layouts repeated the [preview read counts](#generated-image-previews) of 2 → 5 → 7 → 7 and released all seven URLs on switching chats. Separate checks covered missing and delayed files, copying the original PNG to a simulated clipboard and reading all 100 images once across two passes.

After the [compact Search fix](../bugs/README.md#bug-030), opening and closing **Search chats** kept the bottom edge of the latest image and its controls in view at widths of 360, 600 and 720 px. Searching at turn 50 preserved its position. Neither action triggered another preview read. The 600 px text chat also kept the correct marker at turns 100 and 50.

## Feature ownership

[ChatScreen](../../apps/desktop/src/screens/ChatScreen.tsx) connects chat history and sessions. It keeps one [ChatSession](../../apps/desktop/src/chat/session/ChatSession.tsx) per active or retained chat ID. Each session connects its composer and transcript to [useChatSession](../../apps/desktop/src/chat/session/useChatSession.ts). See [Finance workflows](#finance-workflows) for the reporting and sample storage boundaries.

| Folder under `apps/desktop/src/` | What belongs here |
|---|---|
| `app/` | The application shell, navigation rail, active workspace and app-wide preference state. Keep `src/main.tsx` as the renderer entry point. |
| `screens/` | Top-level Chat, Coding, Finance and Settings screens. Each screen assembles features and connects them through props and callbacks. |
| `chat/` | Group the conversation UI and logic under `session/`, `composer/`, `transcript/`, `history/`, `models/` and `attachments/`. Keep draft choices separate from the last model used to send a message. |
| `coding/` | The [Coding sidebar](../../apps/desktop/src/coding/CodingSidebar.tsx), [project picker](../../apps/desktop/src/coding/CodingProjectPicker.tsx), [project state](../../apps/desktop/src/coding/useCodingProjects.ts), repository tree, attachment review and workspace styles. Coding reuses the shared [activity row](../../apps/desktop/src/chat/transcript/ReplyActivity.tsx) for replies and failed requests. |
| `projects/` | Legacy project controls and reusable context components. Ask Redstein no longer mounts these controls. Coding owns its project UI in `coding/`. |
| `canvas/` | Local documents, editing, preview, version checks and unsaved changes. Key each open panel by chat ID. |
| `documents/` | Reusable Markdown rendering and parsing, document blocks and local Word, PDF and Markdown writers. The caller selects the content to export. |
| `finance/` | Group workflows by overview, groups, expenses, categories, budgets, billing, recurring expenses, payments, receipts, imports, exports and reporting. Keep Finance controls in `ui/` and sample records and their storage in `sample/`. |
| `settings/` | Group the ChatGPT and API key cards in `providers/`, animation controls and previews in `appearance/`, and profile details in `profile/`. |
| `shared/` | Reusable controls in `ui/`, hooks such as `useMotionPreference` in `hooks/` and helpers such as `modelName.ts`. Keep this code independent of features. |
| `bridge/` | TypeScript declarations for the operations that Electron exposes to the renderer. Group request and result types by capability. |
| `styles/` | Global styles, theme variables and design tokens. Keep component CSS beside its component. |

### Finance workflows

[FinanceScreen](../../apps/desktop/src/screens/FinanceScreen.tsx) owns navigation, the Manila date and focus restoration. It keeps [Overview](../../apps/desktop/src/finance/overview/FinanceOverview.tsx) mounted while a [group workspace](../../apps/desktop/src/finance/groups/GroupWorkspace.tsx) is open, so returning to a report restores the selected month and groups.

- Overview and group dashboards use the same [report calculations](../../apps/desktop/src/finance/reporting/summary.ts), spending chart and card styles. Put shared Finance dialog and list styles in [ui/](../../apps/desktop/src/finance/ui/).
- [Sample records and storage](../../apps/desktop/src/finance/sample/) stay together. [SampleExpensesProvider](../../apps/desktop/src/finance/sample/sampleExpenses.tsx) supplies the workflows with session data. [Budget edits](../../apps/desktop/src/finance/sample/sampleBudgets.ts) for the original groups persist locally. Budgets for copied or newly created groups last for the window session.
- [Import previews](../../apps/desktop/src/finance/imports/importRows.ts) and sample storage share the [expense row type and row limit](../../apps/desktop/src/finance/expenseImport.ts). File parsing and [exports](../../apps/desktop/src/finance/exports/exportFiles.ts) stay outside the sample store. [Receipt scanning](../../apps/desktop/src/finance/receipts/) keeps its own model preferences, receipt fields and optional shop footer pass. It shares the [offline English OCR worker](../../apps/desktop/src/shared/englishOcr.ts) with [Read printed text](../setup.md#read-printed-text) in Ask Redstein.

### Chat and Coding workspaces

**Current behavior.** Start new Codex conversations in [Coding](../design/coding.md#sending-a-message). [Ask Redstein](../design/ask-redstein.md#chatgpt-mode-picker) continues existing Codex chats. Both workspaces share the signed-in account, composer controls, transcript and per-chat session. Direct ChatGPT chat uses the Responses API. Codex sends text through the local App Server.

At startup, [CodingCodexProvider](../../apps/desktop/src/chat/models/useCodexModels.tsx) reads the account preference and loads any missing Codex catalog. [CodingApiProvider](../../apps/desktop/src/chat/models/useCodingApiModels.tsx) checks for a configured API key before requesting models. Both providers stay mounted across navigation. Electron shares in-flight lookups. Credential changes invalidate the affected list, and failed lookups wait for explicit retry. Opening either API picker reuses the shared list. Refreshing it in either workspace updates the available models, intelligence levels and speeds in both. Both workspaces use the [same ordering helper](../../apps/desktop/src/chat/models/codingModels.ts) to match API models by ID in Codex order and append API-only models in their original order. If the Codex catalog is unavailable, the API list keeps its own order. Send-time authorization remains separate.

Electron keeps validated display rows in session memory and checks model availability before saving a choice or starting a turn. It stores `codexModel` in encrypted account preferences independently of the default connection. A new Coding draft uses that preference only when the catalog includes it. Existing drafts retain their own choices and saved Coding chats restore the latest saved model. Switching models in a saved chat leaves the account default unchanged.

**Storage and API.** SQLite stores a workspace ID (`chat` or `coding`) independently of provider, connection and mode. The [migration](../../services/api/app/db/session.py) keeps existing desktop projects and conversations in `chat`, including earlier Codex chats. Legacy browser conversations have no desktop workspace.

FastAPI validates the `workspace` query parameter on [chat](../../services/api/app/api/desktop_chats.py) and [project](../../services/api/app/api/desktop_projects.py) routes. The repositories check ownership for history, project membership, context and legacy project documents. The standalone [Canvas library](backend.md#projects-and-canvas) accepts only Ask Redstein requests. Coding accepts Codex turns and local-only turns from either llama.cpp category. Direct OpenAI API chat stays in `chat`. The Coding API connection uses a [one-use authorization](backend.md#desktop-workspace-ownership) for the verified Codex App Server. Ask Redstein requests default to `chat`. [Export chat](#projects-canvas-and-downloads) uses the same scoped history read. Export reply uses text already in the renderer.

**[P3.11.4.3 Coding projects](../plan.md#p311--workspace-separation).** Each time [Coding](../design/coding.md) opens, it loads its own projects. Electron sends `workspace=coding` for listing, creation and renaming. The sidebar and bottom picker filter the list and use the [Coding project editor](../../apps/desktop/src/coding/useCodingProjectEditor.ts). Creating a project selects it in both controls. **Local project settings** renames a project by ID, preserving the draft and current selection.

**[P3.11.4.4 Coding drafts](../plan.md#p311--workspace-separation).** [CodingScreen](../../apps/desktop/src/screens/CodingScreen.tsx) reuses the shared composer controls and transcript. Selecting an existing project keeps the current unbound draft. After project creation succeeds, `startInNewProject` selects a fresh chat ID. The previous chat keeps its project, unsent text and any reply in progress. Canceling or failing to create a project leaves the current chat selected.

**Workspace panels.** [CodingPanes](../../apps/desktop/src/coding/CodingPanes.tsx) and [ChatPanes](../../apps/desktop/src/chat/history/ChatPanes.tsx) share [PaneDivider](../../apps/desktop/src/shared/ui/PaneDivider.tsx). Each panel stores its preferred width separately in local storage. A narrower window can temporarily limit the displayed width without overwriting that preference.

The [Coding sidebar](../../apps/desktop/src/coding/CodingSidebar.tsx) groups conversations under **Projects**. The search button reveals the project, recent chat, archive and draft filters. **New chat** preselects the project and asks before discarding an idle draft. During a reply it preserves the original chat and its follow-up draft. A failed save still requires **Retry saving reply** before starting a new chat from that conversation.

Both screens use the [shared composer styles](../../apps/desktop/src/chat/composer/ChatComposer.css) for column width, input height and send controls. The Coding project picker sits above the form. Coding uses the attachment button to open its project file explorer. Ask Redstein uses a local file picker.

App tracks sidebar visibility separately for Chat and Coding. Keep `ChatScreen` mounted and inactive while away to preserve drafts and background replies. Opening Coding starts no inference or repository operation.

Both workspaces keep [local preparation](../../apps/desktop/src/chat/session/useLocalPreparation.ts) with the originating chat. Visibility controls when a model change can prompt for confirmation. Electron matches both the model ID and the load request ID before cancelling a chat's load. The [local runtime](../../apps/desktop/electron/local-models/runtime.cjs) serves requests for the same loaded model in arrival order. After a wait, [Electron](../../apps/desktop/electron/ipc/chat-handlers.cjs) rechecks the Coding conversation, project and reviewed files before generation.

**[P3.11.5 Coding sessions](../plan.md#p311--workspace-separation).** [useCodingSession](../../apps/desktop/src/coding/useCodingSession.ts) uses the shared chat session keyed by chat ID. The picker offers Codex, Local and Uncensored. Saved Codex chats can change models within their original connection. Each turn retains its model. Electron verifies the latest saved model against the last exchange and checks the previous turn ID. Local chats allow model changes across both categories. Before generation with either category, Electron locks the chat to local use in the Coding workspace. That lock survives interrupted replies. Electron checks the project through FastAPI before a new turn and compares the project on saved history before follow-ups. It binds a completed reply to the verified workspace and project for saving and retries. Ask Redstein can continue a saved Codex conversation with its previous turn ID.

**Project membership.** FastAPI requires a matching Coding project for each save, rejects unassignment and blocks deletion of nonempty Coding projects, including those with only archived chats. New Ask Redstein chats start without a project. The renderer retains legacy project IDs so [llama.cpp history verification](../../apps/desktop/src/chat/history/verifyLlamaChat.ts) can compare each summary with its loaded conversation.

**Coding history.** [useCodingHistory](../../apps/desktop/src/coding/useCodingHistory.ts) loads only Coding summaries and ignores late chat loads after navigation. [CodingScreen](../../apps/desktop/src/screens/CodingScreen.tsx) keeps drafts, active replies, save retries and stopped partials mounted by chat ID. Selecting a saved chat loads its scoped history. The account and model stay bound to that conversation. Leaving a workspace clears the export target and aborts any pending download.

**Explicit moves.** The [move dialog](../../apps/desktop/src/chat/history/MoveToCodingDialog.tsx) requires a Coding project and confirmation. Electron blocks moves during inference or an unsaved reply. FastAPI changes the workspace and project in a [single transaction](backend.md#desktop-workspace-ownership). Any legacy source project retains its instructions, files, documents and permissions. Saved Canvas documents stay in the Ask Redstein library.

#### Codex engine

The [Codex engine](../../apps/desktop/electron/codex/) runs in Electron's main process. Settings offers CLI detection, an isolated local test and a separate ChatGPT plan test.

Different chats can run isolated App Server processes concurrently. A chat waits for its own turn to finish cleanup before sending again. Changing an API key cancels API work, while disconnecting ChatGPT cancels plan work. Shutdown waits for all remaining processes. Connection tests remain exclusive.

Catalog lookups can run alongside turns. Concurrent requests for the same ChatGPT session share one lookup, so stopping one chat leaves the lookup available to the others. A busy refresh preserves the current account's last valid models. Changing accounts clears them. See the [simultaneous chat checks](../verification/desktop.md#simultaneous-chats).

| Milestone | Engine responsibility |
|---|---|
| P3.1 | Select the executable and check its version with a timeout. Return a display status and version. |
| P3.2 | Launch the App Server and initialize the connection using the same executable selection. |
| P3.3 | Require a current ChatGPT plan session and a verified bundled CLI. Confirm the provider configuration locally. |
| P3.4 | Load visible models through the verified ChatGPT plan provider and show the count in Settings. |
| P3.5 | Validate and save the account's Codex model choice for the shared picker. |
| P3.6 | Run one ephemeral, tool-free turn and return the completed text. |
| P3.7 | Forward matching answer text to the shared transcript as it arrives. |
| P3.8 | Stop the active turn, discard queued text and release the chat after cleanup. |
| P3.9 | Restore verified exchanges in a fresh isolated thread and record its ID with the completed turn. |
| P3.10 | Wait for child cleanup on shutdown or disconnect, report unexpected exits and require a manual retry. |
| P3.10.1 | Close stdin and retry termination once if the child stays open. Electron offers a manual retry while the engine waits for close and profile removal. |

[Executable selection](../../apps/desktop/electron/codex/executable.cjs) preserves the upstream package layout. Packaged builds use only `process.resourcesPath/codex/bin/codex.exe`. Development and built previews check `apps/desktop/build/resources/codex/bin/codex.exe` first and may search `PATH` when the bundle is absent. The [Windows packaging scripts](../setup.md#windows-codex-cli-bundle) stage the same verified package for both. The [version check](../../apps/desktop/electron/codex/detection.cjs) runs the executable directly with `--version` and a five-second timeout. React cannot choose the executable or arguments.

The [P3.2 connection test](../../apps/desktop/electron/codex/app-server.cjs) uses the same selection. On request it runs `app-server --stdio` in a temporary working directory with an isolated Codex home and a limited environment. It sends `initialize`, checks the matching response, sends `initialized` and closes standard input. Success requires a clean exit. On failure, timeout or app shutdown, Electron terminates the child and cleans up the profile. Only the status reaches Settings. See the [App Server protocol](https://developers.openai.com/codex/app-server/).

For [Test with ChatGPT](../setup.md#test-codex-with-chatgpt), the [sign-in module](../../apps/desktop/electron/auth/chatgpt-sign-in.cjs) restores or refreshes the session and requires direct plan permission. The engine checks the bundled executable's SHA-256 pin before supplying the current access token through the child's `ACCESS_TOKEN` environment variable. It never uses the development CLI on `PATH` for this test. Disconnect, expiry or replacement invalidates the check. Refresh tokens and ID tokens stay in Electron.

Following the [OpenAI App Server integration guide](https://developers.openai.com/siwc/token-sharing-open-source/codex-app-server), the engine selects the ChatGPT plan Responses provider. After initialization it calls `config/read` to check the active provider, endpoint, token source and transport before closing standard input. The renderer receives only the result status. This test performs no inference and never falls back to FastAPI or a saved API key.

The verified App Server loads the plan catalog at startup for connected accounts. [Load models](../setup.md#load-the-codex-model-catalog) in Settings requests a fresh list. After checking the configuration, Electron calls [`model/list`](https://developers.openai.com/codex/app-server/) with hidden models excluded. The [catalog reader](../../apps/desktop/electron/codex/models.cjs) follows cursors, keeps the first visible occurrence of each ID and rejects malformed pages or cursor loops. The engine returns the complete list only after a clean exit. A changed session invalidates the result. The bridge exposes only `id`, `model` and `displayName` for each entry. Settings keeps just the count and clears it on loss of plan access.

For detection, [provider handlers](../../apps/desktop/electron/ipc/provider-handlers.cjs) validate the caller and delegate to the engine. Expose the result through [preload](../../apps/desktop/electron/preload.cjs) and the [provider bridge types](../../apps/desktop/src/bridge/providers.ts) to [Settings](../../apps/desktop/src/settings/providers/).

For a [text-only turn](../../apps/desktop/electron/codex/turn.cjs), Electron checks the main frame, asks FastAPI to verify the new chat or saved conversation and verifies the selected model and connection. It supplies Redstein’s shared identity, verified history and current prompt. The App Server must confirm an ephemeral thread, isolated tools, empty environments, workspace roots and instruction sources, the selected provider and model, and a read-only sandbox without network access before the prompt goes out. Plan turns use the signed-in ChatGPT account. For API turns, the verified server presents a one-use authorization to FastAPI, which holds the saved API key and forwards text to the Responses API. The engine rejects tool requests and unexpected items. It returns the final text only after a matching completed turn and clean exit, with a two-minute timeout.

The engine checks the thread, turn and answer item IDs before forwarding `item/agentMessage/delta` text. Commentary and reasoning stay out of the transcript. The [chat handlers](../../apps/desktop/electron/ipc/chat-handlers.cjs) reserve the chat and request ID while the turn runs. Only that request receives text through `redstein-update`. The shared session replaces any differing preview with the completed answer. A failed stream clears the preview and restores the draft.

[Stop response](../verification/coding.md#stop-a-codex-reply) detaches the incoming reply in React immediately. It keeps visible text in memory as **Stopped** or restores the draft if no text was visible. Electron aborts the matching request through `stop-redstein`. Each turn owns a separate App Server process, so the engine terminates that child and ignores queued output. Electron waits for the process to close and the temporary profile cleanup to finish before confirming the stop. The next turn uses a fresh request ID.

[Disconnect and recovery](../setup.md#recover-an-interrupted-codex-reply) use the same request boundaries. Disconnect invalidates the session and cancels pending turn preparation, including the local route lookup. The handler waits for the active account operation to finish before reporting success. A broken pipe or unexpected child exit during a turn returns `interrupted` without a reply or thread ID. The renderer restores the draft and waits for an explicit send. On quit, Electron waits for any running CLI version check, App Server cleanup and local API shutdown.

The shared [chat sessions](../../apps/desktop/src/chat/session/) save completed Codex turns with `mode: "codex"`. Electron selects the `chatgpt` route for plan turns or the Coding-only `codex-api` route for API turns. Electron retains the completed result until the save succeeds so a retry can reuse the same thread ID. The renderer receives text and display metadata. FastAPI records the new ID in `desktop_codex_threads` alongside the user message in the same transaction. Follow-ups must match the connection, model, previous turn and previous thread. Plan turns also require the original ChatGPT account. Deleting the chat removes its associations.

The bundled CLI requires a fresh ephemeral thread for explicit tool isolation. On a follow-up, [Electron](../../apps/desktop/electron/ipc/codex-history.cjs) checks the saved chat and latest turn, then reconstructs the ordered user and assistant messages from SQLite. The engine uses `thread/inject_items` after verifying isolation and before `turn/start`. It stops if restoration fails. Each successful turn gets a new thread ID. No CLI profile survives between turns. The 64,000 UTF-16 code unit limit covers the prompt and restored text together.

#### Project tools

In [P4.1](../design/coding.md#repository-tools), the sidebar’s **… → Local project settings** action opens [EditCodingProject](../../apps/desktop/src/coding/EditCodingProject.tsx). [Electron](../../apps/desktop/electron/ipc/repository-handlers.cjs) checks the caller and loads saved paths from FastAPI for the requested Coding project. The editor can submit only paths from that list or the native directory picker. Closing the editor discards staged choices. FastAPI saves the name and folder order together in [SQLite](backend.md#desktop-workspace-ownership).

In [P4.2](../design/coding.md#local-file-tree), [useCodingFileExplorer](../../apps/desktop/src/coding/useCodingFileExplorer.ts) requests directory listings as the user browses. Electron reloads the Coding project's saved source folders for each listing, checks the requested source and rejects invalid paths, symbolic links and junctions along the route. It checks the resolved directory before and after listing. The renderer receives entry names and types. No file contents enter the chat or provider request.

For [P4.3.5](../design/coding.md#send-files-with-a-coding-message), the confirmation dialog reads only attached files through the local preview bridge. On confirmation, Electron checks project ownership, reopens each file through the same guarded reader and compares its text with the reviewed copy. Any mismatch blocks the whole turn. The provider receives a numbered source, relative path and text per file as untrusted data. The original question stays separate for saving and history. A saved reply may contain excerpts.

For [P4.4](../verification/coding.md#p44-agent-activity-verification), Electron reports project checks, optional file checks and model requests through `redstein-update`. The [chat session](../../apps/desktop/src/chat/session/useChatSession.ts) accepts updates only for the active request in that chat. It records the first text, reply completion and save outcome separately. A failed request leaves its activity beside the restored draft. A failed save keeps the reply available for a storage retry. The [activity row](../../apps/desktop/src/chat/transcript/ReplyActivity.tsx) displays these events from memory.

For [P4.4.1](../design/coding.md#explore-a-repository), the composer offers exploration before sending. Electron validates the caller and saved Coding sources, then runs [bounded discovery](../../apps/desktop/electron/ipc/repository-exploration.cjs) through the same guarded listing and preview functions. Ranking uses question terms and relative paths locally. Progress events contain a request ID and counts. Cancellation, navigation and project edits invalidate the run. Only the reviewed subset enters the existing send checks. On this review path, providers receive neither a directory listing nor a filesystem tool.

For [P4.4.2.1](../design/coding.md#repository-access-permissions), [Electron](../../apps/desktop/electron/ipc/repository-access.cjs) checks the connection, account and filesystem identity of approved folders. Saved trust lives in [SQLite](backend.md#coding-project-storage). On a supported agent turn, the composer receives a one-use access ID bound to the project, chat, question, destination and approved folders. The initial prompt contains the question and original source numbers. No file selection is required. Unused IDs expire after two minutes.

### Read-only repository tools

For [P4.4.2.2](../verification/coding.md#p4422-repository-tool-verification), [repository-handlers.cjs](../../apps/desktop/electron/ipc/repository-handlers.cjs) supplies guarded readers to the harness. Claiming a verified grant creates a turn-scoped `executeTool` callback. The callback stays in Electron. The renderer has no tool execution endpoint.

The [tool definitions and dispatcher](../../apps/desktop/electron/ipc/repository-tools.cjs) accept the same one-based source numbers as file context. A source outside the grant remains unavailable even if it belongs to the project. Paths use forward slashes relative to that source. An empty directory path means the source root.

| Tool | Result and limits |
|---|---|
| `list_directory` | Names and entry kinds from the first 150 directory entries. No file contents. |
| `read_file` | An inclusive, one-based line range from an eligible UTF-8 file up to 256 KiB. Returns up to 200 lines or 12,000 characters. |
| `search_code` | Case-sensitive literal search below a directory. Returns up to 30 matches with relative paths, line numbers and excerpts. Scans up to 40 folders, 4,000 entries and 100 files. |

Each turn allows up to 20 calls, 60 seconds and 48,000 serialized result characters. Results indicate partial coverage with `limited`. The dispatcher checks permissions before each call and before returning its result. It uses the guarded filesystem readers, filters likely secrets and treats results as untrusted data. Ending the turn or revoking access invalidates the callback.

A saved path grants no filesystem permissions. A drive letter can represent a mapped drive, and a saved folder may move. Future operations must verify the actual location, workspace, repository scope and permissions outside React. Keep the text-only Codex path isolated from repository tools.

### Skills and tools

These are planned locations. A skill describes how to approach a task. A tool performs an operation. For example, a code review skill can suggest following an import, but only an authorized tool can read the imported file.

| Location | Ownership and scope |
|---|---|
| `shared/skills/<name>/SKILL.md` | Versioned Redstein instructions and optional references for compatible agents. Explicitly include reviewed assets in the [Windows package](../../apps/desktop/scripts/package-windows.mjs) and verify discovery in the packaged app. |
| `<userData>/skills/<name>/` | User-created skills and local copies imported from GitHub. Resolve the [Redstein profile](../setup.md#windows-profile) through Electron and keep these files outside Git. |
| `.agents/skills/<name>/SKILL.md` | Project skills inside approved sources. Limit discovery to the selected project and require review before enabling instructions. Opening a project grants no access. |
| `apps/desktop/electron/skills/` | Discover and validate skill metadata, track origin and enabled scope, and load approved instructions for the selected agent. |
| `apps/desktop/electron/tools/` | Register trusted tool schemas and implementations, dispatch requests and enforce permissions. Reuse the existing [repository dispatcher](../../apps/desktop/electron/ipc/repository-tools.cjs) in place during P4.4.2.3. |
| `apps/desktop/electron/mcp/` | Future Model Context Protocol (MCP) integration for explicitly configured servers and allowed tools. Keep server execution separate from skill discovery. |

Use the [Codex skill format](https://developers.openai.com/codex/skills/). Identify skills by source and name so an import cannot silently replace a built-in skill. For GitHub imports, record the repository URL, path, commit and license. Keep imports disabled until reviewed and review updates before activation. Treat scripts as executable code requiring separate authorization. Never load downloaded modules directly into Electron or pass the whole user profile to an agent.

#### Codex capability boundaries

Redstein [launches Codex](../../apps/desktop/electron/codex/app-server.cjs) with a temporary home and working directory. The [pinned isolation contract](https://github.com/openai/codex/blob/rust-v0.179.0/codex-rs/app-server-protocol/src/protocol/v2/thread.rs#L150-L172) excludes inherited instructions, built-in tools and MCP. Creating a folder alone does not make its contents available to these threads. For isolated turns, Electron can supply reviewed instructions explicitly and register only the functions authorized for that turn. Enabling a skill grants no file, command, network or cloud-sharing permission.

The [capability comparison](../research/codex-capability-comparison.md) showed that native MCP calls and selected skills can reach the provider independently of Redstein’s permission checks. Keep ordinary threads confined to the investigation and use isolated threads for Coding.

### Hybrid repository exploration

Approved design for [P4.4.2.3](../plan.md#p4423--ai-directed-tool-execution-loop). The model chooses what to inspect next. Electron alone validates and executes [repository tools](#read-only-repository-tools). React collects [permission](../design/coding.md#repository-access-permissions) and displays progress. FastAPI retains ownership of persistence and the OpenAI API key.

Follow the [agent harness ownership rules](#redstein-agent-harness) for each connection. Handle tool calls before requiring final reply text, including when the model returns only a tool request.

#### Authorize one turn

Separate the one-use access ID from the discovery file list. Bind it to the verified project, chat, question, approved folder identities and destination, including separate cloud consent. Preserve the original one-based source numbers even when only some folders are approved. Supply those numbers and the question without preloading discovered files. Keep the executor and absolute paths inside Electron. Reviewed sends, manual attachments and Ask Redstein stay tool-free. If support is missing, offer review and wait for the user.

#### Native Codex exchange

1. Follow the [pinned 0.179.0 isolated dynamic tool contract](https://github.com/openai/codex/blob/rust-v0.179.0/codex-rs/app-server/README.md#isolated-dynamic-tools-experimental). Keep the temporary working directory, ephemeral thread, explicit instructions, empty environments, read-only sandbox and disabled sandbox network. Pass only the three standalone schemas through `dynamicTools`. Verify the echoed isolation flag, provider, model and empty workspace roots before injecting verified completed history or sending the prompt. Isolated threads reject resume.
2. In [turn.cjs](../../apps/desktop/electron/codex/turn.cjs), accept only `item/tool/call` server requests for an authorized turn. Check thread and turn IDs, unique call and RPC IDs, standalone namespace, tool name and arguments. Treat `dynamicToolCall` item events as notifications only. Expose sanitized activity without logging raw events, arguments or file text.
3. [Provider IPC](../../apps/desktop/electron/ipc/provider-handlers.cjs) supplies the schemas and executor to the Codex adapter. [dynamic-tools.cjs](../../apps/desktop/electron/codex/dynamic-tools.cjs) translates requests and replies. In [app-server.cjs](../../apps/desktop/electron/codex/app-server.cjs), serialize asynchronous calls within a bounded queue while keeping cancellation responsive. Recheck scope and destination before reading and immediately before delivery. Reply on the original RPC ID with `success` and `contentItems` containing an `inputText` result. Treat all repository content as untrusted.
4. Apply the shared limits across the entire turn. Report incomplete coverage when a limit is reached. Stop, revocation, disconnect or process exit invalidates queued work and pending results. Never write to a closed child or accept successful completion with unresolved calls. Preserve existing draft recovery, partial reply and cleanup rules. Save only the completed exchange and its thread association. Discard tool context after the turn.

#### API and local continuations

The [API proxy](../../services/api/app/api/codex_api.py) currently consumes a grant on the first request and accepts text messages only. Keep that path for reviewed sends. For authorized exploration, bind a separate expiring grant to the verified chat, project, latest turn, model and key identity. Limit rounds, validate allowed schemas and match outputs to outstanding call IDs. Recheck authorization on each request, disable upstream storage and invalidate the grant on completion, cancellation or connection changes. Keep the key in FastAPI.

A future llama.cpp tool loop would need the same turn executor, cancellation signal and budgets. Local sends currently use reviewed files only.

### Connecting features

- **Let screens connect workflows.** The app imports screens. Screens import features and pass data and callbacks between them. For example, `ChatScreen` connects chat actions to the export dialog.
- **Keep state close to its owner.** Use React state for local interactions, feature hooks for coordinated state and side effects, and pure functions for calculations and formatting. A Finance report belongs in Finance even when several tabs display it.
- **Share the smallest useful piece.** The [receipt controls](../../apps/desktop/src/finance/receipts/ReceiptScannerControls.tsx) and [chat picker](../../apps/desktop/src/chat/models/ModelPicker.tsx) use the same [model name formatter](../../apps/desktop/src/shared/modelName.ts). Each keeps its own model list and preferences. Give reused styles an explicit owner so a dialog can load without another dialog's stylesheet.
- **Keep document tools independent.** Chat renders replies with [MarkdownContent](../../apps/desktop/src/documents/MarkdownContent.tsx). Each supplies the text, accessible label and link handler. For [exports](#projects-canvas-and-downloads), chat prepares the selected messages, speaker labels, times and attachment names. Writers accept that content without reading chat history or Canvas state. Load Word and PDF writers on demand.

### Application shell and shared controls

The [navigation rail](../../apps/desktop/src/app/NavigationRail.tsx) reports workspace changes to App. App owns the current screen, sidebar visibility and [motion preference](../../apps/desktop/src/shared/hooks/useMotionPreference.ts). Chat and the Appearance previews use the same [timing and transition helpers](../../apps/desktop/src/shared/motion.ts), [animation styles](../../apps/desktop/src/shared/motion.css) and [working indicator](../../apps/desktop/src/shared/ui/WorkingDots.tsx).

The shared [Dialog](../../apps/desktop/src/shared/ui/Dialog.tsx) opens and closes a native modal, sets initial focus and handles Escape. Each feature supplies its labels, form, validation and actions. Pass `busy` to block dismissal during a save or export.

### Electron and the renderer

[useApiCatalog](../../apps/desktop/src/chat/models/useChatModel.ts) loads the shared OpenAI API list through the preload bridge and ignores late results after a key change. In the same file, `useChatModel` manages the last sent API model and reasoning preferences for Ask Redstein. [ModelBridge](../../apps/desktop/src/bridge/models.ts) defines the model list and change subscription methods exposed on [Window](../../apps/desktop/src/bridge/window.d.ts).

[window.d.ts](../../apps/desktop/src/bridge/window.d.ts) is the single place where the renderer extends `Window`. It combines the [chat and streaming](../../apps/desktop/src/bridge/chat.ts), [model](../../apps/desktop/src/bridge/models.ts), [provider](../../apps/desktop/src/bridge/providers.ts) and [receipt](../../apps/desktop/src/bridge/receipts.ts) interfaces. The chat interface includes [project](../../apps/desktop/src/bridge/projects.ts) and [Canvas](../../apps/desktop/src/bridge/canvas.ts) operations under `window.desktopChats`. Chat and projects use the same [attachment types](../../apps/desktop/src/bridge/attachments.ts).

Define request and response types in the relevant bridge module and import them with `import type`. Keep UI state such as unsaved Canvas drafts in its feature. Bridge types must be usable without importing React or sample records. Verify method names, argument order, error results and subscription cleanup against the preload script.

The [preload script](../../apps/desktop/electron/preload.cjs) implements the runtime bridge. [IPC tests](../../apps/desktop/tests/ipc.test.js) exercise it separately from the [simulated renderer bridge](../../apps/desktop/tests/desktop.tsx). The [package entry point](../../apps/desktop/package.json) starts [electron/main.cjs](../../apps/desktop/electron/main.cjs) in both modes. [dev.mjs](../../apps/desktop/dev.mjs) starts Vite and passes its port to Electron. The built preview loads `apps/desktop/out/index.html`. The [IPC handlers](../../apps/desktop/electron/ipc/) and [ChatGPT modules](../../apps/desktop/electron/auth/) run in the main process. Preserve caller validation and the [ChatGPT storage boundary](#chatgpt-sign-in-and-storage). FastAPI continues to own API key storage and SQLite.

## Automated dependency checks

From `apps/desktop`, run `npm.cmd run check:architecture` for a quick check. The same [tests](../../apps/desktop/tests/architecture.test.js) run with the desktop regression suite and before `npm.cmd run build`. A failure shows the importing file and its dependency, or the path around a cycle.

The [dependency checker](../../apps/desktop/tests/architecture.js) visits every module in `src/` and `electron/`, including files outside the main entry points.

- Keep local imports resolvable and free of cycles, including type-only imports. Keep Electron and renderer modules separate.
- Keep `electron/agent-harness/` independent of IPC, adapters and Codex. Adapters in `electron/agents/` receive verified inputs from IPC and cannot import IPC handlers.
- The renderer entry loads the app shell. The shell loads screens. Pass screen actions into features through props or callbacks.
- Keep `shared/` independent of features. It can use bridge declarations and global styles. Keep `bridge/` independent of UI modules and `documents/` independent of its callers.
- Features can reuse other features where appropriate. For example, project context reuses the chat attachment preview.

The check follows relative and root-relative literal imports, re-exports, CommonJS `require`, dynamic imports with literal paths and CSS `@import` rules. It skips package names, computed paths and Vite glob patterns. Extend the checker and its test cases if new path aliases or module-loading conventions are introduced.

### Resolving a failed check

Start with the first file in the reported path. For example, if a composer imports `ChatScreen` to open Canvas, pass the action down from the screen as a callback. If two modules import each other for a type, give the type a single owner and import it from both modules. The [group view](../../apps/desktop/src/finance/groups/groupView.ts) and [expense filters](../../apps/desktop/src/finance/expenses/expenseFilters.ts) show how to keep those definitions independent of the components.

For a missing file, check the path and filename casing against Git. Rerun `npm.cmd run check:architecture`, then use the [desktop checks](../setup.md#useful-checks) to verify behavior.

## Architecture cleanup

Steps A1–A11 are complete. Use the review checks below when changing these areas.

| Step | Scope | Review check |
|---|---|---|
| A1 · Complete | Record feature ownership and [coding conventions](../../AGENTS.md#desktop-architecture). | Check the links and distinguish current files from planned paths. |
| A2 · Complete | Group the picker, provider tabs, styles and `useChatModel` in `chat/models/`. Move `modelName` to `shared/` and model declarations to `bridge/`. | Check keyboard selection, provider previews, draft choices and receipt labels. Verify Finance no longer imports the chat picker. |
| A3 · Complete | Separate Settings navigation, provider cards, [profile](../../apps/desktop/src/settings/profile/ProfileSettings.tsx) and [appearance](../../apps/desktop/src/settings/appearance/AppearanceSettings.tsx). | Cancel a sign-in, ignore a late result and verify API key controls and animation previews still work independently. |
| A4 · Complete | Gather the remaining renderer bridge declarations by capability. | Type-check the renderer and test doubles. Verify the actual preload surface with the IPC tests. |
| A5 · Complete | Group the shell and navigation in `app/`. Extract shared dialog styles, controls and motion helpers separately. | Check workspace switching, animation preferences, dialog focus, Escape and layout at narrow widths. |
| A6 · Complete | Group chat controls, history and attachments. Extract reusable Markdown rendering and writers into `documents/`. | Check attachment previews, citations, Canvas preview and the contents of chat and reply exports in all three formats. |
| A7 · Complete | Group project controls and Canvas editing by feature. | Switch projects with unsaved edits. Verify context and draft isolation, save conflicts and insertion without sending. |
| A8 · Complete | Extract `ChatSession` and simplify `ChatScreen`. | Finish a reply while viewing Finance or Settings. Return to the right chat, verify one saved reply and check other drafts, retries and cancellation. |
| A9 · Complete | Organize Finance by workflow and isolate sample data. | Repeat the [Finance checks](../research/finance-review.md#step-720-verification), including offline entry, receipt scanning and report totals. |
| A10 · Complete | Group Electron files and update the package entry point, preload, built HTML and backend paths. | Check dev and built launches, local API startup and shutdown, IPC and encrypted session restoration with a temporary profile. |
| A11 · Complete | Automate dependency checks and verify the complete migration. | Detect circular imports, features importing screens and shared code importing features. Repeat the desktop workflows and review the final layout. |

For each code move, check the affected behavior before and after, update imports and documentation links, then run the [desktop regression suite and production build](../setup.md#useful-checks). Check affected interactions in the Windows app, especially focus, layout and navigation. Keep [existing bugs](../bugs/README.md#open) and new features in separate changes so each move can be reviewed and reverted independently.

### Migration verification

At [commit 1003813](https://github.com/jcred97/redstein-ai/commit/10038136ec3fb5dfbc224a8affa03d922e385344), all 338 desktop tests passed, including 12 architecture checks. All 67 backend tests passed. The production build succeeded with Vite’s warning about chunks larger than 500 kB.

| Workflow | What the final checks verified |
|---|---|
| Chat and Canvas | At 600 and 1100 pixels, background replies saved once, drafts survived navigation, and a simulated save conflict preserved Canvas edits. Inserting the edited text returned it to the composer for review. |
| Finance | At 610 and 1380 pixels, Tesseract read ₱224.00 from a synthetic receipt. A separate ₱225.25 entry raised Personal spending from ₱737.25 to ₱962.50. |
| Electron and FastAPI | Both development and built launches loaded the renderer, restored a synthetic encrypted account, used a temporary SQLite database and released the API port on exit. |

These checks used isolated profiles and synthetic data. Live ChatGPT sign-in and provider access remain separate checks.

## Step 1 — Protect conversation history

These regression checks cover three issues fixed in the desktop chat flow.

### Retrying a failed message can repeat the question

Fail a text-only request before any reply appears. Resend the restored question with the same model and verify that the transcript and provider request contain it once. In a linked chat, check that retrying with a different API model prompts you to select the original model. Reopen the chat and retry the last unanswered API question. Verify both cloud connections skip unanswered API questions in follow-ups and still check the latest saved turn ID when switching. Two intentional sends of identical text should remain distinct. Stop after text appears. Verify the fragment survives switching chats and disappears on restart.

### A delayed save can recreate a deleted chat

Delete a chat, then replay its initial save, completed reply and summary. Confirm the chat stays out of Recents and its messages and summaries stay deleted. A new chat with a fresh ID must still save successfully.

### The recorded model can differ from the requested model

Save a turn with one model and request a reply with another. Verify that FastAPI rejects the mismatch before contacting the provider. Older turns with no recorded model should still work. Repeated saves must preserve the original model and the original completed reply.

## Engineering sequence

Steps 1–7 are complete. Use the table to find the relevant regression checks and [run the desktop and backend suites](../setup.md#useful-checks). The [build order](../plan.md#build-order) tracks upcoming work. The [M1–M8 proposals](../plan.md#maintainability-and-performance) describe where to improve performance and readability as Ask Redstein grows.

| Step | Change | How to verify it |
|---|---|---|
| 2 | Add desktop regression tests using a simulated Electron bridge. | Cover retry, cancellation, background replies, reopening and independent drafts without live provider calls. |
| 3 | Extract the composer, transcript, Markdown reply and model-change notice from `ChatScreen.tsx`. | Render the same components in a full screen and a narrow panel. Check keyboard controls, citations and model notices. |
| 4 | Move sending, streaming, cancellation and reply saving into a chat session hook. Keep model preferences separate from each chat's draft. | Switch chats mid-reply and confirm that text, drafts and cancellation stay with the correct chat. |
| 5 | Move desktop SQL into a conversation repository and coordinate replies in a chat service. Keep FastAPI request validation in the routes and OpenAI communication in the provider client. | Run the existing API tests plus the Step 1 cases. Check streamed and standard replies against the same history. |
| 6 | Register the [chat](../../apps/desktop/electron/ipc/chat-handlers.cjs) and [provider](../../apps/desktop/electron/ipc/provider-handlers.cjs) handlers from [main.cjs](../../apps/desktop/electron/main.cjs). | Check sender validation, model caching, provider changes and cancellation through the existing preload bridge. |
| 7 | Replicate the [Phase 3 Finance workflows](../guides/finance.md) with labeled sample data. | Verify the [Step 7 milestones](../research/finance-review.md#step-7-milestones) with AI off. |
| 8.1 | Support [Ask Redstein](../design/ask-redstein.md) attachments, chat history, Canvas and exports. | Verify [bridge calls](../../apps/desktop/tests/ipc.test.js), [legacy chat access](../../apps/desktop/tests/chat-management.test.tsx), [export scope](../../apps/desktop/tests/export-chat.test.ts) and generated [Word](../../apps/desktop/tests/export-word.test.ts) and [PDF](../../apps/desktop/tests/export-pdf.test.ts) files. |

## Reuse across workspaces

Extend the [Chat and Coding workspace boundaries](#chat-and-coding-workspaces) to the future Finance panel. Use stable workspace and assistant IDs so renaming an assistant preserves its history. Enforce access in FastAPI for every operation, including history retrieval and export.

Reuse chat controls, streaming logic and history storage. Give each assistant its own session, instructions, permitted tools and workspace context.

## Finance records and reporting

The [planned Finance phases](../plan.md#product-phases) keep sample records separate from saved SQLite records. The Finance screen and both assistants should use one FastAPI reporting function that checks group access before returning totals or expense details.

Verify the workflow with RedTally unavailable. Use known local expenses to check that the screen and both assistants agree on the group, period, currency, total and underlying transactions. Test zero spending, unavailable reports and denied access separately.
