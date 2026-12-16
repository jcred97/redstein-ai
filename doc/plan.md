# Redstein desktop plan

**Next up · Step 8.1.13.2, Canvas document export.** Export the edited document independently of its source chat.

## Development focus

Focus new feature work on the Windows app in `apps/desktop`. Development of the legacy browser app in `apps/web` is paused. Preserve its Ollama chat, history and saved memories when changing the shared backend. Revisit [BUG-004](bugs/README.md#bug-004) if browser development resumes.

## Completed desktop milestones

The [Finance review](engineering/finance-review.md#step-720-verification) closed Phase 3. The [Ask Redstein guide](design/ask-redstein.md) covers the desktop features added since then.

| Step | Delivered |
|---|---|
| 8.1.1–8.1.9 | Streaming chat, model controls, history, message actions, attachments and web search |
| 8.1.10–8.1.12 | Projects, reusable instructions and files, and workspace and project selectors |
| 8.1.13 | Editable Markdown documents in [project Canvas](design/ask-redstein.md#step-8113--project-canvas) |
| 8.1.13.1 | [Local chat and reply exports](design/ask-redstein.md#step-81131--chat-and-reply-export) with strikethrough and numbered notes in Word and PDF |

## Build order

Review each step before starting the next. See [desktop architecture](engineering/architecture.md) for implementation details.

| Order | Proposed scope | How to verify it |
|---|---|---|
| **8.1.13.2 · Canvas export** | Export the document being edited as DOCX, PDF or Markdown using the existing local exporters. | Export an edited reply copy. Verify the title, edits, strikethrough and notes. Exclude chat labels and unrelated messages. Make no AI request. |
| **8.1.13.3 · AI-generated documents** | On request, turn a discussion into a structured draft for review in Canvas. | Ask for a project brief, compare it with the original conversation, revise it and export it. Preserve the source chat. |
| **8.1.13.4 · File viewer and editor** | Open external files in a suitable view. Define preview and editing support per format, including documents, spreadsheets, PDFs, images, Markdown and code. | Check that read-only formats are clearly labeled and that opening a file leaves the original intact. |
| **8.1.14 · Local repositories** | Connect a project to a user-selected local code repository. Start with browsing and selecting files for context. | Confirm that selecting a folder alone sends no files to a provider. Review the files chosen for a request and verify that unrelated files remain private. |
| **Remaining Step 8 · Conversation isolation** | Introduce stable workspace and assistant IDs. Assign existing desktop chats to Ask Redstein and enforce access in FastAPI. | Test listing, opening, saving, exporting, deleting and loading history across workspaces. A rename must preserve the correct threads. |
| **Step 9 · Finance assistant** | Open a specialist panel over the selected Finance view using the shared chat components. | Minimize and reopen the panel. Verify its draft, thread, filters and scroll position survive independently of Ask Redstein. |

## Product phases

Steps 8 and 9 prepare the Phase 4 Finance assistant. Project folders organize chats inside Ask Redstein. They grant no access to Finance records.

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

- **Today** · See [local data and backups](setup.md#local-data) for what survives a restart and [FastAPI storage](engineering/backend.md) for schema ownership. Preserve existing records during migrations.
- **Phase 5** · Store real Finance records separately from samples in Redstein’s SQLite database. Keep RedTally independent.
- **Phase 6** · Use the same authorized reporting query for both assistants and the Finance screen. Show the period, currency and source records. Distinguish a failed lookup from zero spending.
