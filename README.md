# Redstein AI

Redstein is a local-first personal assistant. The Windows desktop app is the focus of active development. Its preview combines chat, project documents, read-only repository exploration in Coding and a sample Finance workspace.

## Start here

If you used **Redstein Desk**, check the [Windows profile migration](doc/setup.md#windows-profile) before launching Redstein. For a new installation, start with [backend setup](doc/setup.md#setup) and the [Windows preview](doc/setup.md#windows-desktop-preview).

| Goal | Start | What to expect |
|---|---|---|
| Chat with an API key and work on documents | [Configure an OpenAI API key](doc/setup.md#configure-openai). | [Ask Redstein](doc/design/ask-redstein.md) uses the API key for multi-turn conversations. Projects, chats and saved Canvas documents stay in local SQLite. |
| Chat with your ChatGPT plan | [Sign in with ChatGPT](doc/setup.md#sign-in-with-chatgpt) or [disconnect this PC](doc/setup.md#disconnect-chatgpt) in **Settings → AI connections → OpenAI**. | Reopen a chat from **Recents** to read it offline or continue with the linked account and plan access. Disconnecting ChatGPT keeps your chats and OpenAI API key. |
| Organize GGUF files | Open [Settings → AI connections → Local](doc/setup.md#local-model-library) and select **Add GGUF** or **Discover Ollama models**. | Register files in place, rename, categorize or relink them. Removing an entry keeps the file on disk. |
| Keep model weights independently of Ollama | [Copy to Redstein](doc/setup.md#copy-an-ollama-model-to-redstein) in the local model library. | Save a verified GGUF in a folder you choose. Existing llama.cpp chats keep the same library entry. |
| Chat with llama.cpp | Select [Load model](doc/setup.md#chat-with-llamacpp) beside an available model. | Choose CPU or NVIDIA CUDA, then select the model labeled **llama.cpp** in a new Ask Redstein or Coding chat. |
| Continue an Ollama chat | [Load matching weights and review the copy](doc/setup.md#continue-an-ollama-chat-in-llamacpp). | Keep the original conversation and continue in a separate llama.cpp chat in the same workspace and project. |
| Start a Coding chat | In [Coding](doc/design/coding.md#starting-a-coding-conversation), choose **New chat** beside an existing project or **+** beside **Projects** to create one. | Creating a project opens a blank chat. Return to unsent text through [Search projects → Drafts](doc/design/coding.md#finding-a-conversation). |
| Try Finance | Select **Finance**. | [Manual entry and local receipt scanning](doc/guides/finance.md) work without an API key. Most sample changes disappear when you close the window. Use **Export Expenses** to keep a copy. |

**Reply length.** Ask Redstein defaults to brief answers across connections. Ask for a walkthrough when you want more detail. The [live comparisons](doc/engineering/ask-verbosity.md) show how much reply length varies by model.

**Windows requirements.** The Windows package includes Codex for OpenAI-powered Coding and legacy Codex chats. Ordinary Ask Redstein chats run without Codex. The preview now bundles [llama.cpp for CPU and NVIDIA CUDA](doc/setup.md#windows-local-inference-bundle) for desktop chat. [Ollama](doc/setup.md#installed-ollama-models) remains available for its own models and conversations. See the [local inference trials](doc/engineering/local-inference.md) for performance and memory results.

**Document exports.** [Export a chat or reply](doc/design/ask-redstein.md#step-81131--chat-and-reply-export) as Word, PDF or Markdown. In [Canvas](doc/design/ask-redstein.md#step-81132--canvas-export), choose **Export document** to download a copy with unsaved edits. Use **Ctrl+S** to save those edits in the project.

## Legacy browser app

**Development paused.** You can still [run the browser app](doc/setup.md#run-locally) for [local chat with Ollama](doc/guides/web.md). It keeps its own chat history and saved memories. You can manage memories while Ollama is stopped. On narrow screens, use Tab to reach Memory or widen the window. See [BUG-004](doc/bugs/README.md#bug-004).

## Project guides

**Complete · [P3.10.1, Codex shutdown retries](doc/plan.md#p3--codex-chat).** Redstein retries a stalled shutdown once and lets you retry manually if Codex stays open. If the server stops unexpectedly, Redstein [restores your draft](doc/setup.md#recover-an-interrupted-codex-reply) and waits for you to send again.

The [Codex engine](doc/engineering/architecture.md#codex-engine) runs in Electron. Ask Redstein and Coding share a compact composer and a ChatGPT sign-in while remembering separate model choices. [Disconnecting this PC](doc/setup.md#disconnect-chatgpt) removes the session and keeps the installation’s client ID for the next sign-in. Existing Codex conversations remain in Ask Redstein.

**Complete · [P3.11.6.1, model selection](doc/plan.md#p311--workspace-separation).** Redstein loads the configured Codex and API model lists once at startup. Both workspaces show shared API models in Codex order with matching names. New Coding drafts restore your account’s saved Codex model when it appears in the [session catalog](doc/setup.md#load-the-codex-model-catalog).

In [Coding](doc/design/coding.md#sending-a-message), choose or create a project. Under **Codex**, choose **Codex** for your ChatGPT plan or **API** for your saved OpenAI API key. Choose **Local** for standard Ollama models or **Uncensored** for Uncensored or Abliterated models. Press **Enter** to send or **Shift+Enter** for a new line.

After a reply saves, click the model name to [switch models on the same connection](doc/design/coding.md#model-switching-in-coding). The next message shows a model change notice. Reopening the chat restores the latest saved model. To change connections, start a new chat. You can also [move a saved Codex chat](doc/design/coding.md#moving-an-existing-codex-chat) from Ask Redstein.

**[P3.11.7 workspace verification](doc/setup.md#p3117-workspace-verification) is complete.** Navigation, background replies, restart and interruption recovery passed in isolated Electron tests with simulated providers, storage and input events.

ChatGPT, OpenAI API and Ollama use the [same Redstein assistant identity](doc/engineering/architecture.md#shared-assistant-identity). Ask “Who are you?” for the assistant’s name or “Which model are you using?” for the selected model.

In a new chat, [choose an OpenAI API or ChatGPT model](doc/design/ask-redstein.md#step-814--model-and-intelligence-dropdowns). Open the model picker to check the connection. Redstein remembers each ChatGPT account’s model and intelligence preferences. The [live ChatGPT check](doc/setup.md#live-chatgpt-connection-check) sends one test prompt using plan access. You can [stop a ChatGPT reply](doc/design/ask-redstein.md#step-816--reply-activity) and keep the visible text. [Follow-ups](doc/setup.md#verify-chatgpt-follow-ups) include completed exchanges from the same chat. Stopped replies stay in memory until exit. Redstein creates [ChatGPT titles locally](doc/setup.md#verify-local-chatgpt-titles) without an extra AI request.

**Response speed.** [Choose a speed](doc/setup.md#response-speed-in-ask-redstein-and-coding) in either workspace. [P3.11.8 speed verification](doc/setup.md#p3118-speed-verification) is complete. Both GPT-6.2 Sol Fast requests succeeded. Direct ChatGPT reported Standard. Coding returned no tier (Unreported). Neither plan catalog advertised Ultrafast for the tested account.

**[P3.11.9 · Reply statistics](doc/setup.md#p3119-reply-statistics-verification) is complete.** Completed replies show available token counts, rates and timing in both workspaces. OpenAI replies also show requested and reported speeds. Statistics stay in memory until restart.

**[P3.11.10 · Standard Local in Coding](doc/setup.md#p31110-standard-local-verification) is complete.** The live Llama 3.1 check confirmed that a saved Coding conversation continues locally after restart. Use [Draft in Canvas](doc/design/ask-redstein.md#step-81133--ai-generated-documents) to turn a project discussion into an editable document. Open local files in [My desk](doc/design/file-viewer.md).

In Coding, use the [project menu](doc/design/coding.md#project-menu) to pin a project, move it to a section, archive its chats or remove it. Open [Local project settings](doc/design/coding.md#local-project-settings) to change the name, choose an icon or emoji and manage source folders. Redstein [saves these settings locally](doc/design/coding.md#where-project-settings-are-saved). Select a project and choose **Files** to browse its [local file tree](doc/design/coding.md#local-file-tree) on the right without sharing files with a model.

Ask **What can you say about this repo?** in Coding or type a question and choose [Explore](doc/design/coding.md#explore-a-repository). Check the source folders and choose **Explore locally** to find relevant files. You can also [attach files manually](doc/design/coding.md#attach-files-to-a-coding-draft).

By default, check the destination and file text, then choose **Send with files**. ChatGPT and API connections share the approved paths and text with OpenAI. Ollama processes them locally. Attachments apply to one turn. Saved replies can quote file contents.

With **Codex via ChatGPT**, you can let Codex choose what to read in the checked folders. Choose [Allow once or Trust this project](doc/design/coding.md#repository-access-permissions) and confirm cloud sharing. Codex can list folders, search and read files. It cannot edit files or run commands. [Live verification is in progress](doc/setup.md#p442362-live-codex-exploration).

Expand the [activity row](doc/design/coding.md#agent-activity) above a Coding reply to see elapsed times for project checks, attachment checks, generation and saving. **Reply saved** confirms local storage. If you see **Save failed**, choose **Retry saving reply** to save the existing reply without contacting the model again. If you see **Request failed**, expand it beside the restored draft before editing.

The [read-only repository tools](doc/engineering/architecture.md#read-only-repository-tools) can list folders, read line ranges and search code in Electron. [Verification](doc/setup.md#p4422-repository-tool-verification) uses a simulated provider. Live model-directed browsing is the next step.

You can [draft a follow-up](doc/design/coding.md#sending-a-message) while Coding replies. Send becomes available after **Finishing…** clears. Right-click a saved chat to [manage it](doc/design/coding.md#finding-a-conversation). Drag the dividers beside Projects, Files, chat history or Canvas to [resize each panel independently](doc/setup.md#desktop-workspace-checks).

In Ask Redstein, [warnings and recovery actions](doc/design/ask-redstein.md#warnings-and-recovery) appear below the message box. If the [conversation is too long](doc/setup.md#chatgpt-conversation-limits), Redstein keeps your draft. [Manage usage](doc/setup.md#chatgpt-model-availability-and-usage) opens ChatGPT usage settings in your browser.

[New chats default to ChatGPT](doc/setup.md#default-chatgpt-selection) when you have plan access and no previous connection choice or saved API model. You can [switch ChatGPT models mid-conversation](doc/design/ask-redstein.md#step-814--model-and-intelligence-dropdowns) while keeping the saved history and linked account.

For [local text chat](doc/setup.md#installed-ollama-models), choose an installed Ollama model under **Local** or **Uncensored**. In Ask Redstein, switch between standard Local and cloud models in a text conversation to keep its history. Sending with an **Uncensored** or **Abliterated** model permanently limits that conversation to local models, even if you stop the reply. Choose **New chat** to use cloud models again.

The [desktop architecture cleanup](doc/engineering/architecture.md#architecture-cleanup) is complete. [Dependency checks](doc/engineering/architecture.md#automated-dependency-checks) run with the desktop tests and before production builds.

- **Development** · [Setup and commands](doc/setup.md) · [Tests and builds](doc/setup.md#useful-checks) · [Coding guide](AGENTS.md)
- **Planning** · [Desktop plan](doc/plan.md) · [Shared conversation storage](doc/engineering/architecture.md#conversation-metadata) · [Ask Redstein and legacy Codex chats](doc/design/ask-redstein.md#chatgpt-mode-picker) · [Original My desk concept](doc/design/redstein-desk-reference.png)
- **Engineering** · [Bugs and fixes](doc/bugs/README.md) · [Desktop architecture](doc/engineering/architecture.md) · [Codex capability comparison](doc/engineering/codex-capability-comparison.md) · [Backend and storage](doc/engineering/backend.md) · [Finance verification](doc/engineering/finance-review.md#step-720-verification)
