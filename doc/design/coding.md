# Coding workspace

**Planned for [P3.11](../plan.md#p311--workspace-separation).** Today, start a text-only Codex conversation in [Ask Redstein’s ChatGPT mode picker](ask-redstein.md#chatgpt-mode-picker).

## Starting a coding conversation

Choose **Coding** from the navigation rail or workspace selector. Start a new conversation, select a Codex model using your existing ChatGPT sign-in and describe the task. The first version will support text only. Opening Coding will grant no access to a local folder, files or terminal.

Coding will have its own projects, Recents, search results, archived chats and drafts. The composer, transcript and Stop control will work like those in Ask Redstein. Switching workspaces will leave the current draft and any running reply in place. Returning will restore the last selected project and conversation.

## Moving an existing Codex chat

Existing Codex chats will stay in Ask Redstein unless you explicitly move one to Coding. The move will update the [workspace assignment](../engineering/architecture.md#chat-and-coding-workspaces) while preserving the chat and turn IDs, Codex thread references, saved messages, account and model. The same chat will then appear in Coding only.

The moved chat will start without a project. Its former project, instructions, library files, Canvas documents and permissions will stay in Ask Redstein. Text already included in saved messages will remain part of the conversation.

## Repository tools

[P4](../plan.md#p4--local-repositories-and-coding-agents) will add local repository selection and browsing, followed by context review and explicit approvals for edits and commands. Selecting a repository will send no files.
