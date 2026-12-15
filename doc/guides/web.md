# Redstein AI web app

The Next.js app pairs chat with a **Memory** panel. FastAPI uses Ollama for replies and stores messages and saved facts in SQLite. You can use the browser app without an OpenAI key. **Ask Redstein**, **Recents** and the Finance workspace are part of the [Windows desktop preview](../setup.md#windows-desktop-preview).

Follow the [local setup guide](../setup.md#run-locally) to start FastAPI and Next.js, then open [Redstein AI](http://localhost:3000). For chat, start Ollama and install the configured model. Saving, listing and deleting memories work with Ollama stopped.

## Verify chat and memory

1. In **Memory**, enter **Test project** as the title and **The test project is called Juniper** as the content. Select **Save Memory**.
2. Refresh the page. The saved fact should reappear from SQLite.
3. In chat, ask “What is my test project called?” and select **Send**. Check whether the reply mentions Juniper.
4. Select **Delete** on the test memory and refresh to verify its removal. Deleting a memory leaves earlier chat messages intact.

## How chat context works

The [chat panel](../../apps/web/src/components/chat-panel.tsx) sends the new question and up to ten previous messages from the current page. The [chat endpoint](../../services/api/app/api/chat.py) also includes up to ten of the newest saved memories in each Ollama request. The Memory panel lists all saved facts.

Reloading restores the memories and starts the chat display with a greeting. SQLite retains the web conversation separately from desktop chats. The API falls back to the ten most recent stored messages only when a request supplies no usable history. The browser includes the greeting, so the first question after a refresh normally starts without earlier turns.

## Configure the API address

The browser client defaults to `http://127.0.0.1:8000`. If FastAPI uses a different port, set the address in `apps/web/.env.local`. For port 8001, use

```dotenv
NEXT_PUBLIC_API_BASE_URL=http://127.0.0.1:8001
```

Restart the web dev server after changing the value, or rebuild for production. The repository-root `.env` supplies backend settings such as `OLLAMA_MODEL` and `OLLAMA_BASE_URL`.

## Troubleshooting

- **Chat and memory both fail.** Check [API health](http://127.0.0.1:8000/api/health) at the configured port. FastAPI accepts browser requests from `http://localhost:3000` and `http://127.0.0.1:3000`. If Next.js starts on another port, free port 3000 and restart the dev server.
- **Memories load but chat fails.** Check that Ollama is running and that `ollama list` includes the configured model. The defaults are `http://localhost:11434` and `llama3.1`. Restart FastAPI after changing the root `.env`.
- **The web build fails while downloading fonts.** The [web layout](../../apps/web/src/app/layout.tsx) uses Google Fonts for Geist and Geist Mono. The build may need network access to fetch them.
