# Redstein desktop plan

**Phase 3 is complete.** The Windows preview includes **Ask Redstein** and a manual **Finance** workspace with sample data. [Engineering Step 8](#build-order) prepares separate conversation histories for future workspace assistants.

## Available today

- [The Windows preview](setup.md#windows-desktop-preview) opens a new **Ask Redstein** chat. **Recents** reopens saved chats. Connect OpenAI in **JR → Settings** to send a message. You can switch to Finance and return to your draft. **My desk** is a placeholder.
- **Finance** works without a provider key. Its sample reports, expense entry, file tools and local receipt scanner run on the desktop. RedTally is a design and calculation reference only. Redstein does not connect to it or share its database.
- [The browser app](guides/web.md) uses Ollama for replies and supports saved memories. Desktop and browser chat have separate interfaces and conversation histories.

## Ask Redstein proposal

The [Projects sidebar](design/ask-redstein.md#step-8110--projects-and-sidebar) groups desktop chats locally. [Project context](design/ask-redstein.md#step-8111--project-context) lets you reuse selected files and instructions across those chats. [Canvas](design/ask-redstein.md#step-8113--project-canvas) lets you edit, preview and save local Markdown documents beside project chats. [Export chats and replies](design/ask-redstein.md#step-81131--chat-and-reply-export) locally as Word, PDF or Markdown files. The engineering sequence below covers conversation isolation and Finance.

## Build order

The [Step 7.20 review](engineering/finance-review.md#step-720-verification) closed Phase 3. Product phases describe what users can do. The [engineering sequence](engineering/architecture.md#engineering-sequence) lists the implementation steps.

**Engineering Step 8 is next.** Before Phase 4, assign stable workspace and assistant IDs to conversations. Existing desktop chats belong to Ask Redstein. Scope list, open, save, delete and history operations on the server. Verify that renaming an assistant preserves its threads and that one workspace cannot read or change another workspace’s chats.

**Engineering Step 9** will add the Phase 4 Finance assistant panel. The lower-right launcher will open it over the current Finance screen with the selected groups, period and filters. Minimizing it should preserve the conversation, draft and page position. Ask Redstein will keep its own thread. The long-term goal is a specialist for each workspace whose display name the user can choose.

| Phase | Deliverable | Review check |
|---|---|---|
| 1. Local provider setup · Complete | FastAPI tests the OpenAI key and saves it encrypted in SQLite. | Reopen Settings and see the key suffix. A failed replacement preserves the working key. Disconnect removes it. |
| 2. Ask Redstein · Complete | The active chat supplies conversation context. Older messages are summarized as the conversation grows. | Reopen a chat and ask a follow-up about an early message. Start a new chat and verify it has its own context. |
| 3. Manual Finance workspace · Complete | [Finance workflows](guides/finance.md) use labeled sample data. | With AI off, select a month and multiple groups. Open a category, reconcile the expenses to its total, then return with the filters intact. |
| 4. Finance chat panel | Add the lower-right launcher and specialist panel with a temporary display name. | Type a draft, minimize, and reopen. The draft and selected Finance view survive. The main Redstein chat retains its own draft. |
| 5. Local Finance records | Store Finance records in Redstein’s SQLite database. Use Redstein’s FastAPI backend for Overview and expense details. | With RedTally unavailable, restart Redstein and verify that saved test expenses still add up to the Overview total for the selected group and month. Verify an inaccessible group returns no private records. |
| 6. Answers backed by records | Give the Finance assistant and Redstein access to that report. Scope conversation history and memory retrieval to the active context. | Ask both assistants for the total shown on screen and follow each answer to its records. Check an unavailable report separately from an empty period. |
| 7. Saved expense entry | Connect the Step 7.10 entry form to Redstein’s FastAPI validation and SQLite storage. | Reject invalid entries. Restart Redstein and verify a valid expense appears once in the list and updated total. |
| 8. Additional workspaces | Choose Health or Fitness. Define its first manual task, record types, and named assistant before adding the next workspace. | Complete the task by hand, then ask the specialist about the same saved record. |

## Storage decisions

**Current storage.** FastAPI stores desktop chats, the encrypted OpenAI key, browser conversations and memories in [local SQLite](setup.md#local-data). Keep the encryption secret with your private backups. Preserve messages and memories during schema changes.

**Finance preview.** The window session holds sample group changes, expenses, imports, schedules, categories, payment providers and bill status. Budget changes for new or copied groups also last for the session. Budget overrides for the three original groups and receipt scanner preferences use local storage. Export expenses before closing the window to retain a copy.

**Planned storage.** Phase 5 introduces SQLite Finance records separate from the sample data. In Phase 6, both assistants and the Finance screen will share the same authorized reporting query. Answers should show currency, period and a way to inspect the records. A failed lookup must remain distinguishable from zero spending. Phase 7 connects expense entry to persistent records. Future workspaces can define their own records. A later move to Supabase could stay behind FastAPI to preserve the desktop API.
