# Coding workspace

Open **Coding** from the navigation rail or the workspace selector below the Ask Redstein composer. Each time you open Coding, the sidebar loads only Coding projects. Each workspace remembers its own sidebar visibility during the session.

Choose **+** beside **Projects**, enter a name of up to 80 characters and choose **Create project**. The project appears in the list. [P3.11.4.3](../plan.md#p311--workspace-separation) will add project selection and **New chat** shortcuts. For now, **New chat** and search are disabled.

Opening Coding starts no model request and grants no access to folders, files or a terminal. Start text-only Codex conversations in [Ask Redstein’s ChatGPT mode picker](ask-redstein.md#chatgpt-mode-picker).

## Starting a coding conversation

Later in P3.11, every Coding conversation will belong to a Coding project. You’ll have two ways to start.

- Choose **New chat** at the top of Coding to draft a task. Select or create a Coding project before sending.
- Choose **New chat** beside a project to start with that project selected.

Use **Choose project** to search Coding projects or create one. If you try to send without a project, the composer will keep your draft and prompt you to choose one. The sidebar will group chats under collapsible project names. **Recents** will show chats across Coding projects.

Choose a Codex model using your existing ChatGPT sign-in. The first version will support text only. A Coding project will organize conversations without connecting to a local repository.

Coding will have its own projects, Recents, search results, archived chats and drafts. The composer, transcript and Stop control will work like those in Ask Redstein. Switching workspaces will leave the current draft and any running reply in place. Returning will restore the last selected project and conversation.

## Moving an existing Codex chat

Existing Codex chats will stay in Ask Redstein unless you explicitly move one to Coding. You’ll select or create a destination Coding project and confirm the move. The same chat will then appear only in that project, with its chat and turn IDs, Codex thread references, saved messages, account and model intact.

The former project, instructions, library files, Canvas documents and permissions will stay in Ask Redstein. Text already included in saved messages will remain part of the conversation. Moving a chat grants no repository access.

**Proposed deletion rule.** Block deletion of a Coding project while it contains chats, including archived chats. Move those chats to another Coding project or delete them first. See the [planned enforcement](../engineering/architecture.md#chat-and-coding-workspaces).

## Repository tools

[P4](../plan.md#p4--local-repositories-and-coding-agents) will add local repository selection and browsing, followed by context review and explicit approvals for edits and commands. Selecting a repository will send no files.
