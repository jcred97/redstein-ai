# Redstein AI

Redstein is a local-first personal assistant for Windows. The desktop preview includes Ask Redstein, Coding, My desk and a Finance workspace with sample data.

## Start here

- **Windows x64 preview** — Keep the [unpacked application folder](doc/setup.md#windows-python-bundle) together in a writable location and open `Redstein.exe`. Python and backend dependencies are included. If you used Redstein Desk, read the [Windows profile migration guide](doc/setup.md#windows-profile) before launching.
- **Development from source** — Follow [backend setup](doc/setup.md#setup), then [build and run the desktop preview](doc/setup.md#windows-desktop-preview). Rebuild after pulling renderer changes. Starting the preview reuses the last build.

## Choose a chat connection

| Connection | Getting started | Where requests go |
|---|---|---|
| Local or Uncensored | [Download a default model or add a GGUF file](doc/setup.md#local-model-library). Select it in a new chat and press **Send** to load it. | [llama.cpp runs on this PC](doc/setup.md#chat-with-llamacpp). Sending with either local category permanently restricts that chat to local models, even if you stop the reply. |
| ChatGPT | [Sign in with ChatGPT](doc/setup.md#sign-in-with-chatgpt) in **Settings → AI connections → OpenAI**. | OpenAI uses your eligible plan allowance. [Disconnecting this PC](doc/setup.md#disconnect-chatgpt) keeps saved chats and the API key. |
| OpenAI API | [Configure an API key](doc/setup.md#configure-openai) and select an API model. | OpenAI bills API usage separately from your ChatGPT plan. |

On first launch, you can install Gemma 4 12B IT QAT for **Local**, Qwen 3.5 9B Uncensored for **Uncensored**, or both. You can also skip setup and add models later in **Settings → AI connections → Local → Chat models**.

You can [work in several chats](doc/verification/desktop.md#simultaneous-chats) while replies are running. Codex can answer different chats at the same time. Chats sharing a [loaded local model](doc/setup.md#chat-with-llamacpp) take turns. **Stop** affects only the selected chat and keeps visible partial text in memory until exit.

Redstein saves completed exchanges in [local SQLite storage](doc/setup.md#local-data). If saving fails, [retry the save](doc/verification/desktop.md#m3-reply-saving-checks) without sending another model request.

## Ask Redstein

Start a chat without a project or reopen one from [Active chats](doc/design/ask-redstein.md#step-818--conversation-management). [Settings → Profile](doc/design/ask-redstein.md#local-profile-and-personalization) saves optional details on this PC and updates your displayed name. Local and Uncensored Ask chats automatically use relevant saved details on this PC.

| Task | How to do it |
|---|---|
| Ask about a file | In a local chat, [attach text](doc/setup.md#attach-text-to-a-local-message), [compare PDFs or Word documents](doc/setup.md#compare-local-documents) or [total spreadsheet cells](doc/setup.md#total-a-local-spreadsheet-range). Attachments apply to one message. Saved replies can quote them. |
| Ask about an image | [Paste a screenshot](doc/design/ask-redstein.md#step-819--chat-attachments). ChatGPT and API chats save the image. Local chats can [use a matching vision projector](doc/setup.md#vision-projectors) or [read printed English text](doc/setup.md#read-printed-text) for one message. |
| Write and export | Type “Open a canvas” or choose **Open reply in canvas**. [Save documents locally](doc/design/ask-redstein.md#step-8113--canvas) or export [current edits](doc/design/ask-redstein.md#step-81132--canvas-export), [chats or replies](doc/design/ask-redstein.md#step-81131--chat-and-reply-export) as Word, PDF or Markdown. |
| Generate and edit images | Set up [local image generation](doc/setup.md#local-image-generation) or use the [OpenAI API](doc/setup.md#openai-image-generation). Edit and export a PNG in [Image Canvas](doc/design/ask-redstein.md#image-canvas). |

## Coding

[Choose or create a project](doc/design/coding.md#starting-a-coding-conversation) before sending. Use Codex through ChatGPT or the API, or select Local or Uncensored. Older Codex chats stay in Ask Redstein until you [move them](doc/design/coding.md#moving-an-existing-codex-chat).

1. Add source folders in [Local project settings](doc/design/coding.md#local-project-settings). Browsing the [file tree](doc/design/coding.md#local-file-tree) shows names without sharing file contents.
2. [Attach files](doc/design/coding.md#attach-files-to-a-coding-draft) or choose [Explore](doc/design/coding.md#explore-a-repository). By default, review the destination and selected text before choosing **Send with files**. Cloud connections send approved paths and text to OpenAI. Local models process them on this PC.
3. For **Codex via ChatGPT**, [Allow once or Trust this project](doc/design/coding.md#repository-access-permissions) plus separate cloud consent lets Codex list, search and read within selected folders. It cannot edit files or run commands. Expand [activity](doc/design/coding.md#agent-activity) to see what happened.

## My desk and Finance

- [My desk](doc/design/file-viewer.md) opens local files without attaching them to chat. Save edits to a copy before closing.
- [Finance](doc/guides/finance.md) supports manual entry and local receipt scanning without an API key. Most sample changes disappear when you close the window. Use **Export Expenses** to keep a copy.

## Project guides

| Looking for | Read |
|---|---|
| Workspace guides | [Ask Redstein](doc/design/ask-redstein.md) · [Coding](doc/design/coding.md) · [My desk](doc/design/file-viewer.md) · [Finance](doc/guides/finance.md) |
| Current priorities and deferred work | [Desktop plan](doc/plan.md) · [Ask Redstein roadmap](doc/plan.md#proposed-ask-redstein-tasks) · [Coding roadmap](doc/plan.md#p4--local-repositories-and-coding-agents) |
| Development and testing | [Contributor instructions](AGENTS.md) · [Setup and troubleshooting](doc/setup.md) · [Tests and builds](doc/setup.md#useful-checks) · [Bugs and fixes](doc/bugs/README.md) |
| Verification | [Desktop workspaces and documents](doc/verification/desktop.md) · [Coding and repository access](doc/verification/coding.md) · [Provider connections](doc/verification/providers.md) |
| Implementation | [Desktop architecture](doc/engineering/architecture.md) · [Backend and storage](doc/engineering/backend.md) · [Local chat rollout and model catalog](doc/engineering/local-chat-rollout.md) · [Local inference](doc/engineering/local-inference.md) |
| Design history | [Original My desk concept](doc/design/redstein-desk-reference.png) · [Sidebar and Canvas changes](doc/verification/desktop.md#recent-verification-results) |
| Experiments and review records | [Reply length comparisons](doc/research/ask-verbosity.md) · [Codex capability comparison](doc/research/codex-capability-comparison.md) · [Code health audit](doc/engineering/code-health.md) · [Finance review](doc/research/finance-review.md) |
