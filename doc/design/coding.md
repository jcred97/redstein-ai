# Coding workspace

Open **Coding** from the navigation rail or the workspace selector below the Ask Redstein composer. Each time you open Coding, the sidebar loads only Coding projects. Each workspace remembers its own sidebar visibility during the session.

Coding uses your ChatGPT sign-in for text-only Codex conversations. Drafts stay in memory. Opening Coding or choosing a project makes no model request and grants no access to folders, files or a terminal.

## Starting a coding conversation

Type a draft before or after choosing a project. Use **Shift+Enter** for a new line. Selecting or creating a project keeps your text. Switch to Ask Redstein and back to return to the same draft or follow a reply in progress.

Choose **New chat** at the top to start without a project. To start with a project selected, hover over its name or focus it with the keyboard and choose **… → New chat**. The dots stay visible on touchscreens. If your draft contains text, either shortcut asks before discarding it. Cancel to keep the draft and its current project.

- **Sidebar** · Search to filter the project list. Select a project by clicking its name.
- **Project picker** · Select **Choose project** on the left of the toolbar behind the message box. The menu opens upward. Search for a project and select it. A checkmark identifies the current selection.
- **Create a project** · Choose **+** beside **Projects** or create a project from the picker. Enter a name of up to 80 characters and choose **Create project**. Both paths select the new project automatically.

## Local project settings

Hover over a project or focus it with the keyboard. Choose **… → Local project settings** to open **Edit project**. The current name is selected so you can type a replacement. **Save** becomes available when the trimmed name changes and contains 1–80 characters.

Choose **Save** to update the sidebar and project picker. If another Coding project already uses the name, the dialog keeps your edit so you can correct it. **Cancel**, **×** and **Escape** close the dialog without saving.

Renaming a project preserves your draft and the selected project, even when you edit a different project. Ask Redstein projects can have the same name and remain unchanged. Folder selection is planned for [P4](#repository-tools).

## Sending a message

Choose a project, then open **Select model** to load the Codex catalog and choose a model. Loading the catalog sends no prompt. **Send** requires a project, a model and a nonempty message. Press **Enter** or **Send** to use your ChatGPT plan. Redstein verifies the project before sending. If the project is unavailable, your draft stays in the composer.

After the first saved reply, the project and model stay fixed. Follow-ups use this chat’s completed exchanges. Use **New chat** to change projects or models. [Stopping a reply](../setup.md#stop-a-codex-reply) keeps visible partial text in memory. If saving fails, **Retry saving reply** writes the same exchange without sending it again.

## Finding a conversation

The sidebar opens in **By project**. Expand a project with its arrow and select a title to reopen the saved conversation. The project, model and completed exchanges return. Sign in with the original ChatGPT account to continue.

- **Recents** shows active chats across all Coding projects. Use **Search chats** to filter titles or **Search projects** to filter project names.
- **Archived** shows chats you set aside with **Archive chat**. Open one and choose **Unarchive chat** to return it to Recents and its project.
- **Drafts** keeps unsent text in memory while you switch chats or workspaces. Drafts disappear on restart. Background replies stay in their own chat.
- **Export chat** downloads the saved conversation. **Export reply** saves one answer. Leaving the workspace closes the dialog and cancels pending downloads.

## Moving an existing Codex chat

In Ask Redstein, open **… → Move to Coding** on a saved Codex conversation. Choose a Coding project or select **+ New project…** and create one. Creating the destination saves the project immediately. The chat stays in Ask Redstein until you select **Move chat**.

Wait for replies to finish saving and finish or clear any unsent draft first. A stopped partial reply stays in memory and blocks the move until restart.

After confirmation, the conversation opens in Coding with its original chat and turn IDs, Codex thread references, saved messages, account, model and archive state. Its former project, instructions, library files, Canvas documents and permissions stay in Ask Redstein. Text already included in saved messages remains part of the conversation. Moving a chat grants no repository access.

FastAPI blocks deletion of a Coding project while it contains chats, including archived chats. See [workspace ownership](../engineering/backend.md#desktop-workspace-ownership).

## Repository tools

[P4](../plan.md#p4--local-repositories-and-coding-agents) will add local repository selection and browsing, followed by context review and explicit approvals for edits and commands. Selecting a repository will send no files.
