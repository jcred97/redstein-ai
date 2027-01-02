# Coding workspace

Open **Coding** from the navigation rail or the workspace selector below the Ask Redstein composer. Each time you open Coding, the sidebar loads only Coding projects. Each workspace remembers its own sidebar visibility during the session.

Drag the right edge of **Projects** to resize the Coding sidebar. Redstein remembers the width locally and makes room for the chat when the window narrows or **Files** opens. Double-click the divider to reset it. With the divider focused, use **Left** or **Right** to adjust the width and **Home** or **End** to reach either limit.

Coding supports messages and [reviewed text files](#send-files-with-a-coding-message) through Codex with your ChatGPT sign-in or saved OpenAI API key, and through Local or Uncensored with [bundled llama.cpp](../setup.md#chat-with-llamacpp). Drafts stay in memory. Opening Coding or choosing a project makes no model request and grants no access to folders, files or a terminal.

## Starting a coding conversation

Coding and Ask Redstein share Coding’s compact message box. It scales up to 864 px wide and uses 14 px text for the message and model name, with a 34 px send or stop button. In Coding, the **+** to the left of the model opens the selected project’s file tree. The **+** beside **Projects** creates a project.

Type a draft before or after choosing a project. Use **Shift+Enter** for a new line. Selecting an existing project keeps your text in the composer. Switch to Ask Redstein and back to return to the same draft or follow a reply in progress.

To start a new chat, hover over a project or focus it with the keyboard and choose the **New chat** icon next to **…**. The controls stay visible on touchscreens. If the current chat is idle, Redstein asks before discarding a draft. Cancel to keep the draft and its current project.

While a reply is running, **New chat** keeps the original reply and any follow-up draft in their chat. Codex can answer different chats at the same time. Chats sharing a [loaded local model](../setup.md#chat-with-llamacpp) take turns. **Stop** affects only the selected chat.

- **Sidebar** · Search to filter the project list. Select a project by clicking its name.
- **Project picker** · Select **Choose project** on the left of the toolbar behind the message box. The menu opens upward. Search for a project and select it. A checkmark identifies the current selection.
- **Create a project** · The **+** beside **Projects** stays available even during a reply. You can also create a project from the picker when it’s available. Enter a name of up to 80 characters and choose **Create project**. Both paths open a blank chat in the new project. Replies continue in the original chat. Find unsent text under **Search projects → Drafts** during the current session.

In **Create project**, click the gray folder beside the name to choose a colored icon or emoji. **Clear** restores the folder. The logo appears in the sidebar and project chooser.

Under **Source folders**, choose **Add** to select a local folder. Use **Add folder** for each additional folder. The first is primary. You can [change the primary folder or remove a selection](#repository-tools) before saving. Folders are optional. **Create project** saves the name, logo and selected paths together. **Cancel** discards the selections and leaves the folders on disk.

## Project menu

Choose **…** beside any Coding project. The menu acts on that project, even if you have a different one open.

| Action | What happens |
|---|---|
| Pin project | Moves the project to **Pinned** at the top of the sidebar. **Unpin project** returns it to its section. |
| Local project settings | Opens [Edit project](#local-project-settings) for the logo, name and source folders. |
| Move to section | Pick a section, choose **New section** to create one, or choose **No section** to ungroup the project. Empty sections disappear. Pinned projects show their section beside their name. |
| Archive chats | After confirmation, moves the project's saved chats to **Archived**. Drafts stay in place. To restore a chat, open it from **Archived** and choose **Unarchive chat**. |
| Remove project | Asks for confirmation and leaves the folders on disk. Projects with saved chats, including archived chats, cannot be removed. |

While the menu has focus, use **P** to pin or unpin, **E** for settings and **A** to open the archive confirmation.

## Local project settings

Choose **… → Local project settings** to open **Edit project**. The current name is selected so you can type a replacement. Enter a name of 1–80 characters and manage the [source folders](#repository-tools).

Click the logo beside the name to search **Icons** and choose a color, or switch to **Emoji**. **Clear** restores the default globe. Press **Escape** to dismiss the picker.

**Save** applies the logo, name and folders together. The saved logo appears in the Coding sidebar and project chooser. If another Coding project already uses the name, the dialog keeps your edits so you can correct it. **Cancel**, the top-right **×** and **Escape** with the picker closed dismiss the editor without saving.

Editing another project preserves the current selection and chat draft. **Remove local project** asks for confirmation before removing the project and settings from Redstein. It leaves folders and files on disk. Projects with saved or archived chats, retained drafts or active replies are protected. Removing a Coding project leaves Ask Redstein chats and saved Canvas documents untouched.

### Where project settings are saved

When you run Redstein from source, look for `data/sqlite/redstein.db` in the Redstein repository. The Windows preview package has its own database under the same relative path in the package folder. Git ignores the database, so pushing or cloning the repository leaves your project settings on the original computer.

Redstein saves the project name, logo, pin, section and ordered folder paths in [SQLite](../engineering/backend.md#coding-project-storage). The first folder is primary. Assigning a folder records its path without copying its contents. The app draws the logo from its built-in icons and emoji, so there is no separate image file to manage.

## Sending a message

Redstein loads the Codex and API model lists once at startup for connected accounts. This sends no prompt. Choose a project and open **Select model**. Switching tabs, chats or workspaces reuses those lists. Choose **Refresh** to check for changes or **Retry** after a failed lookup. Both workspaces share the API list. If your API model disappears, your draft stays intact. Choose an available model to enable **Send** and **Explore** again.

- **Codex** (OpenAI logo) has two connections. Both use names like **GPT-6.2 Astra**. Shared models appear in Codex order, followed by API-only models on the API tab. If the Codex list is unavailable, the API tab keeps its own order.
  - **Codex** uses your ChatGPT plan.
  - **API** lists models available through your saved OpenAI API key. Sending uses API billing. Redstein never switches between connections on failure.
- **Local** lists available Standard models with Gemma 4 12B first when installed.
- **Uncensored** (devil icon) lists available Uncensored models with Qwen 3.5 9B first when installed.

Both local tabs load the selected model on **Send**. Confirm before replacing a loaded model. Once the local-only lock succeeds, the chat stays local even if the reply fails or you stop it. Start a new chat to use Codex.

The composer shows the model and any supported intelligence levels. [Speed](../setup.md#response-speed-in-ask-redstein-and-coding) appears when the model offers more than one speed. To check which connection a new chat will use, reopen the model picker before sending.

[Reply statistics](ask-redstein.md#reply-statistics) appear beside the timestamp when you hover over a completed reply or focus its actions. Local and Uncensored replies show llama.cpp generation speed and output tokens when available. Codex rates are estimates. The [P3.11.9 live checks](../verification/providers.md#p3119-reply-statistics-verification) illustrate how the measurements differ.

New drafts use the last model you chose under **Codex → Codex** for this account if it is still listed. Ask Redstein remembers its own ChatGPT model separately. Changing the default leaves other drafts and saved chats on their own models. After a restart, Redstein restores your choice when the startup lookup finishes. If a draft’s model disappears or you switch accounts, choose an available model before sending.

**Send** requires a project, a model and a nonempty message. Press **Enter** or **Send** to use the selected model. Redstein verifies the project before sending. If the project is unavailable, your draft stays in the composer.

Coding replies default to a concise answer. Ask for a detailed walkthrough when you want one.

You can type your next message while Redstein replies. The complete answer appears as soon as it arrives. Reply activity shows Codex cleanup and saving. **Enter** and **Send** wait until the turn is ready. Nothing sends automatically. If a request fails or you stop it before any text appears, Redstein restores the original prompt above your new draft.

### Agent activity

Expand the activity row above a Coding reply to see each reported step and the time since the request started. A turn with confirmed attachments includes a file check. The row tracks the model request, writing and saving as they happen. **Reply saved** appears after storage confirms the save.

If the request fails, expand **Request failed** beside the restored draft to see how far it got. Editing the draft clears that list. If saving fails, the reply stays visible. **Retry saving reply** retries storage without sending another model request. Activity stays in memory for the session.

### Model switching in Coding

After a Codex reply finishes saving, click the model name to choose another model on the same connection. In a local conversation, you can switch models within and across **Local** and **Uncensored**. Your draft, attached files and new-chat default stay unchanged. The project stays fixed in the composer. Use **New chat** to switch between local processing and Codex.

When you send, the selected model receives the completed exchanges from this chat. A notice above your message shows the previous and new models. Reopening the chat restores the notice and the model from the latest saved reply. See the [live Gemma and Qwen recall test](../verification/coding.md#live-coding-model-switching).

[Stopping a reply](../verification/coding.md#stop-a-codex-reply) keeps visible partial text in memory. If saving fails, **Retry saving reply** writes the same exchange without sending it again.

## Standard Local support

**[P3.11.10](../plan.md#standard-local-in-coding) · Complete.** See the [live Standard Local results](../verification/coding.md#p31110-standard-local-verification). Choose **Select model → Local** and [check the conversation after restart](../verification/coding.md#check-standard-local-in-coding). Redstein verifies the Coding project before sending and saving. If the selected model is unavailable, the draft stays in the composer. Redstein never switches to a cloud provider automatically.

## Finding a conversation

The sidebar groups chats under **Projects**. Expand a project with its arrow and select a title to reopen the saved conversation. The project, connection, model and completed exchanges return. To continue a plan chat, sign in with the original ChatGPT account. API chats require a saved key with model access. For llama.cpp, keep the latest saved model or [choose another local model](#model-switching-in-coding). [Legacy local chats](../setup.md#legacy-local-chats) remain read-only.

The selected project name appears in bold. Long chat titles end in an ellipsis to leave room for actions. Hover over a saved chat under **Projects** or focus its title to reveal **Pin** and **Archive**. Pinned chats appear first within their project. Right-click the row or press **Shift+F10** to manage that chat without opening it. The row hides its hover actions while the menu is open.

- **Pin** or **Unpin** (**P**), **Rename** (**R**) and **Archive** (**A**) work while the menu is open.
- **Copy title** puts the chat title on the clipboard.
- **Move to project** keeps the conversation and draft together in another Coding project. The next message uses the destination project.
- **Delete** asks for confirmation and permanently removes the conversation. Clear any unsent draft first. Project files stay on disk.

Select the magnifying glass beside **Projects**. The **Search in** dropdown defaults to **Projects** for filtering project names. Choose a chat list to search by title. Press **Escape** in the search box to return to the project list.

- **Recents** shows active chats across all Coding projects.
- **Archived** shows chats you set aside with **Archive chat**. Open one and choose **Unarchive chat** to return it to Recents and its project.
- **Drafts** keeps unsent text in memory while you switch chats or workspaces. Drafts disappear on restart. Background replies stay in their own chat.

If you switch chats before the first local reply is saved, look for the opening words of your question under its project or in **Recents**. Reopen the chat to see the reply. If saving failed, select **Retry saving reply** to save the existing answer without sending the question again. If you pressed **Stop** after text appeared, the partial reply stays available until you close Redstein.

**Export chat** downloads the saved conversation. **Export reply** saves one answer. Leaving the workspace closes the dialog and cancels pending downloads.

## Moving an existing Codex chat

In Ask Redstein, open **… → Move to Coding** on a saved Codex conversation. Choose a Coding project or select **+ New project…** and create one. Creating the destination saves the project immediately. The chat stays in Ask Redstein until you select **Move chat**.

Wait for replies to finish saving, finish or clear any unsent message, and save or discard [Canvas edits](ask-redstein.md#step-8113--canvas) first. A stopped partial reply stays in memory and blocks the move until restart.

After confirmation, the conversation opens in Coding with its original chat and turn IDs, Codex thread references, saved messages, account, model and archive state. Saved Canvas documents remain in the Ask Redstein library. Legacy project instructions, library files, documents and permissions do not transfer. Text already included in saved messages remains part of the conversation. Moving a chat grants no repository access.

FastAPI blocks deletion of a Coding project while it contains chats, including archived chats. See [workspace ownership](../engineering/backend.md#desktop-workspace-ownership).

## Repository tools

In the sidebar, choose **… → Local project settings** beside a project to open **Edit project**. Under **Source folders**, choose **Add folder** for each folder on a Windows drive, such as `D:\Work\Library`. Drive roots and UNC paths are unsupported. Folders are optional.

- The first folder is **Primary**. Hover over another folder or use Tab to reveal **Make primary**.
- Hover over a name to check its full path. Choose **×** beside a folder to unlink it. Removing the primary folder promotes the next one.
- Choose **Save** to keep the list across chats and restarts. Cancelling the Windows picker leaves your edits intact.

Redstein stores folder paths in local SQLite. Saving a path does not inspect the folder or grant a model access to it.

### Local file tree

Select a Coding project and choose **Files** to open the explorer on the right. It starts closed. If the project has no source folders, choose **… → Local project settings** beside the project in the sidebar, then **Add folder**.

Drag the left edge of **Files** to adjust its width independently of **Projects**. Drag left to widen it or right to narrow it. The divider supports the same keyboard controls and double-click reset as the Projects sidebar. Redstein remembers each width locally.

Choose a source folder and expand folders to browse. Use the checkboxes to select multiple files without reading their contents. The count includes files inside collapsed folders. **Clear selection** unchecks all files in the current source folder.

Click a filename to see its relative path and open a **Read-only preview** below the tree. Redstein displays UTF-8 text up to 256 KiB as plain text. It skips links and rejects unsupported files. Click the filename again to read the latest version. Use **Close preview** to return to the full tree without changing your checkboxes.

**Collapse all folders** folds the tree. Close the panel with **×** or **Escape**. Reopening it in the same project restores the expanded folders, displayed path and checked files for each source. Changing projects closes the panel and resets these choices.

Closing Files or switching source folders discards the preview. Returning to the folder restores the path without reading the file again. Browsing, checking files and previewing leave the chat draft unchanged.

### Explore a repository

In Coding, ask **What can you say about this repo?** and press **Enter**. With no attachments, phrases such as “this repo”, “codebase” or “my project” open **Explore repository?**. For any other wording, or to include manual attachments, type your question and choose **Explore** beside the project picker.

The primary source folder starts checked. Select the folders Redstein may read for this question. With **Review files** selected, choose **Explore locally**. **Cancel** keeps the draft. **Send without exploration** sends the question alone. If you attached files, **Review attachments only** opens their usual review.

Redstein looks for relevant names, README files, manifests and entry points. It considers up to 80 folders, 4,000 entries and 32 candidate files. The activity row shows progress, skipped items and whether a limit was reached. Results are a sample of the repository. Hidden entries, common generated folders, links and likely credentials are filtered out. The filters can miss private text, so check every file.

In **Review before sending**, use **Remove** to exclude files. Check the destination and remaining text before choosing [Send with files](#send-files-with-a-coding-message). A cancelled review discards discoveries and preserves manual attachments. Redstein cannot edit files or run terminal commands through this feature.

### Repository access permissions

Open **Explore** with a question. **Review files** is the default on every connection. Redstein prepares up to ten files for review, including manual attachments. Only Codex via ChatGPT can use [read-only repository tools](../engineering/architecture.md#read-only-repository-tools) without individual file review. To use those tools, start with no manual attachments.

| Choice | What happens |
|---|---|
| **Review files** | The default lets you inspect and remove files before sending. Manual attachments always use review. |
| **Allow once** | **Explore and send** lets Codex list, search and read within the checked folders for this question in this chat. |
| **Trust this project** | **Trust and send** saves the checked folders and destination locally, replacing any previous trust for this project. The permission persists across chats and restarts, even if you stop the turn. |
| **Use saved trust** | When the folders and destination still match, choose this option and **Explore and send** to reuse permission. The saved folders appear checked. |

When granting access, confirm the displayed ChatGPT account and check the separate sharing box. This lets Codex receive relative paths, directory entries, search matches and file text from the approved folders. Automated filters can miss secrets. Keep **Review files** selected for folders containing private material.

Choose **… → Local project settings → Repository access → Revoke trust** to remove saved permission immediately. This also blocks pending sends that still need authorization. It cannot recall data already shared. Saving a changed source list clears trust. Replacing a folder, switching accounts or resaving the API key requires fresh approval for the new destination or folder.

### Agent-directed exploration

**Codex via ChatGPT** supports read-only exploration in Coding. [Live verification is paused](../verification/coding.md#p442362-live-codex-exploration). The first live turn previewed two files, but the check did not confirm both the import order and the exact answer.

With **Allow once**, **Trust this project** or matching **Use saved trust**, Codex chooses what to inspect inside the approved folders. For example, when you ask where sign-in happens, it can list the project root, read an entry point, follow an import and search for the sign-in function. Each turn allows up to 20 calls, 60 seconds and 48,000 characters of tool results. Codex cannot edit files or run commands.

For OpenAI API and llama.cpp connections, use **Review files**. On any reviewed turn, the model receives only the files you confirm and cannot request more. Redstein never switches to an API key if the ChatGPT turn fails.

The answer should cite the paths it used and explain any gaps. **Stop** or revoking access will block further reads and discard results still waiting to be shared. Ending the turn discards the working context. Saved answers can still quote authorized content. [P4.4.2.4](../plan.md#p4424--live-exploration-activity) will add live details to the activity row.

### Attach files to a Coding draft

Open **Files** or choose **+** in the composer. Check files and choose **Attach selected files**. The composer shows each source folder and relative path above your message. Hover over a file for its full path. The checkboxes reset for the current source. Repeat with another source to add more files. Attaching the same path from the same source twice adds it only once.

Attachments are local references kept in memory for this chat. Attaching reads no file contents. Switching chats preserves the draft, including files attached before typing. Changing the draft’s project clears its attachments. Removing a source in project settings drops references to that source.

### Review and remove attachments

Click an attached filename above the message to open **Review attachment**. Redstein reads the current file locally and shows the full source folder, relative path and a read-only preview. The same 256 KiB and UTF-8 limits apply as in Files. Close the dialog with **×** or **Escape** to keep the attachment. Reopen it to see changes on disk.

Choose **Remove attachment** in the dialog or click **×** beside a filename in the composer. This removes only that reference, even when another source has a file with the same name. You can remove a missing or unsupported file. **Clear attachments** removes all references from this draft. Your message and files on disk stay unchanged.

### Send files with a Coding message

Type your message and choose **Send** or press **Enter**. With attachments, this opens **Review before sending**. Check the selected connection and model, your message and each file’s current text. Choose **Cancel** or press **Escape** to keep editing. Remove sensitive files before continuing.

**Send with files** shares the relative paths and full text shown for this turn. ChatGPT and API connections send them to OpenAI. Local and Uncensored use the selected engine on this device. Redstein substitutes a source number for each absolute folder path. Text inside files is sent as shown, including any secrets or paths it contains.

Attach up to 10 UTF-8 files with a combined limit of 48,000 formatted characters, including paths and JSON formatting. The existing preview and conversation limits also apply.

If a local request waits in the queue, Redstein rechecks the conversation, project and reviewed files just before generation. If a file is unavailable or its text changes after review, Redstein blocks the request. Review the draft again or remove the affected file.

After a successful save, the attachments clear. The saved question contains your message alone. The reply may quote the files and becomes part of the chat history. Attach files again to include their full contents in another turn.
