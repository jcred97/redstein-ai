# Redstein desktop plan

Redstein is one desktop app with workspaces you can use by hand or with an assistant. The app launches into a new **Ask Redstein** chat, with saved chats in **Recents** and **My desk** available in the rail. Each workspace has its own screens, business records, and a specialist whose name you choose.

## Starting point

The Windows app has a navigation rail and an Ask Redstein chat screen that uses the OpenAI key saved through Settings. FastAPI stores the key encrypted in local SQLite. The browser app uses Ollama for chat and stores its conversations, messages, and memories in SQLite. [Run the desktop preview](setup.md#windows-desktop-preview) · [Use the browser app](web.md)

## A day in Finance

Select **Finance** in the main rail to open a RedTally-style workspace inside Redstein. Its own rail leads to Overview, Expense groups, Transactions, and Budgets as those screens become available. You can filter records, inspect figures, and eventually enter expenses directly with AI turned off.

A lower-right chat button opens the named Finance assistant over the current screen. It receives the selected expense group, period, and filters. Minimizing it preserves the draft, conversation, and page position. Returning to **Ask Redstein** restores the main assistant’s separate thread.

RedTally owns the financial records and reporting calculations. Every assistant, including Redstein, can request data through backend functions that enforce the user’s access. The Finance screen and assistants use the same reporting query. An answer gives the currency, period, and a way to inspect the underlying records. A failed lookup is reported as unavailable. Zero spending is a successful result.

## Build order

Review each step before starting the next. Phase 2 is ready for review.

The [architecture review](architecture-review.md) records the proposed chat fixes and refactoring steps for sharing code with the Finance assistant.

| Phase | Deliverable | Review check |
|---|---|---|
| 1. Local provider setup | Connect the existing Settings field to FastAPI. Test the OpenAI key and save it encrypted in SQLite with the encryption secret in the backend environment. | Reopen Settings and see the key suffix. A failed replacement preserves the working key. Disconnect removes it. |
| 2. Ask Redstein | Answer using the active chat, summarizing older messages when the conversation grows long. | Reopen a chat and ask a follow-up about an early message. Start a new chat and verify it has its own context. |
| 3. Manual Finance overview | Add a Finance entry, workspace rail, and Overview using labeled sample records. | With AI off, choose a month and group, select a category total, and inspect the matching transactions. |
| 4. Finance chat panel | Add the lower-right launcher and specialist panel with a temporary display name. | Type a draft, minimize, and reopen. The draft and selected Finance view survive. The main Redstein chat retains its own draft. |
| 5. Real Finance data | Connect one overview and transaction detail to an authorized, read-only RedTally report. | Compare the same group, period, currency, total, and underlying records in both UIs. Verify an inaccessible group returns no private records. |
| 6. Answers backed by records | Give the Finance assistant and Redstein access to that report. Scope conversation history and memory retrieval to the active context. | Ask both assistants for the total shown on screen and follow each answer to its records. Check an unavailable report separately from an empty period. |
| 7. Manual expense entry | Add one expense-entry workflow using RedTally’s existing validation. | With the assistant closed, enter a test expense and verify it appears once in the list and updated total. |
| 8. Additional workspaces | Choose Health or Fitness. Define its first manual task, record types, and named assistant before adding the next workspace. | Complete the task by hand, then ask the specialist about the same saved record. |

## Storage decisions

Keep Redstein’s own data in SQLite initially. Add provider credentials when Settings needs persistence. Introduce workspace and assistant identities as specialist conversations come online. Use stable identifiers so renaming an assistant preserves its threads. Preserve existing messages and memories during schema changes.

Finance uses RedTally’s records. Health and Fitness can define their own records when their first workflows are chosen. A later move of Redstein storage to Supabase can sit behind FastAPI so desktop screens keep the same API.
