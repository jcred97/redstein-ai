# Coding workspace

Open **Coding** from the navigation rail or the workspace selector below the Ask Redstein composer. Each time you open Coding, the sidebar loads only Coding projects. Each workspace remembers its own sidebar visibility during the session.

Coding supports text-only conversations through Codex with your ChatGPT sign-in or saved OpenAI API key, and through Local or Uncensored with Ollama. Drafts stay in memory. Opening Coding or choosing a project makes no model request and grants no access to folders, files or a terminal.

## Starting a coding conversation

Coding and Ask Redstein share Coding’s compact message box. It scales up to 864 px wide and uses 14 px text for the message and model name, with a 34 px send or stop button. In Coding, the **+** to the left of the model is disabled because conversations are text-only. The **+** beside **Projects** creates a project.

Type a draft before or after choosing a project. Use **Shift+Enter** for a new line. Selecting or creating a project keeps your text. Switch to Ask Redstein and back to return to the same draft or follow a reply in progress.

To start a new chat, hover over a project or focus it with the keyboard and choose **… → New chat**. The dots stay visible on touchscreens. If your draft contains text, Redstein asks before discarding it. Cancel to keep the draft and its current project.

- **Sidebar** · Search to filter the project list. Select a project by clicking its name.
- **Project picker** · Select **Choose project** on the left of the toolbar behind the message box. The menu opens upward. Search for a project and select it. A checkmark identifies the current selection.
- **Create a project** · Choose **+** beside **Projects** or create a project from the picker. Enter a name of up to 80 characters and choose **Create project**. Both paths select the new project automatically.

## Local project settings

Hover over a project or focus it with the keyboard. Choose **… → Local project settings** to open **Edit project**. The current name is selected so you can type a replacement. **Save** becomes available when the trimmed name changes and contains 1–80 characters.

Choose **Save** to update the sidebar and project picker. If another Coding project already uses the name, the dialog keeps your edit so you can correct it. **Cancel**, **×** and **Escape** close the dialog without saving.

Renaming a project preserves your draft and the selected project, even when you edit a different project. Ask Redstein projects can have the same name and remain unchanged. Folder selection is planned for [P4](#repository-tools).

## Sending a message

Redstein loads the Codex and API model lists once at startup for connected accounts. This sends no prompt. Choose a project and open **Select model**. Switching tabs, chats or workspaces reuses those lists. Choose **Refresh** to check for changes or **Retry** after a failed lookup.

- **Codex** (OpenAI logo) has two connections. Both use names like **GPT-6.2 Astra**. Shared models appear in Codex order, followed by API-only models on the API tab. If the Codex list is unavailable, the API tab keeps its own order.
  - **Codex** uses your ChatGPT plan.
  - **API** lists models available through your saved OpenAI API key. Sending uses API billing. Redstein never switches between connections on failure.
- **Local** lists installed standard Ollama models. Embedding models are disabled.
- **Uncensored** (devil icon) lists [installed local Ollama models](../setup.md#installed-ollama-models) in this category. Once the local-only lock succeeds, the chat stays local even if the reply fails or you stop it. Start a new chat to use Codex.

The composer shows the model, intelligence level when supported, and speed. To check which connection a new chat will use, reopen the model picker before sending.

[Reply statistics](ask-redstein.md#reply-statistics) appear under completed replies and stay in memory until restart. In the [P3.11.9 live checks](../setup.md#p3119-reply-statistics-verification), Codex showed **Fast requested · Unreported** because it omitted the applied tier. Local and Uncensored replies show Ollama generation speed, output tokens and timing when available.

New drafts use the last model you chose under **Codex → Codex** for this account if it is still listed. Ask Redstein remembers its own ChatGPT model separately. Changing the default leaves other drafts and saved chats on their own models. After a restart, Redstein restores your choice when the startup lookup finishes. If a draft’s model disappears or you switch accounts, choose an available model before sending.

**Send** requires a project, a model and a nonempty message. Press **Enter** or **Send** to use the selected model. Redstein verifies the project before sending. If the project is unavailable, your draft stays in the composer.

After the first saved reply, the project, connection and model stay fixed. Follow-ups use this chat’s completed exchanges. Use **New chat** to change projects or models. [Stopping a reply](../setup.md#stop-a-codex-reply) keeps visible partial text in memory. If saving fails, **Retry saving reply** writes the same exchange without sending it again.

## Standard Local support

**[P3.11.10](../plan.md#standard-local-in-coding) · Complete.** See the [live Llama 3.1 results](../setup.md#p31110-standard-local-verification). Choose **Select model → Local** and [check the conversation after restart](../setup.md#check-standard-local-in-coding). Redstein verifies the Coding project before sending and saving. If the selected model is unavailable, the draft stays in the composer. Redstein never switches to a cloud provider automatically.

## Finding a conversation

The sidebar groups chats under **Projects**. Expand a project with its arrow and select a title to reopen the saved conversation. The project, connection, model and completed exchanges return. To continue a plan chat, sign in with the original ChatGPT account. API chats require a saved key with model access. Local and Uncensored chats require the selected model to be installed locally in Ollama.

Select the magnifying glass beside **Projects**. The **Search in** dropdown defaults to **Projects** for filtering project names. Choose a chat list to search by title. Press **Escape** in the search box to return to the project list.

- **Recents** shows active chats across all Coding projects.
- **Archived** shows chats you set aside with **Archive chat**. Open one and choose **Unarchive chat** to return it to Recents and its project.
- **Drafts** keeps unsent text in memory while you switch chats or workspaces. Drafts disappear on restart. Background replies stay in their own chat.

**Export chat** downloads the saved conversation. **Export reply** saves one answer. Leaving the workspace closes the dialog and cancels pending downloads.

## Moving an existing Codex chat

In Ask Redstein, open **… → Move to Coding** on a saved Codex conversation. Choose a Coding project or select **+ New project…** and create one. Creating the destination saves the project immediately. The chat stays in Ask Redstein until you select **Move chat**.

Wait for replies to finish saving and finish or clear any unsent draft first. A stopped partial reply stays in memory and blocks the move until restart.

After confirmation, the conversation opens in Coding with its original chat and turn IDs, Codex thread references, saved messages, account, model and archive state. Its former project, instructions, library files, Canvas documents and permissions stay in Ask Redstein. Text already included in saved messages remains part of the conversation. Moving a chat grants no repository access.

FastAPI blocks deletion of a Coding project while it contains chats, including archived chats. See [workspace ownership](../engineering/backend.md#desktop-workspace-ownership).

## Repository tools

[P4](../plan.md#p4--local-repositories-and-coding-agents) will add local repository selection and browsing, followed by context review and explicit approvals for edits and commands. Selecting a repository will send no files.
