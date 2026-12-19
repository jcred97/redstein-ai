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

**Current limitation.** Completed exchanges are saved locally. The sidebar for reopening them after **New chat** or an app restart is planned for [P3.11.6](../plan.md#p311--workspace-separation). Existing Codex conversations in Ask Redstein still open from its Recents list.

## Planned conversation list

The sidebar will group chats under collapsible project names. **Recents** will show chats across Coding projects. Coding will have its own chat search, archives and drafts. Switching workspaces will leave the current draft and any running reply in place. Returning will restore the last selected project and conversation.

## Moving an existing Codex chat

Existing Codex chats will stay in Ask Redstein unless you explicitly move one to Coding. You’ll select or create a destination Coding project and confirm the move. The same chat will then appear only in that project, with its chat and turn IDs, Codex thread references, saved messages, account and model intact.

The former project, instructions, library files, Canvas documents and permissions will stay in Ask Redstein. Text already included in saved messages will remain part of the conversation. Moving a chat grants no repository access.

FastAPI blocks deletion of a Coding project while it contains chats, including archived chats. See [workspace ownership](../engineering/backend.md#desktop-workspace-ownership).

## Repository tools

[P4](../plan.md#p4--local-repositories-and-coding-agents) will add local repository selection and browsing, followed by context review and explicit approvals for edits and commands. Selecting a repository will send no files.
