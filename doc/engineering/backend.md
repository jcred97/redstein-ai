# FastAPI and local storage

The desktop app uses FastAPI to store data in a local SQLite database. Each [Windows preview package](../setup.md#windows-python-bundle) has its own database. See [desktop architecture](architecture.md) for the Electron integration and [setup](../setup.md#manual-api-startup) to start the development API manually.

## Why Redstein keeps Python

The backend review kept Python, FastAPI and SQLite. Electron already calls llama.cpp directly for desktop text generation. Bundling Python addresses Windows setup while preserving workspace ownership, local-only locks, account checks, legacy memories and the existing migration history.

Three findings informed the decision.

- **Storage latency.** A FastAPI TestClient run used 30 synthetic ten-turn conversations after two warm-ups. Median times were 1.26 ms across 300 saves and 1.25 ms across 30 reopens. The test used in-memory SQLite and excluded disk access, network transport and inference. It did not compare end-to-end performance with TypeScript.
- **Upgrade compatibility.** The existing Python configuration upgraded a synthetic version 11 database with a project-linked chat to version 14. Replaying the same SQL with Electron's Node 24.19.0 SQLite defaults hit a foreign key constraint when [migration 12](../../services/api/app/db/session.py) rebuilt the project table. [Node enables foreign key enforcement by default](https://nodejs.org/download/release/v24.19.0/docs/api/sqlite.html). Matching the original setting reproduced the successful upgrade. Any future port must test upgrades with linked records.
- **Shared types.** The reviewed OpenAPI schema had 58 operations across 39 paths and no explicit success response shapes. A possible first improvement is to declare [response models](https://fastapi.tiangolo.com/tutorial/response-model/) for Canvas and [generate TypeScript types](https://fastapi.tiangolo.com/advanced/generate-clients/) for the HTTP boundary. Keep Electron caller validation and streamed reply parsing separate.

## Chat list query experiment

[M1](../plan.md#maintainability-and-performance) added `messages_by_conversation` on `messages(conversation_id)`. [`list_chats`](../../services/api/app/db/conversation_repository.py) looks up the latest eligible user message for each llama.cpp or Codex chat. SQLite can now start at the end of that chat's index entries and work backward. The message `id` is an `INTEGER PRIMARY KEY`, so SQLite already stores it as the row ID in each index entry.

The single column also helps when opening a chat and loading attachment metadata for both questions and replies. An index limited to user messages left that lookup scanning the whole table. The chat list still sorts by last update and then conversation ID, newest first.

### M1 on-disk verification

The Windows check used bundled Python 3.14.11 and SQLite 3.50.4. Each temporary database held 1,000 synthetic chats with ten exchanges each, split evenly between Ask Redstein and Coding. The data included llama.cpp model switches, Codex, ChatGPT, OpenAI API and legacy Ollama chats.

| Database | Ask Redstein list | Coding list | File size |
|---|---:|---:|---:|
| Version 14 without the index | 119.70 ms | 292.18 ms | 4,096 KiB |
| Same database after startup added the index | 4.36 ms | 5.02 ms | 4,296 KiB |
| Fresh database with the index | 4.33 ms | 5.05 ms | 4,324 KiB |

Each round timed five `list_chats` calls per workspace after a warm-up, opening a connection for each call. The table shows the median of five round medians. These measurements exclude HTTP, rendering and inference. Both indexed cases replaced `SCAN messages` with `SEARCH messages USING INDEX messages_by_conversation`. Every summary and its position matched across runs and restarts.

Inserting the full sample in one transaction took a median 61.69 ms without the index and 72.89 ms with it. Startup took 11.96 ms to open and index the populated database. Subsequent initialization took 0.70 ms. Separate interruption checks on versions 11, 13 and 14 confirmed that an interrupted index build rolled back and a retry preserved the existing records.

The [chat list regression tests](../../services/api/tests/test_chat_list.py) inspect the actual query plan and compare both workspaces before and after startup. They check the lookup strategy without setting a machine-specific time limit.

### Earlier in-memory comparison

At `49e7a9f`, a temporary index on `messages(conversation_id, role, id DESC)` let SQLite look up messages by conversation and role.

| Synthetic local chats | Median without the index | Median with the three-column index |
|---:|---:|---:|
| 100 | 6.73 ms | 0.62 ms |
| 500 | 106.86 ms | 2.92 ms |
| 1,000 | 448.75 ms | 6.73 ms |

The test called `list_chats` directly with Python 3.14.4 and SQLite 3.50.4 in memory. Each chat contained ten completed exchanges with alternating local models. Each median covers five timed calls after a warm-up. Both configurations returned identical chat summaries in the same order. The timings exclude disk access, HTTP, UI rendering and model inference.

## Request boundaries

[FastAPI startup](../../services/api/app/main.py) registers the routes and initializes SQLite. The desktop connects through [Electron’s API client](../../apps/desktop/electron/ipc/api-client.cjs) on the local machine.

| Route | Responsibility |
|---|---|
| [`/api/health`](../../services/api/app/main.py) | Confirm the API responds locally. This check makes no provider request. |
| [`/api/desktop/chats`](../../services/api/app/api/desktop_chats.py) | List and manage chats, save turns, fetch attached images, branch a conversation and request a title. |
| [`/api/ask`](../../services/api/app/api/ask.py) | Validate a desktop question, model and reasoning effort. Return a complete reply or a stream of newline-delimited JSON events. |
| [`/api/desktop/canvas/documents`](../../services/api/app/api/desktop_canvas.py) | Save, reopen and delete standalone Ask Redstein documents. |
| [`/api/desktop/projects`](../../services/api/app/api/desktop_projects.py) | Manage Coding projects and retain access to legacy project context and documents. |
| [`/api/providers/openai`](../../services/api/app/api/providers.py) | Connect or disconnect a key, report connection status, list models and handle optional OpenAI receipt scans. |
| [`/api/chat`](../../services/api/app/api/chat.py) and [`/api/memory`](../../services/api/app/api/memory.py) | Legacy APIs for local chat and saved memories. The browser client and its launcher have been removed. Chat requires a separately configured llama.cpp server. Legacy conversations retain a null `desktop_id` and stay separate from desktop chats. |

### Desktop workspace ownership

The chat and project routes accept a `workspace` query parameter. It defaults to `chat` (Ask Redstein). Use `?workspace=coding` for Coding. Unknown values return HTTP 422. Lists show only the requested workspace. Looking up a chat or project owned by the other workspace returns HTTP 404. A chat can join only a project in its own workspace.

The **API** connection under **Codex** uses a [local FastAPI route](../../services/api/app/api/codex_api.py). Electron requests a one-use authorization for a Coding chat, project, previous turn and model. The grant expires after two minutes and Electron revokes unused grants when the operation ends. FastAPI rechecks the project, history and key before forwarding text to the Responses API. The saved API key stays in FastAPI. Completed API turns use the `codex-api` save route and retain Codex thread IDs without a ChatGPT account binding.

Coding accepts Codex turns and local-only turns from either llama.cpp category. Before the first send, Electron checks `GET /api/desktop/chats/{chat_id}/route?workspace=coding&project_id={project_id}`. For follow-ups it verifies the project returned with the saved chat. Every Coding turn save requires `projectId` in the request body. Missing or mismatched assignments return HTTP 409. Missing or foreign projects return HTTP 404. A Coding project containing chats, including archived chats, cannot be deleted.

The Coding project menu uses `PATCH /api/desktop/projects/{project_id}/organization?workspace=coding` to change either the pin or the section. A null section ungroups a project. `POST /api/desktop/projects/{project_id}/archive-chats?workspace=coding` archives only that project's unarchived Coding chats and returns the affected IDs. Both operations verify project ownership inside a write transaction.

The repository settings use `GET` and `PUT /api/desktop/projects/{project_id}/repository?workspace=coding`. Both require explicit Coding scope and verify ownership inside the transaction. PUT saves the project name, ordered `paths` array and optional [logo](#coding-project-storage) together. An empty array unlinks all folders. Position zero is primary. Startup migrates a previously selected single path to position zero. Paths stay out of project lists, context and chat history. Deleting a project removes the settings. No route opens the folders.

The Ask Redstein desktop UI starts new chats without a project and loads existing chats in one history, including older Codex chats. Legacy project assignments remain in SQLite. The [sidebar](architecture.md#projects-canvas-and-downloads) filters chat summaries locally without fetching the projects or their context.

Each local-only lock belongs to its workspace before the first reply creates a conversation. Coding verifies project ownership on local sends. Uncensored chat requires a local-only lock. Legacy Ollama bindings remain readable but cannot accept new turns.

Coding follow-ups keep the original Codex connection or stay local across both llama.cpp categories. Users can [switch models](../design/coding.md#model-switching-in-coding) within that connection. Each saved turn retains its model, and reopening a chat restores the model from the latest saved turn.

`POST /api/desktop/chats/{chat_id}/move-to-coding` accepts a destination `projectId`. Inside one SQLite write transaction, the repository verifies the source is an Ask Redstein Codex chat and the destination belongs to Coding, then updates the two ownership fields on the same row. Message and thread records, account, model, pin and archive state stay intact. A rejected move leaves the conversation unchanged.

`POST /api/ask` is limited to Ask Redstein. Requesting Coding in the query or JSON body returns HTTP 404 before a provider call. The history, attachment and summary lookups for this route use only Ask Redstein conversations.

## What happens when you send a desktop message

**ChatGPT** streams through Electron. Once the reply completes, Electron sends both messages to `PUT /api/desktop/chats/{chat_id}/turns/{turn_id}/chatgpt`. The dedicated route prevents an older backend from treating a ChatGPT turn as an API turn. The repository saves both messages in one transaction and creates a title from the first saved question without calling a model. Match the desktop preview by collapsing whitespace and limiting the title to 60 Unicode code points, including the ellipsis when shortened. Prefer a word boundary. Later saves keep the existing title.

For direct ChatGPT image questions, the same transaction stores the prepared PNG or JPEG images on the user message in `desktop_attachments`. A save retry must match the original images in order, name, format and bytes. History returns names, types and sizes. The desktop fetches image bytes separately through `images/{position}` for display. Follow-ups use only the text of earlier turns.

The first completed turn links the chat to the opaque UUID in `accountKey`. For a follow-up, Electron reads the chat from `GET /api/desktop/chats/{chat_id}` and includes the latest saved turn ID as `previousTurnId` on the next save. SQLite checks the account and latest turn under the same write lock as the insert. A stale append or account mismatch returns HTTP 409. Retrying the same completed turn with the same account and content does not add a duplicate.

Older ChatGPT chats load with `accountKey: null`. After user confirmation, Electron calls `POST /api/desktop/chats/{chat_id}/bind-chatgpt` with `accountKey` and `previousTurnId`. Binding checks the last turn and cannot replace an existing account. Chat lists omit the key. A chat that switches to API retains its account key for verification on subsequent requests and saves.

**Direct OpenAI API chat in Ask Redstein** follows these steps.

1. **Check and save the question.** Electron calls `PUT /api/desktop/chats/{chat_id}/turns/{turn_id}`. The [conversation repository](../../services/api/app/db/conversation_repository.py) checks that the new question fits with the required history before storing text and file bytes separately. A branch copies only completed exchanges before the selected turn and their files, then saves the new question with the selected files. If the check fails, the API returns HTTP 400 and leaves the chat unchanged.
2. **Load the turn.** The desktop sends both IDs to `POST /api/ask`. FastAPI checks the question and recorded model against the saved turn. It loads earlier completed exchanges as text and retrieves attachments only for the requested turn.
3. **Prepare the reply.** Complete and streamed replies share a [64,000-character context budget](../../services/api/app/ai/chat_context.py) for conversation text, including 16 characters per message. A first question can use 63,984 characters. The [chat service](../../services/api/app/services/chat_service.py) keeps the latest exchange intact and fits a cached or new summary of older turns into the remaining space. If the question and required history cannot fit, FastAPI returns HTTP 400 before contacting the provider. The original messages stay in SQLite.
4. **Save the completed reply.** [Electron](architecture.md#m3-reply-saving) sends the verified reply to the same turn URL. An empty reply saves just the question. The first nonblank reply is final. A second save with the same content is safe. A different reply, including a shorter prefix or longer extension, returns HTTP 409.

The [conversation repository](../../services/api/app/db/conversation_repository.py) pairs each question and answer by conversation and turn ID. Context limits, follow-ups, summaries and branches all use those pairs. Unanswered questions stay visible in their original chat. The latest saved turn ID still matters for checking a connection switch, even if that turn has no answer.

M3 leaves existing messages and attachments intact. Earlier versions saved some partial replies as ordinary assistant messages. SQLite has no completion marker for those rows, so existing nonblank replies still count as answers. No database migration is required.

Deleting a chat removes its messages, Codex thread references, attachment copies and summaries. SQLite retains the ID and workspace in `deleted_desktop_chats`. In that workspace, repeated deletion succeeds and delayed turn saves return HTTP 410. The other workspace receives HTTP 404. A late summary cannot recreate the deleted history.

### Generated image replies

The [OpenAI image endpoint](../../services/api/app/api/desktop_images.py) handles `POST /api/desktop/chats/{chat_id}/generate-image` for unlinked Ask Redstein API chats. It checks the chat and previous turn before and after the request. The [image client](../../services/api/app/ai/openai_images.py) sends the current prompt with the configured API key. Electron retains the PNG until the matching completed exchange is saved through `PUT /api/desktop/chats/{chat_id}/turns/{turn_id}`. The API image limit is 6 MiB for a 1024 by 1024 RGB or RGBA PNG. Failed saves can retry without another generation request.

The [local save route](../../services/api/app/api/desktop_chats.py) accepts an optional base64 `replyImage` on `PUT /api/desktop/chats/{chat_id}/turns/{turn_id}/llama-cpp` in Ask Redstein. FastAPI validates RGB or RGBA PNGs at 512 × 512 (SD 1.5, up to 2 MiB decoded) or 1024 × 1024 (SDXL Base 1.0, up to 6 MiB decoded). The [repository](../../services/api/app/db/conversation_repository.py) stores the original bytes in `desktop_attachments` at position zero on the assistant message in the same transaction as the exchange. No schema migration is required. A repeat save must match the original bytes. A changed or omitted image on an existing image turn returns HTTP 409.

**Folder only** uses `replyImageRef` in place of `replyImage`. [Electron](../../apps/desktop/electron/local-models/image-reference.cjs) encrypts the chat ID, turn ID, file path and PNG digest using Windows secure storage. FastAPI accepts a base64 reference of 32 bytes to 32 KiB after decoding and stores it as `application/x-redstein-image-reference` in the same attachment table. Only local Ask Redstein turns support references. FastAPI never opens a file from a reference.

History returns the flag `replyImage: true`. The desktop fetches `image` or `imageRef` separately through `GET /api/desktop/chats/{chat_id}/turns/{turn_id}/image`. Electron checks the reference against the requested chat and turn, validates the original file and returns the PNG to the renderer. Coding and missing attachments return HTTP 404. The plural `images/{position}` route still serves question attachments. Deletion removes the assistant attachment with its chat and leaves external files intact. [Workspace tests](../../services/api/tests/test_conversation_workspaces.py) cover validation, isolation and retries.

## SQLite ownership and migrations

[Configuration](../../services/api/app/core/config.py) resolves `data/sqlite/redstein.db` relative to the source or package root. [Database startup](../../services/api/app/db/session.py) applies migrations in order inside a transaction. The current `PRAGMA user_version` is **15**.

| Version | Changes |
|---|---|
| 1–4 | Desktop chat and turn IDs on `conversations` and `messages`, pending titles, per-turn model, pin, archive and manual title state. |
| 5 | `desktop_projects` and optional `conversations.project_id`. |
| 6 | Project instructions and reusable files in `desktop_project_files`. |
| 7 | `desktop_documents` with project ID, title, Markdown content, update time and version. |
| 8 | `messages.desktop_context_checked` records which questions were checked against filtered history before saving. Older rows default to zero and use the original history for the budget check. |
| 9 | Adds `desktop_provider`, `desktop_connection` and `desktop_mode` to `conversations` and optional `desktop_effort` to `messages`. Existing desktop chats become `openai` / `openai-api` / `chat`. Browser conversations retain their existing behavior. |
| 10 | Adds nullable `conversations.desktop_account_key`. Existing chats remain unlinked. Only ChatGPT chats use this local account identifier. |
| 11 | Records the connection on user messages in `messages.turn_connection`. Creates `desktop_local_only` and marks existing Uncensored chats as local only. |
| 12 | Adds `conversations.desktop_workspace` and `desktop_projects.workspace`. Existing desktop chats and projects belong to `chat`. Browser rows retain a null workspace. Project names are unique within each workspace. |
| 13 | Adds `deleted_desktop_chats.workspace`. Existing deletion markers belong to `chat`. |
| 14 | Adds `desktop_local_only.workspace`. Existing locks belong to `chat`. |
| 15 | Adds `desktop_profiles` with one row per local profile ID and eight editable fields. |

Startup creates the [chat list index](#chat-list-query-experiment) if it is missing, inside the same transaction as the migrations. This applies to fresh and existing databases without changing the schema version or the unique `desktop_turn_role` index.

Startup also ensures `desktop_canvas_documents`, `memories`, `provider_credentials`, `desktop_attachments`, `desktop_chat_summaries`, `desktop_repositories`, `coding_project_organization`, `coding_repository_trust` and `desktop_codex_threads` exist. These tables are created independently of the numbered migrations.

The provider key is encrypted with Fernet using `PROVIDER_ENCRYPTION_KEY`. Connection status exposes only the stored suffix. Chat text, documents and file bytes are ordinary SQLite data. Keep the database, local environment file and exported personal documents out of Git.

### Local profile and memory ownership

**L4.0.2 · Implemented.** Starting with L4.0.3, navigation requests the saved profile at startup and keeps only the display name in app state. On the first profile request, [Electron](../../apps/desktop/electron/ipc/profile-handlers.cjs) reads or creates a random UUID in `desktop-profile-id` under the Windows Redstein profile directory. Keep this file with the profile. Losing it disconnects the profile from its saved row. The ID is independent of ChatGPT sign-in. Electron supplies it in the `X-Redstein-Profile` header for [GET and PUT /api/desktop/profile](../../services/api/app/api/desktop_profile.py). The [repository](../../services/api/app/db/profile_repository.py) reads and updates the row in `desktop_profiles` whose `profile_id` matches that UUID. Saving a profile makes no model request. Profile fields are stored as plain text in the local database.

**L4.0.4 · Implemented.** Automatically supply relevant saved profile fields for Local and Uncensored Ask Redstein replies. Verify the current desktop profile, Ask workspace (`chat`), llama.cpp request and local-only lock. Coding can also hold a local-only lock. Apply these checks to [automatic memory creation and recall](architecture.md#personalization-across-local-models) as L4 rolls out. Exclude Coding, cloud and temporary chats.

**L4.1.2 · Planned.** Store automatically created memories separately from profile fields and the legacy browser `memories` table. FastAPI scopes every memory operation and past chat lookup to the current profile and local Ask workspace. Track source turns to prevent duplicate memories on retries. Keep fields such as preferred name in Profile so a memory cannot override a profile edit.

**Later L4 checks.** Support viewing, editing, deleting and clearing memories without rewriting transcripts. Keep corrected or deleted facts from reappearing automatically through older turns. Omit excluded chats from new memory creation and past chat recall. Remove deleted turns from recall indexes. Keep database access in FastAPI.

Verify fresh and upgraded databases with two synthetic profiles. Check that restarting preserves edits, neither profile can read or change the other's data, and legacy rows remain untouched. Inspect first sends and follow-ups with and without relevant context. Check temporary chats, excluded sources, cloud requests and a Coding chat with a local-only lock.

### Coding project storage

The [project repository](../../services/api/app/db/project_repository.py) uses the project ID to connect four tables in `data/sqlite/redstein.db`.

| Table | Fields used by Coding |
| --- | --- |
| `desktop_projects` | `id`, `workspace`, `name` and the case-insensitive `name_key` |
| `desktop_repositories` | One `path` per `project_id` and `position`, starting at zero |
| `coding_project_organization` | `pinned`, `section` and nullable `logo` for each configured `project_id` |
| `coding_repository_trust` | One optional permission per Coding project with approved paths, folder identities, connection and account identifier |

FastAPI verifies Coding ownership and saved paths before storing [project trust](../design/coding.md#repository-access-permissions). A source list change or project deletion removes the permission in the same transaction. The OpenAI API identifier is a fingerprint of the encrypted credential. Saving the key again changes that identifier. One-turn permissions and discovered file contents stay out of the trust table.

The [logo picker](../../apps/desktop/src/coding/CodingLogo.tsx) maps a text identifier such as `icon:heart:blue` to an SVG and color, or `emoji:rocket` to 🚀. An absent organization row or SQL `NULL` displays the default globe. Startup adds the nullable column to existing organization tables.

Omitting `logo` from a settings PUT preserves the saved choice. **Clear** followed by **Save** sends `"logo": null` and leaves the pin and section intact. Project lists and settings responses omit `logo` for the default globe.

## Projects and Canvas

**Ask Redstein library.** The [Canvas routes](../../services/api/app/api/desktop_canvas.py) accept the default `chat` workspace and reject `workspace=coding` with HTTP 422. The [Canvas repository](../../services/api/app/db/canvas_repository.py) stores documents in `desktop_canvas_documents` without a chat or project foreign key. A user can save a document before sending a message and reopen it from another Ask Redstein chat. Deleting or moving the original conversation leaves the document in this library.

| Request under `/api/desktop/canvas/documents` | Result |
|---|---|
| `GET` | List IDs, titles, update times and versions, most recently updated first. |
| `POST` | Create a document from a trimmed title of 1–100 characters and content of up to 200,000 characters. The initial version is 1. |
| `GET /{document_id}` | Return the document including its content. |
| `PATCH /{document_id}` | Submit the title, content and current version in the body. A successful update increments the version. |
| `DELETE /{document_id}?version={version}` | Delete the document only if the supplied version is current. |

Updates and deletions check the version inside the write transaction. A stale version returns HTTP 409. A missing document returns HTTP 404. The [editor](architecture.md#projects-canvas-and-downloads) keeps unsaved changes local to each chat, so two editors can hold different versions of the same saved document.

**Legacy project documents.** Startup leaves existing `desktop_documents` rows in place. The [project repository](../../services/api/app/db/project_repository.py) still serves them under `/api/desktop/projects/{project_id}/documents` and checks project ownership. The two libraries have separate IDs and lookups. Deleting a legacy Ask Redstein project removes its instructions, reusable files and project documents. Its conversations and copies of files already sent survive without a project assignment.

The [Canvas API tests](../../services/api/tests/test_desktop_canvas.py) check startup with existing documents, separation between libraries, rejected Coding requests, version conflicts and saving without creating a chat or project.

Before adding the Finance assistant, extend workspace checks to assistant IDs. See the [migration](../../services/api/tests/test_workspace_migration.py), [conversation ownership](../../services/api/tests/test_conversation_workspaces.py) and [project ownership](../../services/api/tests/test_desktop_projects.py) tests and [verification commands](../setup.md#useful-checks).
