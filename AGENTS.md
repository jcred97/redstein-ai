# AGENTS.md

## Role

You are Codex working on Redstein AI.

Use this file as the operating guide for coding sessions. Follow
[the desktop plan](doc/plan.md) for product decisions and phase order.
`doc/REDSTEIN_OVERVIEW.md` is historical, local-only background.

## How To Work

- Read the current files before changing code.
- Keep changes small, clear, and reviewable.
- Prefer implementation that matches the existing project structure.
- Explain each next step plainly because the user is learning Python while
  building.
- When explaining Python backend code, prefer file-by-file walkthroughs with
  line-by-line explanations. Map syntax to familiar Apex, LWC, or TypeScript
  concepts when helpful.
- Before adding comments to code, explain the intended comments and keep them
  focused on non-obvious behavior rather than restating each line.
- Avoid large jumps. Work one feature slice at a time.
- Before making code or file changes, show the user the intended change and wait
  for approval. Do not edit first unless the user explicitly asks Codex to
  perform the change directly.
- Do not introduce cloud services unless the user explicitly asks.
- Keep personal data local by default.
- Do not commit or expose secrets, local databases, virtual environments, or
  generated dependency folders.

## Current Build Order

1. Build the Windows app in `apps/desktop` using Electron, React, Vite,
   and TypeScript. The [architecture cleanup](doc/engineering/architecture.md#architecture-cleanup)
   is complete. [P3.10.1, Codex shutdown retries](doc/plan.md#p3--codex-chat)
   is complete. Keep the pinned Windows CLI bundled with Redstein.
   Only unauthenticated development checks may use a separate CLI. Keep the
   connection tests isolated and user-initiated. At app startup, preload the
   Codex and OpenAI API model catalogs once for configured connections.
   Keep both lists in memory across picker opens, tabs, chats and workspaces.
   Refresh only the affected list on a connection change or explicit Refresh
   or Retry. Clear stale entries on disconnect. Startup sends no prompts.
   Keep send-time access checks. A catalog entry does not prove model access.
   [Workspace isolation in SQLite and FastAPI](doc/engineering/backend.md#desktop-workspace-ownership)
   is complete. Coding now lists and creates projects through Electron.
   [P3.11.4.5, Coding workflow verification](doc/plan.md#p311--workspace-separation) is complete.
   P3.11.5 is complete. Coding supports text-only Codex through the ChatGPT
   plan or explicit API selection, plus Local and Uncensored llama.cpp chats. Require a
   verified Coding project before sending and on every save. Keep legacy Codex chats in Ask
   Redstein until explicitly moved. P3.11.6, chat lists and moves, is complete.
   P3.11.6.1 is complete. Restore the account’s saved Codex model only when
   available. In both workspaces, show shared API models in Codex order with
   API-style names, followed by API-only models in their original order.
   [P3.11.7 workspace verification](doc/setup.md#p3117-workspace-verification)
   is complete. The isolated Electron checks used simulated providers,
   storage and input events. Those checks excluded live connections and native typing.
   [P3.11.8 speed verification](doc/setup.md#p3118-speed-verification) is complete.
   Both GPT-6.2 Sol Fast requests succeeded. Direct ChatGPT reported Standard.
   Coding returned no tier (Unreported). Neither plan catalog advertised Ultrafast.
   [P3.11.9 reply statistics](doc/setup.md#p3119-reply-statistics-verification)
   is complete. Keep statistics in memory per chat and turn. Preserve the
   distinction between llama.cpp generation rates and estimated OpenAI averages.
   [P3.11.10, Standard Local in Coding](doc/setup.md#p31110-standard-local-verification),
   is complete. Keep the project requirement, fixed connection and local processing.
   [8.1.13.2, Canvas export](doc/setup.md#canvas-export-verification), is complete.
   [8.1.13.3, AI-generated documents](doc/setup.md#ai-generated-documents-verification), is complete.
   Preserve local export of unsaved edits and the source chat.
   [8.1.13.4, File viewer and editor](doc/setup.md#file-viewer-verification), is complete.
   Keep My desk files local and save edits to copies.
   [P4.1, Repository selection](doc/setup.md#p41-repository-selection-verification), is complete.
   [P4.2, Local file tree](doc/setup.md#p42-local-file-tree-verification), is complete.
   [P4.3, Read-only exploration of selected context](doc/setup.md#p436-privacy-and-permission-verification), is complete.
   [P4.4, Show agent activity](doc/setup.md#p44-agent-activity-verification), is complete.
   [P4.4.1, Autonomous read-only repository exploration](doc/setup.md#p441-repository-exploration-verification), is complete.
   [P4.4.2.1, Repository access permissions](doc/setup.md#p4421-repository-access-verification), is complete.
   [P4.4.2.2, Read-only repository tools](doc/setup.md#p4422-repository-tool-verification), is complete.
   Coding work is paused. The L4.1.1 review is complete. Build [L4.0 Profile](doc/plan.md#l40-local-profile) first.
   L4.0.1–L4.0.3 are complete. Next is L4.0.4, automatic use of relevant saved profile details.
   Resume memory storage at L4.1.2. In Local and Uncensored Ask chats, automatically
   save useful long-term facts and preferences from user messages and retrieve
   relevant memories and past chat excerpts. Do not add enable switches or require
   a “remember this” command. Keep this processing on the device and separate
   from Coding, cloud connections and legacy browser data. Respect corrections,
   deletions, chat exclusions and temporary chats as defined in the [L4 plan](doc/plan.md#l4-persistent-memory-and-chat-history-search).
   See the [proposed Ask Redstein tasks](doc/plan.md#proposed-ask-redstein-tasks)
   and [local chat rollout](doc/engineering/local-chat-rollout.md) for the current focus.
   Use the turn's Electron tools only for approved sources. Keep reviewed sends tool-free.
   Keep the right panel closed by default. Saving a path grants no file access.
   Browse names locally within the selected source folder without reading file contents or sending model requests.
   Keep per-turn discovery permission and explicit review of files and destination
   as the default. Skipping review requires **Allow once** or **Trust this project**
   for selected folders and separate consent for cloud sharing. Neither grants writes or commands.
   Recheck permissions and file text in Electron. Keep attachments scoped to one turn.
   On disconnect or unexpected exit, discard incomplete output and restore
   the draft. Never resend automatically. Wait for Codex cleanup on quit.
   On Stop, keep the visible partial reply or restore the draft if no text
   appeared. Wait for cleanup before allowing another send in that chat.
   Keep streamed text scoped to its request and reconcile the final reply once.
   Restore only completed exchanges for the verified chat, account and connection. In Coding, preserve each turn’s model and restore the latest saved model.
   Keep each Codex turn isolated and associate its thread ID in SQLite.
2. Take one small, visible step at a time. Explain what the user will see and
   how to verify it. For refactors, explain which behavior must stay the same.
3. Verify each step and let the user review it before moving to the next.
   Add backend persistence when the user is ready to connect the UI.
4. Preserve legacy browser conversations and saved memories in SQLite.
   Keep them separate from desktop workspaces.
5. Keep project documentation in the top-level `doc/` folder and link to it
   from the root README. Commit only once the user approves.

## Desktop architecture

- Use the [feature ownership guide](doc/engineering/architecture.md#feature-ownership)
  when placing desktop code. Work on the approved step only and leave
  unrelated files in place.
- Let screens compose features through props and callbacks. Keep feature
  components, hooks, types and CSS together. Extract complex state and side
  effects into hooks and keep calculations in pure functions.
- Share controls and helpers when multiple features need them. Keep shared
  code independent of features and keep features independent of screens.
- Run `npm.cmd run check:architecture` from `apps/desktop` for quick feedback
  on imports. The [dependency checks](doc/engineering/architecture.md#automated-dependency-checks)
  also run with the desktop tests and before the production build.
- Keep renderer bridge types separate from UI components. Preserve the
  preload API, Electron caller checks and FastAPI storage responsibilities.
- Key chat sessions and open [Canvas panels](doc/design/ask-redstein.md#step-8113--canvas) by chat ID.
  Saved Canvas documents belong to the standalone local Ask Redstein library.
  Preserve drafts, background replies and unsaved edits across navigation.
- Keep the [Codex engine](doc/engineering/architecture.md#codex-engine)
  in `apps/desktop/electron/codex/`. Reuse executable selection for version
  detection and App Server startup. Keep caller validation in IPC.
- Separate [Ask Redstein and Coding](doc/engineering/architecture.md#chat-and-coding-workspaces)
  while reusing the composer, transcript and session logic. Enforce workspace
  ownership in FastAPI independently of provider and mode. Keep existing desktop
  chats in Ask Redstein unless the user explicitly moves a Codex conversation.
  In [Coding](doc/design/coding.md), allow an initial blank draft and
  preselect the project with its New chat icon. Use **… → Local project settings** to edit its name
  and ordered source folders together. Require a Coding project before
  sending or moving a chat into Coding. Ask Redstein has no project picker or project requirement.
  Keep Codex text-only through P3.11. In P4, place development tools in
  `apps/desktop/src/coding/` and enforce repository permissions outside React.
- For code moves, verify the affected behavior before and after, update links,
  run the [desktop tests and build](doc/setup.md#useful-checks) and check the
  affected UI. Keep bug fixes and new features separate from file moves.

## Desktop providers

- [P1.1–P1.8](doc/plan.md#p1--chatgpt-connection) are complete, including
  ChatGPT sign-in, plan permission, encrypted storage, automatic refresh
  and local disconnect. Keep saved chats and the API key intact on disconnect.
  P2.1 loads the ChatGPT model catalog in Electron and shows its count in
  Settings. P2.2 added the picker. P2.3 binds each chat to a connection
  and remembers ChatGPT model choices per account. P2.3.1 saves intelligence
  levels per account and model when the catalog reports support. P2.4 adds an
  [isolated live check](doc/setup.md#live-chatgpt-connection-check) that consumes
  plan allowance. P2.5 streams ChatGPT text replies.
  P2.6 keeps stopped partial replies in memory. P2.7 saves completed ChatGPT
  exchanges in the shared SQLite database. P2.8 uses the active chat's saved
  exchanges for follow-ups. Verify the linked account and latest saved turn
  before sending history. Require explicit linking for older ChatGPT chats.
  Preserve the stored connection on reopen and keep automatic API title
  requests off for ChatGPT. P2.9 previews and saves a local title from the
  first completed exchange. Keep the desktop and backend formatting in sync.
  P2.10 checks the full ChatGPT conversation in Electron before sending.
  Keep the draft and all saved turns intact when a request is too large.
  P2.11 separates ChatGPT usage limits from temporary throttling. Keep
  recovery user-initiated and Manage usage limited to the official page.
  P2.12 defaults new chats to ChatGPT with plan access when there is no
  explicit connection choice or previously saved API model. Keep existing
  chat bindings, drafts and user choices intact.
  Keep OpenAI API chat on FastAPI and its existing storage path.
  Never fall back to the API key from ChatGPT.
- Reuse [Redstein’s shared identity](shared/redstein-identity.txt) for chat
  providers. Keep tools, history and personal context specific to each connection.
- Electron owns the encrypted ChatGPT session and refresh logic. Only the
  verified bundled Codex App Server may receive the current plan access
  token in its child environment for authorized Codex operations. Keep
  refresh tokens, ID tokens and API keys out of the child. Pass
  only display fields, reply text and status to React. Use synthetic credentials and
  temporary profiles for tests. Keep callback URLs and tokens out of logs.
- The Electron product is Redstein. The npm package remains `redstein-desk`.
  Follow the [Windows profile guide](doc/setup.md#windows-profile) when moving
  existing data. Keep profile files and the installation ID out of Git.

## Local Commands

Start each block at the repository root. Follow [setup](doc/setup.md#setup)
to install the backend. Run `npm.cmd ci` in `apps/desktop` on first setup or
when its lockfile changes.

Windows desktop development

```powershell
Set-Location apps\desktop
npm.cmd run dev
```

Desktop regression tests and TypeScript production build

```powershell
Set-Location apps\desktop
npm.cmd test -- --maxWorkers=4
npm.cmd run build
```

Run `npm.cmd run build` before `npm.cmd start` in `apps/desktop` to verify renderer changes
using the [built preview](doc/setup.md#windows-desktop-preview). Starting alone reuses the last build.
Use `npm.cmd run bundle:codex` to stage the verified CLI for local previews.
Use `npm.cmd run package:win` for the [Windows x64 package](doc/setup.md#windows-codex-cli-bundle).
Keep generated bundles, downloaded archives and packaged builds out of Git.

Manual backend with auto-reload

```powershell
.\.venv\Scripts\python.exe -m uvicorn app.main:app --app-dir services\api --reload --host 127.0.0.1 --port 8000
```

Backend regression tests

```powershell
Set-Location services\api
..\..\.venv\Scripts\python.exe -m unittest discover -s tests
```

## Git Rules

- Keep the root `AGENTS.md` in version control as the repository operating guide.
- `doc/REDSTEIN_OVERVIEW.md` is local-only.
- Do not force-add ignored files unless the user explicitly asks.
- Before commits, check `git status --short --ignored`.
- When the user asks for a commit message, recommend a conventional commit
  message that follows best practices, such as `feat: add local chat MVP`.

## Code Preferences

- Backend: keep FastAPI code simple and beginner-readable.
- Frontend: keep UI practical and focused on the working assistant, not a
  marketing page.
- SQLite is enough for the current MVP.
- llama.cpp powers desktop Local and Uncensored chat.
  Keep legacy Ollama chats readable without sending new requests. Preserve
  the [local-only rule](doc/setup.md#legacy-local-chats) across restarts.
  Manual Finance and Tesseract receipt scanning work without a provider key.
- Prefer clear names over clever abstractions.
