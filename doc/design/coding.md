# Coding workspace

Open **Coding** from the navigation rail or the workspace selector below the Ask Redstein composer. Each time you open Coding, the sidebar loads only Coding projects. Each workspace remembers its own sidebar visibility during the session.

Coding keeps your draft in memory. Drafting saves no conversation, sends no model request and grants no access to folders, files or a terminal. For now, start text-only Codex conversations in [Ask Redstein’s ChatGPT mode picker](ask-redstein.md#chatgpt-mode-picker).

## Starting a coding conversation

Type in the message box at the bottom of the window, even before choosing a project. **Enter** adds a new line. **Send** stays disabled. Selecting or creating a project keeps your text. Switch to Ask Redstein and back to return to the same draft and project.

Choose **New chat** at the top to start without a project. To start with a project selected, hover over its name or focus it with the keyboard and choose **… → New chat**. The dots stay visible on touchscreens. If your draft contains text, either shortcut asks before discarding it. Cancel to keep the draft and its current project.

- **Sidebar** · Search to filter the project list. Select a project by clicking its name.
- **Project picker** · Select **Choose project** on the left of the toolbar behind the message box. The menu opens upward. Search for a project and select it. A checkmark identifies the current selection.
- **Create a project** · Choose **+** beside **Projects** or create a project from the picker. Enter a name of up to 80 characters and choose **Create project**. Both paths select the new project automatically.

## Local project settings

Hover over a project or focus it with the keyboard. Choose **… → Local project settings** to open **Edit project**. The current name is selected so you can type a replacement. **Save** becomes available when the trimmed name changes and contains 1–80 characters.

Choose **Save** to update the sidebar and project picker. If another Coding project already uses the name, the dialog keeps your edit so you can correct it. **Cancel**, **×** and **Escape** close the dialog without saving.

Renaming a project preserves your draft and the selected project, even when you edit a different project. Ask Redstein projects can have the same name and remain unchanged. Folder selection is planned for [P4](#repository-tools).

## Planned messaging

[P3.11.5](../plan.md#p311--workspace-separation) will enable text-only Codex messages using your existing ChatGPT sign-in. Sending will require a Coding project. If you try to send without one, the composer will keep your draft and prompt you to choose a project.

The sidebar will group chats under collapsible project names. **Recents** will show chats across Coding projects. Coding will have its own chat search, archives and drafts. Switching workspaces will leave the current draft and any running reply in place. Returning will restore the last selected project and conversation.

## Moving an existing Codex chat

Existing Codex chats will stay in Ask Redstein unless you explicitly move one to Coding. You’ll select or create a destination Coding project and confirm the move. The same chat will then appear only in that project, with its chat and turn IDs, Codex thread references, saved messages, account and model intact.

The former project, instructions, library files, Canvas documents and permissions will stay in Ask Redstein. Text already included in saved messages will remain part of the conversation. Moving a chat grants no repository access.

**Proposed deletion rule.** Block deletion of a Coding project while it contains chats, including archived chats. Move those chats to another Coding project or delete them first. See the [planned enforcement](../engineering/architecture.md#chat-and-coding-workspaces).

## Repository tools

[P4](../plan.md#p4--local-repositories-and-coding-agents) will add local repository selection and browsing, followed by context review and explicit approvals for edits and commands. Selecting a repository will send no files.
