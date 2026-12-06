# Redstein Desk — conversation and Windows build handoff

6 December 2026 · Target repository: `F:\Software Development\redstein-ai`

## Windows UI progress

On 6 December 2026, the user reviewed and approved the first native Windows
window in `apps/desktop`. It shows the Redstein header, cream background, and
underlined **My desk** heading. The TypeScript check and Vite build passed, and
the Electron window launched successfully. [Run the preview](setup.md#windows-desktop-preview)

The next proposed review is a folder-shaped card labeled **Portfolio website**
beneath the heading. Its shape, size, and spacing are the scope of that review.
The user approved the window and asked for documentation before deciding on
the card. Folder selection, note saving, Explorer integration, and shortcut
launch are later parts of the milestone.

## Decisions and repository history

- **One repository.** The Windows client started fresh in `apps/desktop`,
  alongside the existing Next.js chat in `apps/web` and the FastAPI service
  in `services/api`. The existing SQLite database holds memories and
  conversations. The desktop preview runs independently of those services.
- **Windows UI first.** The user chose to review one visible change at a time
  before connecting persistence. React renders the desk, Vite bundles it,
  and Electron opens the built page from disk. This approach also follows the
  Redsteinly desktop precedent. Next.js remains in use for the existing web app.
- **First checkpoint.** The preview, its build and launch instructions, and
  the design reference were pushed to `main`. Project guides now live in
  `doc/`, with a linked index in the root README. [Preview commit 9cc3a5e](https://github.com/jcred97/redstein-ai/commit/9cc3a5e)
- **Repository rules after the checkpoint.** The root `.sf/` directory is
  ignored. A repository exception makes the root `AGENTS.md` eligible for
  version control so the working instructions can travel with the project.
  Those two changes were pending commit at this handoff. The product overview
  in `doc/REDSTEIN_OVERVIEW.md` stays local.

![Approved Redstein My desk concept, showing a portfolio project folder and pinned note on the left, drop tray on the right, daily tools below, and Ask Redstein in the header.](redstein-desk-reference.png)

## First Windows milestone

**The day-to-day test:** Open Redstein from a Windows shortcut, choose the portfolio project, write a next step, and quit. Open Redstein again tomorrow. The same project and the exact note should be waiting on the desk without starting a terminal or asking the assistant.

| Part | First-build behavior |
|---|---|
| Home screen | Open directly to **My desk**. Follow the reference’s cream paper, charcoal text, dark red accents, folder-shaped project card, and pinned note. Give the note enough space to read and edit. |
| Project selection | Choose a real project folder and show its display name. Remember the last selected project. Keep notes associated with their project when switching. |
| Next step | Let the user edit and save the note on the project card. Show whether the save succeeded. “Fix the mobile layout on Certifications” is example content from the sketch. |
| Resume project | The proposed Windows action opens the selected folder in Explorer. On the desk, the user can already see the saved next step. |
| Persistence | Use the existing FastAPI/SQLite backend for project records and next steps. Preserve existing memories and conversations when introducing the new records. The desk should work with Ollama stopped. |

**Acceptance check before expanding the app:** Save different next steps for two projects, switch between them, quit the app completely, and reopen it from its shortcut. Confirm the last active project returns, each note is intact, and a saved note is still available with the AI model stopped.

## The rest of the approved concept

“Redstein Desk v0.1” was the proposed release name. The sketch describes a broader product direction than the first implementation milestone.

- **Drop tray.** Capture a file, screenshot, link, or text note and attach it to a project. The proposed file behavior is to copy it into app-managed storage so moving the original does not break the attachment.
- **Daily tools.** Open RedTally for finances and Redsteinly for meetings. Add the snippet library when saved code and fixes can be browsed. The pictured **Review in RedTally** action needs a real receipt handoff before it can work.
- **Ask Redstein.** Keep chat one click away in the upper-right corner. When opened from a project, give it that project’s saved context so “Where did I leave off?” can find the relevant note.
- **Other ideas explored.** A dated daybook with “carry forward,” a keyboard shortcut for capturing selected text, a searchable Salesforce snippet library, and a reviewable action to save a Redsteinly meeting summary as project knowledge. These remain optional.
- **RedTally integration.** Start with an independent launcher. A later owner-authorized query could fetch a monthly total for selected expense groups, using RedTally’s own reporting month and calculations. RedTally keeps its own accounts, transactions, and phone workflow.

## What already exists and why the stack changed

The existing Redstein AI is a local-first personal assistant with browser chat, saved memories, and persisted conversation history. The longer-term idea is a personal workbench for capturing, finding, and using project knowledge. Chat is one feature within it.

| Area | Findings and decisions |
|---|---|
| Existing frontend | `apps/web` uses Next.js 16, React 19, TypeScript, and Tailwind CSS 4. Its single page renders chat and memory panels that call FastAPI directly. Next-specific pieces include the layout, fonts, metadata, build settings, and public API URL. |
| Windows frontend | React builds the interface, Vite builds the frontend assets, and Electron supplies the Windows window and native actions such as choosing and opening a folder. Redsteinly already uses this combination. Keep native actions separate so ordinary React components can also serve a browser later. |
| Next.js versus Vite | Keeping Next.js initially made sense for an existing web app with routing and layouts. Once Windows became the priority and the user wanted a stack change, Electron + React + Vite became the preferred desktop stack. No decision was made to migrate the existing web app immediately. |
| Backend and AI language | Keep Python for FastAPI, data processing, retrieval, and calls to Ollama. Python was the recommended language to deepen for AI, while TypeScript fits the interactive clients. Either can call the same model. Switching languages alone does not improve answer quality. |
| Current retrieval limit | The chat endpoint selects the **ten newest memories**. An older project note can fall out of that set. Retrieve the selected project’s pinned note directly and consider project-scoped search as the collection grows. |
| Desktop packaging | An installable web app through Edge was first suggested as a quick cross-platform option. The user prefers an independent Windows app like Redsteinly. Keep the future home server’s lifetime independent of the desktop window so closing the app can leave phone sync available. |

## Later platforms and PC hosting

The goal is one personal system accessible from a Windows desktop app, a web version hosted on the user’s PC, and an iPhone app. The initial iPhone-first sync milestone was superseded by the Windows-first decision.

**Home server assessment.** Read-only checks found an AMD Ryzen 7 5700X3D (8 cores, 16 threads), about 32 GB RAM, an RTX 4070 SUPER with about 12 GB VRAM, and about 911 GiB free on the project drive. Automatic idle sleep was disabled on AC power at inspection. This is a suitable starting point for one person’s web app, FastAPI service, SQLite database, and a modest local model. Model speed, external reachability, uptime, and service recovery after reboot were not tested.

**A matching web desk.** The user wants Redstein for personal use and is
considering the same desk in a browser. One option is to serve the same Vite
build locally while Electron continues to load it from disk. That would let
one React change update both screens. The user chose to continue with desktop
first and defer the browser implementation.

**Access today.** The desktop preview opens a local file. The documented
FastAPI command binds to `127.0.0.1:8000`. The existing Next.js development
and production scripts leave the hostname unspecified, so the web server can
listen on network interfaces beyond loopback. The review covered configuration
only. Actual reachability depends on the running services and firewall.
FastAPI has no user sign-in. Binding to loopback limits direct access to
the PC, where other local users or processes can still reach the service.

**Possible private access later.** A browser on the same PC can use a web
server bound to `127.0.0.1`. For an iPhone, that address refers to the phone
itself. A future option is a private HTTPS address with owner authentication
covering both the UI and API, and a relative `/api` route. Tailscale Serve
was discussed as a candidate. Deployment and access testing remain future work.

**iPhone behavior.** React Native with local SQLite was proposed. Keep previously synced memories and chats on the phone. Save new messages and actions locally before attempting upload. Show **Saved on iPhone**, then **Synced to PC** after acknowledgment. Use stable IDs so retries cannot duplicate messages. Sync both directions when reachable, preserve concurrent edits, and retry on app open or resume. iOS schedules background work, so an immediate upload from a suspended app when the PC wakes cannot be guaranteed.

| Conditions | Proposed chat behavior |
|---|---|
| PC reachable | Use Ollama on the PC by default. |
| PC unreachable, phone online | Use the chosen cloud provider, Claude or OpenAI, with recent chat and relevant memories already saved on the phone. Provider access must work independently of the PC. Save the question and the **actual reply** and sync both later. Let the user opt into sending personal context and show which provider answered. |
| PC unreachable, phone fully offline | Read and search synced memories, capture notes, and queue questions. A supported on-device model is an optional future enhancement. The user’s cloud fallback means it is unnecessary for the first release. |

## Personal projects that informed the design

The original folder inspection was read-only. These projects had documented purposes under `F:\Software Development`.

| Folder | Purpose and technology |
|---|---|
| `johncarlored.com` | Personal Salesforce developer portfolio. Next.js, React, TypeScript, Tailwind CSS. It inspired the example project card. |
| `redstein-ai` | Local personal AI assistant and the selected foundation for Redstein Desk. Next.js frontend, Python/FastAPI, SQLite, Ollama, and a default model of llama3.1. |
| `redsteinly` | Independent Windows meeting assistant with a floating overlay, transcription, transcript-based chat, and encrypted local meeting records. Electron, React, Vite, TypeScript, OpenAI API. |
| `redtally` | Phone-first budgeting and expense web app with groups, budgets, receipt scanning, and exports. Next.js, React, TypeScript, Better Auth, Prisma, and PostgreSQL hosted on Supabase. |
| `Salesforce\Personal\sf-budget-expense-manager` | Salesforce budget and expense manager with recurring expenses and Philippine peso reporting. Lightning Web Components, Apex, Batch Apex, and Jest. |
| `Salesforce\Personal\sf-workfolio` | Salesforce Experience Cloud developer portfolio with a contact form and job application tracker. Lightning Web Runtime, Lightning Web Components, Apex, and Platform Events. |

Other findings: `remnants-ai` was empty. `jcredSFDevOrg` and `sf-red-learning` had Salesforce DX manifests and generic READMEs, so specific purposes were unconfirmed. Salesforce also contained Email Composer and Power Dialer components with unclear ownership, personal resource folders, and a separate client area. `.codex-media-tools` appeared to contain FFmpeg, FFprobe, Playwright, and Sharp tooling.

## Conversation navigation discussed

On Windows, ChatGPT’s **New chat** screen offers Chat and Work above the message box. From Codex, select ChatGPT in the product menu first. The session found no documented way to convert the active Work conversation back to Chat in place. The original **Remember Personal Projects** chat can be reopened independently.

## References for the next session

- Repository starting points: `README.md`, `doc/REDSTEIN_OVERVIEW.md`, `apps/web/src/app/page.tsx`, `apps/web/src/lib/api.ts`, `services/api/app/api/chat.py`, and `services/api/app/core/config.py`. The sibling `redsteinly` repository is the local Electron precedent.
- Desktop implementation: [Electron process model](https://www.electronjs.org/docs/latest/tutorial/process-model) and [electron-vite guide](https://electron-vite.org/guide/).
- Later home server and phone: [Tailscale Serve](https://tailscale.com/docs/features/tailscale-serve) and [Apple background execution](https://developer.apple.com/documentation/backgroundtasks/choosing-background-strategies-for-your-app).
- Conversation navigation: [ChatGPT desktop quickstart](https://learn.chatgpt.com/docs/quickstart).
