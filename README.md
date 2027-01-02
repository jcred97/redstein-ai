# Redstein AI

Redstein is a local-first personal assistant. The Windows desktop app is the focus of active development. Its preview combines chat, a local Canvas document library, read-only repository exploration in Coding and a sample Finance workspace.

## Start here

If you used **Redstein Desk**, check the [Windows profile migration](doc/setup.md#windows-profile) before launching Redstein. The [Windows x64 package](doc/setup.md#windows-python-bundle) includes Python and the backend dependencies. Keep the whole folder together in a writable location and open `Redstein.exe`. For development from source, follow [backend setup](doc/setup.md#setup) and the [Windows preview](doc/setup.md#windows-desktop-preview).

| Goal | Start | What to expect |
|---|---|---|
| Chat with an API key and work on documents | [Configure an OpenAI API key](doc/setup.md#configure-openai). | [Ask Redstein](doc/design/ask-redstein.md) uses the API key for multi-turn conversations. Chats stay in local SQLite. |
| Chat with your ChatGPT plan | [Sign in with ChatGPT](doc/setup.md#sign-in-with-chatgpt) or [disconnect this PC](doc/setup.md#disconnect-chatgpt) in **Settings → AI connections → OpenAI**. | Reopen a chat from **Active chats** to read it offline or continue with the linked account and plan access. Disconnecting ChatGPT keeps your chats and OpenAI API key. |
| Manage local chat models | Open [Settings → AI connections → Local → Chat models](doc/setup.md#local-model-library). | Download the defaults, or use **Add GGUF** to register your own files in place. Removing an entry keeps the file on disk. |
| Ask about a screenshot | In Ask Redstein, select a model, [paste the image](doc/design/ask-redstein.md#step-819--chat-attachments) and type a question. | **ChatGPT** and **API** save images in the chat. **Local** and **Uncensored** use them on this PC for one message with a [vision projector](doc/setup.md#vision-projectors). |
| Generate images with OpenAI | [Use an OpenAI API chat](doc/setup.md#openai-image-generation) in Ask Redstein. | Generate a 1024 by 1024 PNG in Canvas. API billing is separate from the ChatGPT plan. |
| Generate images locally | [Choose image models](doc/setup.md#local-image-generation) in the second setup dialog or later in Settings → AI connections → Local → Image tools. | Ask Redstein opens generated images in Canvas for editing and PNG export. |
| Ask about a local file | [Attach files](doc/setup.md#attach-text-to-a-local-message) in Ask Redstein with **Local** or **Uncensored**. | Choose up to four text files, [PDF or DOCX documents](doc/setup.md#compare-local-documents) or [CSV and XLSX ranges](doc/setup.md#total-a-local-spreadsheet-range) for one message. Redstein calculates totals on this PC. Only the question and reply stay in the chat. |
| Chat with llama.cpp | Select a model under **Local** or **Uncensored** and press **Send**. | When RAM is low, Redstein can [split Gemma or Qwen between CPU and NVIDIA GPU](doc/setup.md#test-a-local-model). You can also choose CPU or CUDA in Settings. |
| Start a Coding chat | In [Coding](doc/design/coding.md#starting-a-coding-conversation), choose **New chat** beside an existing project or **+** beside **Projects** to create one. | Creating a project opens a blank chat. Return to unsent text through [Search projects → Drafts](doc/design/coding.md#finding-a-conversation). |
| Try Finance | Select **Finance**. | [Manual entry and local receipt scanning](doc/guides/finance.md) work without an API key. Most sample changes disappear when you close the window. Use **Export Expenses** to keep a copy. |

**[Ask Redstein sidebar](doc/design/ask-redstein.md#step-818--conversation-management)** opens on **Active chats**, newest first. Use the pencil to start a chat, the magnifying glass to search titles and **…** for chat actions. The dropdown also shows all, archived or pinned chats. Ask Redstein works without a project. Coding still requires one.

**Ask Redstein local defaults.** On first launch, [choose chat models](doc/setup.md#local-model-library) before setting up image tools. Install Gemma 4 12B IT QAT for **Local**, Qwen 3.5 9B Uncensored for **Uncensored**, or both. Redstein verifies the downloads and installs them beside the app. Ask loads the selected model on **Send**. You can skip either step. See the [model files and rollout](doc/engineering/local-chat-rollout.md).

**Local image attachments.** In Ask Redstein, [ask about a photo, chart or screenshot](doc/setup.md#understand-image) with Local Gemma or Uncensored Qwen. Each default download includes its matching [vision projector](doc/setup.md#vision-projectors). You can also [read and correct printed English text](doc/setup.md#read-printed-text) offline without a projector. [Combine both modes](doc/setup.md#retry-a-local-image-message) in one message. PNG, JPEG and WebP images stay on this PC and apply only to that message.

**Reply length.** Ask Redstein defaults to brief answers across connections. Ask for a walkthrough when you want more detail. The [live comparisons](doc/engineering/ask-verbosity.md) show how much reply length varies by model.

**Windows requirements.** The Windows package includes Codex for OpenAI-powered Coding and legacy Codex chats. Ordinary Ask Redstein chats run without Codex. The preview now bundles [llama.cpp for CPU and NVIDIA CUDA](doc/setup.md#windows-local-inference-bundle) for desktop chat. [Older local chats](doc/setup.md#legacy-local-chats) remain readable. See the [local inference trials](doc/engineering/local-inference.md) for performance and memory results.

**[Canvas](doc/design/ask-redstein.md#step-8113--canvas)** opens when you type “Open a canvas” in Ask Redstein or choose **Open reply in canvas** on an answer. Ask “Use Canvas to write a plan” for an editable draft. Long structured documents and code can also open automatically. Save documents locally and reopen them from any Ask Redstein chat.

**[Image Canvas](doc/design/ask-redstein.md#image-canvas).** Open a generated image or a rectangular grid of colored square emoji. Draw, erase and resize, then copy the result or download a PNG. The original reply stays in the chat.

**Document exports.** [Export a chat or reply](doc/design/ask-redstein.md#step-81131--chat-and-reply-export) or [download your current Canvas edits](doc/design/ask-redstein.md#step-81132--canvas-export) as Word, PDF or Markdown.

**[Recent desktop changes](doc/design/ask-redstein.md#recent-desktop-changes)** · [Sidebar and Canvas verification](doc/setup.md#recent-verification-results)

**Updating the preview.** If the interface still looks old after pulling changes, [rebuild and reopen the desktop preview](doc/setup.md#windows-desktop-preview). The [three-dot menu fix](doc/bugs/README.md#bug-028) shows how to check the compiled version.

## Project guides

**[Add a local chat model](doc/engineering/local-chat-rollout.md#add-a-local-chat-model)** · Use **Add GGUF** for a file already on your PC. To offer a compatible download in Settings, add one catalog entry under **Local** or **Uncensored**. [Offline checks](doc/engineering/local-chat-rollout.md#catalog-verification) verified multiple models per category while preserving the first-launch defaults.

Both defaults passed [longer conversation checks](doc/engineering/local-chat-rollout.md#l354-longer-conversation-verification) across restarts, model switches and context limits. [Desktop attachment checks](doc/engineering/local-chat-rollout.md#l365-local-attachment-verification) covered all ten formats on Gemma and Qwen.

**M1 is complete.** The [SQLite chat list query](doc/engineering/backend.md#chat-list-query-experiment) now uses an index to find each chat’s latest model. [Tests on fresh and upgraded databases](doc/engineering/backend.md#m1-on-disk-verification) returned identical chat lists in both workspaces.

**M2.1 is complete.** Redstein creates [chat menus](doc/engineering/architecture.md#chat-history-rendering) when you open **More** (…). With 1,000 sample chats, the initial button count fell from 7,002 to 2,002.

**M2.2 is complete.** Ask Redstein renders [the visible sidebar rows and a small buffer](doc/engineering/architecture.md#chat-history-rendering). At 1,200 × 740 pixels, the initial row count fell from 1,000 to 20 and the button count from 2,002 to 42. Search still covers every title in the current filter.

**M2.3 is complete.** Redstein loads [generated image previews](doc/engineering/architecture.md#generated-image-previews) as you scroll. In both desktop test layouts, Redstein initially loaded 2 of 100 sample images. **Copy original image** and **Open image in Canvas** still work before the preview loads.

**M2.4 is complete.** [Both layouts passed the combined checks](doc/engineering/architecture.md#m24-combined-verification) with 2,000 sample chats and 100 image replies. In narrow windows, [Search chats](doc/bugs/README.md#bug-030) keeps the latest reply visible or preserves your place in an earlier reply.

**M3 is complete.** [Every connection saves completed replies only](doc/engineering/architecture.md#m3-reply-saving). Stop keeps visible text in memory until exit. A failed save can be retried without another model request.

Disconnecting or replacing the OpenAI API key [restores pending drafts](doc/bugs/README.md#bug-031) in Ask Redstein. In Coding, [Stop cancels the first local request](doc/bugs/README.md#bug-032) even while Redstein saves the local-only restriction. You can also [reopen an unsaved first reply](doc/design/coding.md#finding-a-conversation) under its project or in Recents.

All four issues reproduced in the [desktop code health audit](doc/engineering/code-health.md) are fixed. [Refreshing OpenAI API models](doc/bugs/README.md#bug-034) in either workspace updates both lists while each chat keeps its own available model.

**[L4.0.3](doc/plan.md#l40-local-profile) is complete.** [Settings → Profile](doc/design/ask-redstein.md#local-profile-and-personalization) now saves eight optional fields [locally in SQLite](doc/engineering/backend.md#local-profile-and-memory-ownership). Saving updates the name and initials in navigation. AI requests do not yet use these fields.

**Planned for Local and Uncensored chats in Ask Redstein.** L4.0.4 will automatically use relevant saved profile details. [L4.1–L4.7](doc/plan.md#l4-persistent-memory-and-chat-history-search) will add automatic saving of useful long-term facts and preferences, recall of relevant memories and past conversations, and manual chat search. You’ll be able to review, edit or delete memories and start a temporary chat without personalization. These features stay on this PC and exclude Coding and cloud connections.

The [Ask Redstein roadmap](doc/plan.md#proposed-ask-redstein-tasks) continues with [L5 recovery and backups](doc/plan.md#l5-draft-recovery-and-local-backups) and the [L6 30-day trial](doc/plan.md#l6-30-day-trial). The trial review will help decide when to resume Coding. [L3.7 offline Windows package verification](doc/plan.md#l37-offline-windows-package-verification) comes last.

**Complete · [P3.10.1, Codex shutdown retries](doc/plan.md#p3--codex-chat).** Redstein retries a stalled shutdown once and lets you retry manually if Codex stays open. If the server stops unexpectedly, Redstein [restores your draft](doc/setup.md#recover-an-interrupted-codex-reply) and waits for you to send again.

The [Codex engine](doc/engineering/architecture.md#codex-engine) runs in Electron. Ask Redstein and Coding share a compact composer and a ChatGPT sign-in while remembering separate model choices. [Disconnecting this PC](doc/setup.md#disconnect-chatgpt) removes the session and keeps the installation’s client ID for the next sign-in. Existing Codex conversations remain in Ask Redstein.

**Complete · [P3.11.6.1, model selection](doc/plan.md#p311--workspace-separation).** Redstein loads the configured Codex and API model lists once at startup. Both workspaces show shared API models in Codex order with matching names. New Coding drafts restore your account’s saved Codex model when it appears in the [session catalog](doc/setup.md#load-the-codex-model-catalog).

In [Coding](doc/design/coding.md#sending-a-message), choose or create a project. Under **Codex**, choose **Codex** for your ChatGPT plan or **API** for your saved OpenAI API key. Choose an installed model under **Local** or **Uncensored**. Redstein loads it on Send. You can switch between both local categories in the same chat. Press **Enter** to send or **Shift+Enter** for a new line.

After a Codex reply saves, click the model name to [switch models on the same connection](doc/design/coding.md#model-switching-in-coding). The next message shows a model change notice. Reopening the chat restores the latest saved model. To change connections, start a new chat. You can also [move a saved Codex chat](doc/design/coding.md#moving-an-existing-codex-chat) from Ask Redstein.

**[P3.11.7 workspace verification](doc/setup.md#p3117-workspace-verification) is complete.** Navigation, background replies, restart and interruption recovery passed in isolated Electron tests with simulated providers, storage and input events.

ChatGPT, OpenAI API and llama.cpp use the [same Redstein assistant identity](doc/engineering/architecture.md#shared-assistant-identity). Ask “Who are you?” for the assistant’s name or “Which model are you using?” for the selected model.

In a new chat, [choose an OpenAI API or ChatGPT model](doc/design/ask-redstein.md#step-814--model-and-intelligence-dropdowns). Open the model picker to check the connection. Redstein remembers each ChatGPT account’s model and intelligence preferences. The [live ChatGPT check](doc/setup.md#live-chatgpt-connection-check) sends one test prompt using plan access. You can [stop a ChatGPT reply](doc/design/ask-redstein.md#step-816--reply-activity) and keep the visible text. [Follow-ups](doc/setup.md#verify-chatgpt-follow-ups) include completed exchanges from the same chat. Stopped replies stay in memory until exit. Redstein creates [ChatGPT titles locally](doc/setup.md#verify-local-chatgpt-titles) without an extra AI request.

**Response speed.** [Choose a speed](doc/setup.md#response-speed-in-ask-redstein-and-coding) in either workspace. [P3.11.8 speed verification](doc/setup.md#p3118-speed-verification) is complete. Both GPT-6.2 Sol Fast requests succeeded. Direct ChatGPT reported Standard. Coding returned no tier (Unreported). Neither plan catalog advertised Ultrafast for the tested account.

**[P3.11.9 · Reply statistics](doc/setup.md#p3119-reply-statistics-verification) is complete.** Completed replies show available token counts, rates and timing in both workspaces. OpenAI replies also show requested and reported speeds. Statistics stay in memory until restart.

**[P3.11.10 · Standard Local in Coding](doc/setup.md#p31110-standard-local-verification) is complete.** The live check confirmed that a saved Coding conversation continues locally after restart. Open local files in [My desk](doc/design/file-viewer.md).

In Coding, use the [project menu](doc/design/coding.md#project-menu) to pin a project, move it to a section, archive its chats or remove it. Open [Local project settings](doc/design/coding.md#local-project-settings) to change the name, choose an icon or emoji and manage source folders. Redstein [saves these settings locally](doc/design/coding.md#where-project-settings-are-saved). Select a project and choose **Files** to browse its [local file tree](doc/design/coding.md#local-file-tree) on the right without sharing files with a model.

Ask **What can you say about this repo?** in Coding or type a question and choose [Explore](doc/design/coding.md#explore-a-repository). Check the source folders and choose **Explore locally** to find relevant files. You can also [attach files manually](doc/design/coding.md#attach-files-to-a-coding-draft).

By default, check the destination and file text, then choose **Send with files**. ChatGPT and API connections share the approved paths and text with OpenAI. llama.cpp processes them locally. Attachments apply to one turn. Saved replies can quote file contents.

With **Codex via ChatGPT**, you can let Codex choose what to read in the checked folders. Choose [Allow once or Trust this project](doc/design/coding.md#repository-access-permissions) and confirm cloud sharing. Codex can list folders, search and read files. It cannot edit files or run commands. [Live verification is in progress](doc/setup.md#p442362-live-codex-exploration).

Expand the [activity row](doc/design/coding.md#agent-activity) above a Coding reply to see elapsed times for project checks, attachment checks, generation and saving. **Reply saved** confirms local storage. If you see **Save failed**, choose **Retry saving reply** to save the existing reply without contacting the model again. If you see **Request failed**, expand it beside the restored draft before editing.

The [read-only repository tools](doc/engineering/architecture.md#read-only-repository-tools) can list folders, read line ranges and search code in Electron. [Verification](doc/setup.md#p4422-repository-tool-verification) uses a simulated provider. Further Coding work is paused while development focuses on Ask Redstein.

You can [draft a follow-up](doc/design/coding.md#sending-a-message) while Coding replies. Send becomes available after **Finishing…** clears. Right-click a saved chat to [manage it](doc/design/coding.md#finding-a-conversation). Drag the dividers beside Coding projects, files or chat history to [resize each panel independently](doc/setup.md#desktop-workspace-checks).

In Ask Redstein, [warnings and recovery actions](doc/design/ask-redstein.md#warnings-and-recovery) appear below the message box. If the [conversation is too long](doc/setup.md#chatgpt-conversation-limits), Redstein keeps your draft. [Manage usage](doc/setup.md#chatgpt-model-availability-and-usage) opens ChatGPT usage settings in your browser.

[New chats default to ChatGPT](doc/setup.md#default-chatgpt-selection) when you have plan access and no previous connection choice or saved API model. You can [switch ChatGPT models mid-conversation](doc/design/ask-redstein.md#step-814--model-and-intelligence-dropdowns) while keeping the saved history and linked account.

For [local text chat](doc/setup.md#chat-with-llamacpp), load a GGUF and choose **Local** or **Uncensored** in a new conversation. Sending with an Uncensored model permanently limits that conversation to local models, even if you stop the reply. Choose **New chat** to use cloud models again.

The [desktop architecture cleanup](doc/engineering/architecture.md#architecture-cleanup) is complete. [Dependency checks](doc/engineering/architecture.md#automated-dependency-checks) run with the desktop tests and before production builds.

- **Development** · [Setup and commands](doc/setup.md) · [Tests and builds](doc/setup.md#useful-checks) · [Coding guide](AGENTS.md)
- **Planning** · [Desktop plan](doc/plan.md) · [Shared conversation storage](doc/engineering/architecture.md#conversation-metadata) · [Ask Redstein and legacy Codex chats](doc/design/ask-redstein.md#chatgpt-mode-picker) · [Original My desk concept](doc/design/redstein-desk-reference.png)
- **Engineering** · [Bugs and fixes](doc/bugs/README.md) · [Desktop architecture](doc/engineering/architecture.md) · [Codex capability comparison](doc/engineering/codex-capability-comparison.md) · [Backend and storage](doc/engineering/backend.md) · [Finance verification](doc/engineering/finance-review.md#step-720-verification)
