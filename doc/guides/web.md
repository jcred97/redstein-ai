# Redstein AI web app

The Next.js app pairs chat with a **Memory** panel. FastAPI uses llama.cpp for replies and stores messages and saved facts in SQLite. You can use the browser app without an OpenAI key. **Ask Redstein**, **Recents** and the Finance workspace are part of the [Windows desktop preview](../setup.md#windows-desktop-preview).

Follow the [local setup guide](../setup.md#run-locally) to start FastAPI and Next.js, then open [Redstein AI](http://localhost:3000). Start the browser API with Redstein Standard for local chat. Saving, listing and deleting memories also work with FastAPI alone.

## Verify chat and memory

1. In **Memory**, enter **Test project** as the title and **The test project is called Juniper** as the content. Select **Save Memory**.
2. Refresh the page. The saved fact should reappear from SQLite.
3. In chat, ask “What is my test project called?” and select **Send**. Check whether the reply mentions Juniper.
4. Select **Delete** on the test memory and refresh to verify its removal. Deleting a memory leaves earlier chat messages intact.

## How chat context works

The [chat panel](../../apps/web/src/components/chat-panel.tsx) sends only the new question. For each local request, the [chat endpoint](../../services/api/app/api/chat.py) loads up to ten recent messages from the web conversation in SQLite and up to ten of the newest saved memories. Desktop chats stay separate.

After a refresh, the page shows the greeting and reloads the Memory panel. You can ask a follow-up about a recent exchange even though earlier messages no longer appear on screen. The greeting and connection errors stay on the page and never enter the conversation sent to llama.cpp.

## Configure the API address

The browser client defaults to `http://127.0.0.1:8000`. If FastAPI uses a different port, set the address in `apps/web/.env.local`. For port 8001, use

```dotenv
NEXT_PUBLIC_API_BASE_URL=http://127.0.0.1:8001
```

Restart the web dev server after changing the value, or rebuild for production. The local launcher sets the private model server port and key in the FastAPI process environment. Never put these values in a browser environment file.

## Troubleshooting

- **Chat and memory both fail.** Check [API health](http://127.0.0.1:8000/api/health) at the configured port. FastAPI accepts browser requests from `http://localhost:3000` and `http://127.0.0.1:3000`. If Next.js starts on another port, free port 3000 and restart the dev server.
- **Memories load but chat fails.** Confirm that the [browser API launcher](../setup.md#run-locally) started successfully. FastAPI alone supports memory management. If the model failed to load, check the Standard registration, the staged engine and available memory.
- **The web build fails while downloading fonts.** The [web layout](../../apps/web/src/app/layout.tsx) uses Google Fonts for Geist and Geist Mono. The build may need network access to fetch them.
