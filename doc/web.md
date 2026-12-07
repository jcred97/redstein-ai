# Redstein AI web app

The browser app shows chat alongside saved memories. FastAPI stores both in SQLite and uses Ollama for chat replies. Start the API and web app using the [local setup guide](setup.md#run-locally), then open [Redstein AI](http://localhost:3000).

## Verify chat and memory

1. In **Memory**, enter **Test project** as the title and **The test project is called Juniper** as the content. Select **Save Memory**.
2. Refresh the page. The saved fact should reappear from SQLite.
3. In chat, ask “What is my test project called?” and select **Send**. The API includes the ten newest memories when asking Ollama for a reply.
4. Select **Delete** on the test memory and refresh to verify its removal.

Reloading starts a fresh chat display. The API stores conversation messages locally. Saving, listing, and deleting memories work with Ollama stopped.

## Configure the API address

The browser client defaults to `http://127.0.0.1:8000`. If FastAPI uses a different port, set the address in `apps/web/.env.local`. For port 8001, use

```dotenv
NEXT_PUBLIC_API_BASE_URL=http://127.0.0.1:8001
```

Restart the web dev server after changing the value, or rebuild for production. The repository-root `.env` supplies backend settings such as `OLLAMA_MODEL` and `OLLAMA_BASE_URL`.
