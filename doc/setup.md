# Redstein AI

Redstein AI is a local-first personal AI assistant, growing toward a second brain
for capturing and recalling useful knowledge. The current MVP provides chat and
saved memories using Next.js, FastAPI, SQLite, Ollama, and `llama3.1`.

## Windows desktop preview

The Electron window opens on a blank **Ask Redstein** chat. The first message
saves the chat in local SQLite and appears as its temporary title in **Recents**.
After the first completed exchange in a new chat, Redstein sends a short excerpt
of the question and reply to OpenAI for a topic title. If that request fails,
the first message stays as the title. Choose a
title to reopen that conversation, or select **New chat** to start another.
Restarting the app opens a fresh chat and keeps your saved conversations in Recents.

While Redstein replies, you can switch chats or select **New chat** and send
another question. Each busy chat shows a spinner in **Recents**. **Stop**
ends only the open chat's response. Drafts stay with their chats while the
desktop app is open.

To permanently remove a chat, hover over its title in **Recents**, open **More**
(…), choose **Delete chat**, and confirm. This also removes the messages and
saved summaries from SQLite. Deleting the open chat starts a new one.

Open **JR → Settings** to configure OpenAI. After installing the backend requirements,
run this one-time command from the repository root in PowerShell:

```powershell
$env:PYTHONPATH = 'services/api'
.\.venv\Scripts\python.exe -m app.core.setup_encryption
```

Choose **OpenAI**, enter the key and select **Test & Save**. FastAPI verifies
access to OpenAI’s model list and stores the encrypted key in SQLite.
The connected card shows the provider and the last four characters of the key.
Use **Replace key** to test a replacement, **Cancel** to keep the current key,
or **Disconnect** to remove the local credential. The encryption secret lives in the root `.env`; preserve
it when backing up the database. Ollama is optional for this test.
With FastAPI running and OpenAI connected, select **Ask Redstein**, type a
question, and select **Send**. FastAPI reads the active chat from SQLite and
sends the full conversation to OpenAI while it fits the app's 64,000-character
budget, which includes the new question and an allowance per message. For
longer chats, OpenAI summarizes older turns and receives recent turns in full.
The original messages remain in SQLite. Redstein saves summaries there too and
reuses them when the same portion of the chat is needed again.

Reopening a chat restores its context. **New chat** starts with an empty
history. For current facts or an explicit research request, Ask Redstein can
search the public web using the connected OpenAI account. Web searches can
incur additional OpenAI charges. Source links in the reply open in your
default browser and stay with the saved chat.

The [web app](web.md) uses Ollama for memory-aware chat.

For the first launch, use PowerShell from the repository root. The preview was
built with Node.js 24.14.1 and npm 11.11.0.

```powershell
cd apps\desktop
npm.cmd ci
npm.cmd run dev
```

For later sessions, run `npm.cmd run dev` from `apps\desktop`. Electron opens
the desktop window and checks for Redstein's API on port 8000. If the API is
already running, the desktop uses it. Otherwise, the desktop starts FastAPI
from the repository's Python virtual environment. On Windows, quitting Redstein
also stops this project's API, including a server started manually with the
PowerShell command below. Any browser session using that local API will need
the API running again.
This also applies to the built preview. To develop the backend with automatic
reload, start FastAPI manually before opening the desktop.

Save a file under `src` to see the window update.
CSS updates in place, and React component edits reload the page. Close the
window to stop the server. Restart dev mode after editing Electron's `main.cjs`,
`preload.cjs` or modules under `ipc/`.

For a built preview, run `npm.cmd run build` and then `npm.cmd start`.
The build checks TypeScript and bundles the screen so it can open from disk.

## Current Features

- Browser chat UI in `apps/web`
- FastAPI backend in `services/api`
- Ollama chat integration
- Redstein AI identity prompt
- SQLite-backed memory storage
- Memory save, list, delete, and memory-aware replies
- SQLite-backed conversation history and recent conversation context

## Web app and API requirements

- Python 3.14
- Node.js and npm
- Ollama with `llama3.1`

## Setup

From the repo root:

```powershell
python -m venv .venv
.\.venv\Scripts\Activate.ps1
pip install -r services\api\requirements.txt
```

Install the local model:

```powershell
ollama pull llama3.1
```

Install frontend dependencies:

```powershell
cd apps\web
npm install
```

## Run Locally

Terminal 1, from the repo root:

```powershell
.\.venv\Scripts\Activate.ps1
python -m uvicorn app.main:app --app-dir services\api --reload --host 127.0.0.1 --port 8000
```

Terminal 2:

```powershell
cd apps\web
npm run dev
```

Open:

```text
http://localhost:3000
```

## Local Data

Redstein AI stores local memory in SQLite:

```text
data/sqlite/redstein.db
```

This file is created automatically when the FastAPI backend starts. It is
ignored by Git because it may contain personal user data.

Each developer or user gets their own local database.

## Useful Checks

Run the desktop regression suite from the repository root after installing the
desktop dependencies with `npm.cmd ci` in `apps\desktop`.

```powershell
cd apps\desktop
npm.cmd test
```

Vitest runs the React interface in jsdom with a simulated Electron bridge.
Separate tests connect the real preload functions to the chat and provider
handlers using simulated Electron events. The suite runs offline without an
API key, FastAPI server or Electron window.

Backend health:

```powershell
Invoke-RestMethod http://127.0.0.1:8000/api/health
```

Frontend checks:

```powershell
cd apps\web
npm run lint
npm run build
```
