# Redstein AI

Redstein is a local-first personal assistant. The Windows desktop app is the focus of active development. Its preview combines chat, project documents and a sample Finance workspace.

## Start here

[Install the backend](doc/setup.md#setup), then try the Windows preview.

| Goal | Start | What to expect |
|---|---|---|
| Chat and work on documents | [Connect OpenAI](doc/setup.md#configure-openai) and [run the desktop preview](doc/setup.md#windows-desktop-preview). | [Ask Redstein](doc/design/ask-redstein.md) sends chat requests to OpenAI. Projects, chats and saved Canvas documents stay in local SQLite. |
| Try Finance | [Run the desktop preview](doc/setup.md#windows-desktop-preview) and select **Finance**. | [Manual entry and local receipt scanning](doc/guides/finance.md) work without an API key. Most sample changes disappear when you close the window. Use **Export Expenses** to keep a copy. |

**Document exports.** [Export a chat or reply](doc/design/ask-redstein.md#step-81131--chat-and-reply-export) as Word, PDF or Markdown. To keep changes made in [Canvas](doc/design/ask-redstein.md#step-8113--project-canvas), save the document locally. [Canvas export is planned after ChatGPT and Codex chat](doc/plan.md#build-order).

## Legacy browser app

**Development paused.** You can still [run the browser app](doc/setup.md#run-locally) for [local chat with Ollama](doc/guides/web.md). It keeps its own chat history and saved memories. You can manage memories while Ollama is stopped. On narrow screens, use Tab to reach Memory or widen the window. See [BUG-004](doc/bugs/README.md#bug-004).

## Project guides

- **Development** · [Setup and commands](doc/setup.md) · [Tests and builds](doc/setup.md#useful-checks) · [Coding guide](AGENTS.md)
- **Planning** · [Desktop plan](doc/plan.md) · [Original My desk concept](doc/design/redstein-desk-reference.png)
- **Engineering** · [Bugs and fixes](doc/bugs/README.md) · [Desktop architecture](doc/engineering/architecture.md) · [Backend and storage](doc/engineering/backend.md) · [Finance verification](doc/engineering/finance-review.md#step-720-verification)
