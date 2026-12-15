# Redstein AI

Redstein AI is a local-first personal assistant with a Windows desktop preview and a separate browser app.

## Start here

| To try | Where to start | What you need |
|---|---|---|
| Finance | [Run the Windows preview](doc/setup.md#windows-desktop-preview) and select **Finance** in the left rail. | The sample workspace and bundled Tesseract receipt scanner work without an OpenAI key or RedTally. |
| Ask Redstein | [Configure encryption and connect OpenAI](doc/setup.md#configure-openai), then open **Ask Redstein**. | FastAPI saves chats and the encrypted provider key in local SQLite. Desktop chat sends requests to OpenAI. |
| Chat with saved memories | Follow the [browser app guide](doc/guides/web.md). | The browser app uses FastAPI, SQLite and local Ollama for replies. |

**Finance uses sample data.** Most changes last only for the current window. Use **Export Expenses** to keep a copy of the filtered expenses. In **New Expense**, choose **Local OCR (Tesseract)** for [on-device scanning](doc/guides/finance.md#receipt-scanning). With OpenAI connected, **Scan with OpenAI** sends the receipt image to OpenAI and may incur charges.

## Project guides

| Topic | Guide |
|---|---|
| Getting started | [Install and run](doc/setup.md) · [Manual API startup](doc/setup.md#manual-api-startup) · [Tests and builds](doc/setup.md#useful-checks) |
| Using Redstein | [Desktop chat](doc/setup.md#ask-redstein) · [Finance](doc/guides/finance.md) · [Browser chat and memory](doc/guides/web.md) |
| Planning | [Current desktop plan](doc/plan.md#build-order) · [Proposed Ask Redstein workspace](doc/design/ask-redstein.md) |
| Engineering | [Architecture and build sequence](doc/engineering/architecture.md) · [Finance verification](doc/engineering/finance-review.md#step-720-verification) · [Coding guide](AGENTS.md) |
| Design reference | [Original My desk concept](doc/design/redstein-desk-reference.png) |
