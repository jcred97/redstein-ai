# Redstein Desk Windows handoff

## Windows UI progress

The charcoal and crimson preview opens on **My desk**. The navigation rail opens **Ask Redstein**, which retains a draft while switching screens. The profile menu opens **Settings**, where the OpenAI key field masks typed characters and clears when you leave the screen. [Run the preview](setup.md#windows-desktop-preview)

On 6 December 2026 the user approved the first window with the Redstein header and underlined desk heading. The folder-shaped **Portfolio website** card is a proposed next review. Its shape, size, and spacing can be reviewed before adding folder selection or note storage.

## Design and implementation decisions

Keep the Electron, React, and Vite desktop client in `apps/desktop`. Keep the working Next.js chat and memory UI in `apps/web`. The desktop preview runs independently today. Use the existing FastAPI and SQLite service when adding project persistence. Retrieve a project's pinned note directly, since chat currently includes only the ten newest memories.

![Approved Redstein My desk concept, showing a portfolio project folder and pinned note on the left, drop tray on the right, daily tools below, and Ask Redstein in the header.](redstein-desk-reference.png)

## First Windows milestone

**The day-to-day test:** Open Redstein from a Windows shortcut, choose the portfolio project, write a next step, and quit. Open Redstein again tomorrow. The same project and the exact note should be waiting on the desk without starting a terminal or asking the assistant.

| Part | First-build behavior |
|---|---|
| Home screen | Open directly to **My desk**. Use the folder-shaped project card and pinned note from the reference with the current desktop theme. Give the note enough space to read and edit. |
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

## Later platforms

A matching browser desk could reuse the desktop Vite build. Longer-term plans include a PC-hosted service and an iPhone client with local storage. Keep the server lifetime independent of the desktop window. For phone sync, save changes locally first and use stable IDs for retries. The proposed offline behavior is to read saved information and queue questions until a provider is reachable.
