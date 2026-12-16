# Redstein AI setup

Run each PowerShell block from the repository root. Start with [Setup](#setup), then follow the guide for the app you want to use.

| What you want to do | What you need |
|---|---|
| [Try Finance with sample data](#finance-with-sample-data) | Windows desktop preview. Manual entry, reports, file processing and local receipt scanning work without an AI key or RedTally. |
| [Chat with Ask Redstein](#ask-redstein) or scan receipts with OpenAI | Windows desktop preview and a [connected OpenAI API key](#configure-openai). API charges may apply. |
| [Use the browser app](#run-locally) | FastAPI and Next.js. Ollama supplies chat replies. You can manage memories while Ollama is stopped. |

## Setup

Use Python 3.14, Node.js and npm. The Windows preview was tested with Node.js 24.14.1 and npm 11.11.0. Install the shared FastAPI backend once. The commands use the virtual environment's Python directly so you can skip activation.

```powershell
python -m venv .venv
.\.venv\Scripts\python.exe -m pip install -r services\api\requirements.txt
```

If you plan to use OpenAI, [configure encryption](#configure-openai) before starting FastAPI for the first time.

## Windows desktop preview

Install the desktop dependencies on first use and again when the lockfile changes.

```powershell
Set-Location apps\desktop
npm.cmd ci
npm.cmd run dev
```

For later sessions, run `npm.cmd run dev` from `apps\desktop`. Electron opens **Ask Redstein**. Choose **Finance** in the main rail to explore the sample workspace.

Electron checks `127.0.0.1:8000` and starts FastAPI from the root `.venv` if needed. To use backend auto-reload, start the [manual API command](#manual-api-startup) before opening Electron. On Windows, closing the desktop app stops this project's API, including a verified instance started manually. Restart the API if you are still using the browser app.

Vite updates styles in place and reloads the page for React component edits. Restart dev mode after editing `main.cjs`, `preload.cjs` or modules under `ipc/`. Close the development window before testing the built preview.

```powershell
Set-Location apps\desktop
npm.cmd run build
npm.cmd start
```

The build checks TypeScript and bundles the renderer into `apps/desktop/out`. The built preview uses the same local API launcher.

### Finance with sample data

Finance uses Philippine pesos and Manila dates. Try these checks with sample files and amounts.

1. In **Overview**, select **Personal** and **Household**. Open a category total, compare the matching expenses and return to the same month and groups.
2. In **Expense Groups**, open **Personal**. Use **Dashboard** for monthly budgets and **Expenses** to add, edit, filter, group or delete purchases. **Categories** and **Payment Provider** manage the choices available to that group.
3. In **Recurring**, choose **Run due expenses** to post up to 500 entries per run. Repeat while the app reports that due expenses remain. In **Billing**, review SPayLater installments and mark bills paid or unpaid.
4. In **Expenses**, choose **Import Expenses** to review CSV, TSV, XLSX or selectable-text PDF rows before saving. **Export Expenses** includes all pages matching the applied filters in CSV, XLSX or PDF. Import and export run locally.

See the [Finance guide](guides/finance.md) for group navigation, filters and file limits.

### Receipt scanning

Choose [Local OCR or OpenAI Vision](guides/finance.md#receipt-scanning) in **New Expense**. Local OCR uses bundled Tesseract data. Only **Scan with OpenAI** sends the receipt to OpenAI and may incur charges.

### Configure OpenAI

After installing the backend, run this once to generate or validate the encryption key. The helper reads the repository's root `.env` and creates `PROVIDER_ENCRYPTION_KEY` there if no key is configured.

```powershell
Push-Location services\api
try {
    ..\..\.venv\Scripts\python.exe -m app.core.setup_encryption
} finally {
    Pop-Location
}
```

If FastAPI was already running, restart it to load the new setting. In the desktop app, open **JR → Settings → AI providers**, choose **OpenAI**, enter the API key and select **Test & Save**. FastAPI checks access to the model list and saves the encrypted key in SQLite. The connected card shows the last four characters. Use **Replace key** to test a replacement or **Disconnect** to remove the locally saved key.

### Ask Redstein

Restart the desktop app and FastAPI after updating. Use **+** to [attach files](design/ask-redstein.md#step-819--chat-attachments), drop them on the composer or paste a screenshot. Previews stay local. Sending saves a local copy and shares the files with OpenAI. Retrying, regenerating or sending an edit of that message shares them again.

Automatic web search is available with attachments. Remove sensitive details before sending because search terms may include information from your files.

Select a model, enter a question and choose **Send**. The first message appears in **Recents** as a temporary title. After the first completed exchange, Redstein asks OpenAI for a title using a short excerpt of the question and reply. If that fails, the first message stays as the title.

- Press **Enter** to send or **Shift+Enter** for a new line. If the model supports it, choose an **Intelligence level** before sending.
- For GPT-6.3 Astra, choose **Low**, **Medium**, **High**, **Extra High** or **Max**. Redstein remembers your last sent level per model. If the picker is missing after an update, restart FastAPI and choose **Refresh** in the model menu.
- Hover over a message or press **Tab** to find **Copy**, **Edit message** and **Regenerate reply**. Sending an edit or regenerating creates a separate chat in **Recents** with the earlier context. Deleting the original leaves the copied messages in that chat. Press **Escape** to cancel an edit and restore your draft.
- **Retry** sends an unanswered question again. With a different model it opens a separate chat. If a reply appears but fails to save, select **Retry saving reply** to save it without asking the question again.
- Reopen a conversation in **Recents** or select **New chat** for an empty history. Restarting the app opens a fresh chat and keeps saved conversations.
- Select **+** beside **Projects** to [organize chats into projects](design/ask-redstein.md#step-8110--projects-and-sidebar). Choose a project to filter the sidebar and start chats there. Use **More → Move to project** on an existing chat. Deleting a project keeps its chats.
- Use the [selectors below the composer](design/ask-redstein.md#step-8112--workspace-and-project-selectors) to open Finance or choose a project. The folder selector keeps your draft in place and moves a saved conversation immediately. Choose **+ New project…** to create a folder or **No project** to clear the assignment.
- Open [Project context](design/ask-redstein.md#step-8111--project-context) below the composer to save reusable instructions and files locally. Select **+** next to the summary, choose items, then **Add to message**. Review the copied text and files before sending them to OpenAI.
- With a project selected, open [Canvas](design/ask-redstein.md#step-8113--project-canvas) below the composer or choose **Open reply in canvas** on a reply. Edit and preview Markdown, then press **Ctrl+S** to save locally. **Insert into message** copies the text into your draft for review. Deleting the project also deletes its Canvas documents.
- Use **… → Export chat** beside a saved chat title or in Recents, or **Export reply** under an answer. [Save a local Word, PDF or Markdown copy](design/ask-redstein.md#step-81131--chat-and-reply-export). A transcript lists attachments by name only.
- Use **More** (…) beside a chat title to rename, pin or archive it. To restore an archived chat, change **Recents** to **Archived**, open **More** and choose **Restore chat**. These choices are saved locally.
- Use **Search chats** to match words in titles within the selected view. Choose **All chats** to include archived chats. Press **Escape** to close search. The button beside the Redstein name collapses or expands the sidebar without losing your draft. At 720 pixels or narrower, use the grouped **Recents** dropdown instead.
- Switch chats while a reply is in progress. A spinner marks busy chats. **Stop** ends the open chat's reply. Drafts stay with their chats while the app is open.
- To delete a conversation permanently, hover over its title in **Recents**, open **More** (…), choose **Delete chat** and confirm. This removes the chat's messages and summaries from SQLite.

FastAPI sends the active conversation to OpenAI within a 64,000-character budget that includes the question and per-message overhead. For longer chats, OpenAI summarizes earlier turns. Redstein keeps the original messages and reuses saved summaries. Ask Redstein can search the public web for current facts or research requests. Searches may incur extra charges. Source links open in the default browser and remain with the saved chat.

### How Redstein chooses intelligence levels

OpenAI’s [model list](https://developers.openai.com/api/reference/resources/models/methods/list) supplies model IDs. Redstein uses local GPT-6 family rules for minor versions and dated snapshots. Astra and Sol use the five levels above. Luna, Terra and the original GPT-6 Sol also offer **None**. For other eligible models, Redstein hides the picker and lets the provider choose its default.

A future version may differ from its family. If OpenAI rejects the selected level, choose a different level or model and send again. Redstein does not make extra requests to test levels or automatically resend rejected messages.

## Manual API startup

For backend development, start FastAPI in a separate terminal before opening Electron or the browser app. Skip this command if the API is already running.

```powershell
.\.venv\Scripts\python.exe -m uvicorn app.main:app --app-dir services\api --reload --host 127.0.0.1 --port 8000
```

## Run locally

For [browser chat and memory](guides/web.md), install and start Ollama and download the default model for chat. Install the web dependencies once.

```powershell
ollama pull llama3.1
Set-Location apps\web
npm.cmd ci
```

Run `npm.cmd ci` again when the web lockfile changes. [Start FastAPI](#manual-api-startup) if needed.

In a second terminal, start Next.js and open [localhost:3000](http://localhost:3000).

```powershell
Set-Location apps\web
npm.cmd run dev
```

## Local data

- FastAPI creates `data/sqlite/redstein.db` on startup. It holds web conversations and memories, desktop chats and summaries, and the encrypted provider key when configured. Keep the database and root `.env` private and out of Git. Preserve the encryption key separately when backing up the database.
- The desktop stores the last chat model used to send a message and the reasoning preference for each model in local storage.
- Finance uses sample data. Expense and group changes, imported purchases, categories, payment providers, recurring schedules, paid status and budgets for new or copied groups last for the window session. Export any sample purchases you want to keep before closing the window.
- Budget overrides for **Personal**, **Household** and **Travel**, the scanning method and the last successful OpenAI receipt model use local storage and can survive restarts.

## Useful checks

Run the desktop tests from the repository root after installing the desktop dependencies. Vitest uses jsdom and a simulated Electron bridge. The offline suite also exercises the preload and IPC handlers with simulated events.

```powershell
Set-Location apps\desktop
npm.cmd test -- --maxWorkers=4
npm.cmd run build
```

Run backend tests with an in-memory database and simulated provider responses.

```powershell
Set-Location services\api
..\..\.venv\Scripts\python.exe -m unittest discover -s tests
```

Check a running API. Expect `ok` to be true and `service` to be `redstein-api`.

```powershell
Invoke-RestMethod http://127.0.0.1:8000/api/health
```

Check the web app. Next.js may need network access to fetch fonts during the build.

```powershell
Set-Location apps\web
npm.cmd run lint
npm.cmd run build
```
