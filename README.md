# Redstein AI

Redstein AI is a local-first personal assistant with a Windows desktop preview and a separate browser app.

## Start here

| To try | Where to start | What you need |
|---|---|---|
| Finance | [Run the Windows preview](doc/setup.md#windows-desktop-preview) and select **Finance** in the left rail. | The sample workspace and bundled Tesseract receipt scanner work without an OpenAI key or RedTally. |
| Ask Redstein | [Configure encryption and connect OpenAI](doc/setup.md#configure-openai), then open **Ask Redstein**. | FastAPI saves chats and the encrypted provider key in local SQLite. Desktop chat sends requests to OpenAI. |
| Chat with saved memories | Follow the [browser app guide](doc/web.md). | The browser app uses FastAPI, SQLite and local Ollama for replies. |

**Finance uses sample data.** Most changes last only for the current window. Use **Export Expenses** to keep a copy of the filtered expenses. In **New Expense**, choose **Local OCR (Tesseract)** for [on-device scanning](doc/setup.md#receipt-scanning). With OpenAI connected, **Scan with OpenAI** sends the receipt image to OpenAI and may incur charges.

## Project guides

- [Setup, run commands and checks](doc/setup.md)
- [Finance walkthrough and completed workflows](doc/plan.md#finance-overview-phase-3)
- [Desktop plan and next milestone](doc/plan.md#build-order)
- [Desktop and backend architecture](doc/architecture-review.md)
- [Phase 3 verification and preview limitations](doc/architecture-review.md#step-720-verification)
- [Coding session guide](AGENTS.md)
- [Original My desk design reference](doc/redstein-desk-reference.png)
