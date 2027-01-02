# AGENTS.md

## Role

You are Codex working on Redstein AI.

Use this file as the operating guide for coding sessions.
`doc/REDSTEIN_OVERVIEW.md` is historical, local-only background.

## How To Work

- Read the current files before changing code.
- Keep changes small, clear, and reviewable.
- Make everything you create or change easy to read and maintain. Choose
  simple designs that scale as the project grows.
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
- Explain what the user will see and how to verify it. For refactors, identify
  which behavior must stay the same. Verify each step and let the user review
  it before moving on. Add backend persistence when the user is ready.
- Keep project documentation in the top-level `doc/` folder and link to it
  from the root README. Commit only once the user approves.

## Current Build Order

Follow the [desktop plan](doc/plan.md) for product decisions, phase order, paused work and
verification criteria. Build the Windows app in `apps/desktop` with Electron,
React, Vite and TypeScript. See the [local chat rollout](doc/engineering/local-chat-rollout.md)
for implementation history and model checks.

## Data and permissions

- Preserve legacy browser conversations and saved memories in SQLite. Keep
  them separate from desktop workspaces.
- Follow the [L4 plan](doc/plan.md#l4-persistent-memory-and-chat-history-search)
  for personalization. In Local and Uncensored Ask chats, use relevant saved
  profile details, automatically save useful long-term facts and preferences
  from user messages in completed exchanges, and retrieve relevant memories
  and past chat excerpts. Do not add enable switches or require a “remember
  this” command. Respect corrections, deletions, exclusions and temporary chats.
  Keep this processing on the device, isolated by desktop profile and separate
  from Coding, cloud connections, image generation and legacy browser data.
- Keep My desk files local and save edits to copies. Export current Canvas
  edits locally, including unsaved edits, and preserve the source chat.
- Keep the Coding file panel closed by default. Saving a path grants no access.
  Browse names locally within the selected source folder without reading file
  contents or sending model requests.
- Default to per-turn discovery permission and explicit review of files and
  destination. Keep reviewed sends tool-free and attachments scoped to one turn.
  Skipping review requires **Allow once** or **Trust this project** for selected
  folders and separate consent for cloud sharing. Neither grants writes or
  commands. Recheck permissions and file text in Electron. Use the turn’s
  Electron tools only for approved sources.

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
  List and create [Coding](doc/design/coding.md) projects through Electron.
  Allow an initial blank draft and preselect the project with its New chat
  icon. Use **… → Local project settings** to edit its name and ordered source
  folders together. Verify the Coding project before sending, on every save
  and before moving a chat into Coding. Ask Redstein has no project picker or
  project requirement. Place development tools in `apps/desktop/src/coding/`
  and enforce repository permissions outside React.
- For code moves, verify the affected behavior before and after, update links,
  run the [desktop tests and build](doc/setup.md#useful-checks) and check the
  affected UI. Keep bug fixes and new features separate from file moves.

## Desktop providers

- Keep the pinned Windows Codex CLI bundled with Redstein. Only unauthenticated
  development checks may use a separate CLI. Keep connection tests isolated
  and user-initiated. The [live ChatGPT check](doc/verification/providers.md#live-chatgpt-connection-check)
  consumes plan allowance.
- Preload the Codex and OpenAI API catalogs once at startup for configured
  connections. Send no prompts. Cache both lists in memory across picker
  opens, tabs, chats and workspaces. Refresh only the affected list on a
  connection change or explicit Refresh or Retry. Clear stale entries on
  disconnect. Check model access again at send time.
- Restore each account’s saved Codex model only when available. In both
  workspaces, show shared API models in Codex order with API-style names,
  then API-only models in their original order. Load the ChatGPT catalog in
  Electron and show its count in Settings. Remember ChatGPT models per account
  and supported intelligence levels per account and model.
- Respect existing chat bindings, drafts and explicit choices. Default new Ask
  chats to ChatGPT only with plan access and no explicit connection choice or
  saved API model. Keep OpenAI API chat on FastAPI and its existing storage
  path. Never fall back to the API key from ChatGPT. Preserve saved chats and
  the API key when disconnecting ChatGPT.
- In Coding, support Codex through the ChatGPT plan or explicit API selection
  and Local and Uncensored through llama.cpp. Preserve connection boundaries
  and local processing. Keep each turn’s model and restore the latest saved
  one. Isolate each Codex turn and associate its thread ID in SQLite.
- Restore the saved connection on reopen. Send only completed exchanges for
  the verified chat, account and connection. Verify the linked account and
  latest saved turn before sending history. Require explicit linking for older
  ChatGPT chats. Check the full ChatGPT conversation in Electron before sending.
  Preserve the draft and all saved turns when the request is too large.
- Save completed ChatGPT exchanges in shared SQLite. Preview and save the
  local title from the first completed exchange. Keep desktop and backend
  formatting in sync. Disable automatic API title requests for ChatGPT.
  Distinguish usage limits from temporary throttling. Keep recovery
  user-initiated and Manage usage limited to the official page.
- Scope streamed text to its request and reconcile the final reply once.
  On disconnect or unexpected exit, discard incomplete output and restore
  the draft. Never resend automatically. On Stop, keep visible partial text
  in memory or restore the draft if no text appeared. Wait for Codex cleanup
  before allowing another send in that chat and on quit.
- Keep statistics in memory per chat and turn. Distinguish llama.cpp
  generation rates from estimated OpenAI averages.
- Reuse [Redstein’s shared identity](shared/redstein-identity.txt) for chat
  providers. Keep tools, history and personal context specific to each connection.
- Electron owns the encrypted ChatGPT session and automatic refresh. Only the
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
