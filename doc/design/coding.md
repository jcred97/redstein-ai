# Coding workspace

Open **Coding** from the navigation rail or the workspace selector below the Ask Redstein composer. Each time you open Coding, the sidebar loads only Coding projects. Each workspace remembers its own sidebar visibility during the session.

Coding currently lets you set up a draft locally. There’s no message box yet. Choosing a project or starting a draft saves no chat, sends no request to a model and grants no access to folders, files or a terminal. For now, start text-only Codex conversations in [Ask Redstein’s ChatGPT mode picker](ask-redstein.md#chatgpt-mode-picker).

## Starting a coding conversation

Choose **New chat** at the top of Coding to start without a project. This clears any previous selection. Choose **New chat** beside a project to start with it selected.

- **Sidebar** · Search to filter the project list. Select a project by clicking its name.
- **Project picker** · Open **Choose project** at the bottom to search and select a project. A checkmark identifies the current selection.
- **Create a project** · Choose **+** beside **Projects** or create a project from the picker. Enter a name of up to 80 characters and choose **Create project**. Both paths select the new project automatically.

## Planned messaging

[P3.11.4.4](../plan.md#p311--workspace-separation) will add the shared composer and transcript for drafts. P3.11.5 will enable text-only Codex messages using your existing ChatGPT sign-in. Sending will require a Coding project. If you try to send without one, the composer will keep your draft and prompt you to choose a project.

The sidebar will group chats under collapsible project names. **Recents** will show chats across Coding projects. Coding will have its own chat search, archives and drafts. Switching workspaces will leave the current draft and any running reply in place. Returning will restore the last selected project and conversation.

## Moving an existing Codex chat

Existing Codex chats will stay in Ask Redstein unless you explicitly move one to Coding. You’ll select or create a destination Coding project and confirm the move. The same chat will then appear only in that project, with its chat and turn IDs, Codex thread references, saved messages, account and model intact.

The former project, instructions, library files, Canvas documents and permissions will stay in Ask Redstein. Text already included in saved messages will remain part of the conversation. Moving a chat grants no repository access.

**Proposed deletion rule.** Block deletion of a Coding project while it contains chats, including archived chats. Move those chats to another Coding project or delete them first. See the [planned enforcement](../engineering/architecture.md#chat-and-coding-workspaces).

## Repository tools

[P4](../plan.md#p4--local-repositories-and-coding-agents) will add local repository selection and browsing, followed by context review and explicit approvals for edits and commands. Selecting a repository will send no files.
