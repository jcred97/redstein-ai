# Coding verification

[Setup and test commands](../setup.md#useful-checks) · [Desktop checks](desktop.md) · [Provider checks](providers.md)

Use a sample project and disposable chats. The live Codex checks send requests to OpenAI and consume ChatGPT plan allowance. Run them only when explicitly requested. Start each PowerShell block at the repository root.

[Model and workspace checks](#choose-chat-or-codex) · [Repository checks](#p41-repository-selection-verification) · [Live exploration](#p442362-live-codex-exploration)

## Choose Chat or Codex

1. Sign in to ChatGPT with plan access and check that Redstein detects the bundled Codex CLI in **Settings → AI connections → OpenAI**.
2. Open **Coding** and type a draft. Choose **Select model** to view the catalog loaded at startup. Select a model and check that the draft stays intact.
3. With no project selected, press **Enter**. The draft should stay in place with a reminder to choose a project. Use **Choose project** to select or create one.
4. Switch to **Ask Redstein**. In a new chat, open **ChatGPT** and check that **ChatGPT** and **API** appear in that order. Return to **Coding** and verify your selection and draft.
5. Reopen the picker and check that the list appears without another loading screen. Start a new chat and verify the same model is selected. Choose **Refresh** to reload the catalog.
6. Restart Redstein and open a new Coding chat. Once startup finishes, verify the saved model appears without opening the picker. If you also configured an [API key](../setup.md#configure-openai), switch between **Codex** and **API** and check that both lists appear without reloading.

## Send a Codex message

This live check uses ChatGPT plan allowance. Use a test profile without an OpenAI API key to verify the ChatGPT connection independently.

1. [Choose a Coding project and model](../setup.md#choose-a-codex-connection). Enter “Explain recursion in five steps with a short Python example” and press **Send** or **Enter**.
2. While the answer streams, open **Ask Redstein** and type a draft. Return to **Coding** and verify the answer appears once. Switch back and confirm the other draft is intact.
3. If the request fails, check that the partial answer disappears and the draft returns. Redstein never retries through your API key.
4. After saving, type a follow-up and switch models on the same connection. Verify the project and draft stay intact. Send and check that a single model-change notice appears above the follow-up. Reopen the chat and confirm the notice and the latest model return.

## Resume a Codex conversation

The following live checks use ChatGPT plan allowance. Steps 2 and 4 require an older Codex chat that still belongs to Ask Redstein.

1. In **Coding**, ask Codex to remember the word “blue”. After the reply saves, switch to Ask Redstein and back. Ask “What word did I give you?” in the same Coding chat.
2. In **Ask Redstein**, reopen an existing Codex conversation from **Active chats**. Verify its original model and saved history. Repeat after restarting Redstein.
3. Restart Redstein and open **Coding**. Reopen the chat under its project, check the original model and history, then archive it. Select the search icon beside **Projects**, choose **Archived**, reopen the chat and select **Unarchive chat**. Verify it returns to its project and stays out of Ask Redstein.
4. With a test Codex chat in Ask Redstein, [select a destination](../design/coding.md#moving-an-existing-codex-chat) and cancel. Verify the chat stays in place. Confirm the move and check its saved replies in Coding. Only the chat and its saved messages move. The move excludes project files, instructions, documents and permissions.

Completed messages are stored in the shared local SQLite database. Sending a follow-up shares the saved exchanges from that chat with Codex. Stopped partial replies stay in memory and are excluded from future requests. If a save fails, retry saving without resending the question. A different signed-in account cannot continue the chat. If the conversation exceeds the 64,000-character limit, the draft stays intact and you can start a new chat.

## Stop a Codex reply

These live checks use ChatGPT plan allowance.

1. [Send a Codex message](#send-a-codex-message) and select **Stop response** before text appears. Check that the original draft returns and the empty reply disappears.
2. Send again and stop while text is streaming. Check that the visible text stays in the transcript with a **Stopped** label and no further words appear.
3. Once Send is available, ask a different question. Only the new answer should stream. The stopped reply remains in memory and is excluded from the new request.

When the full answer arrives, Redstein displays any remaining text immediately.

## Interrupted Codex replies

See [recovery steps](../setup.md#recover-an-interrupted-codex-reply) for expected behavior.

For a local regression check, run `npm.cmd test -- tests/codex-app-server.test.js tests/codex-mode.test.tsx tests/codex-quit.test.js tests/ipc.test.js --maxWorkers=4` in `apps/desktop`. The tests simulate failed termination, repeated quit requests, disconnect and sign-in, and manual recovery without using a live account.

## P3.11.7 Workspace verification

[Workspace verification](../plan.md#p311--workspace-separation) is complete. Switching between Ask Redstein and Coding kept drafts and replies separate. Stopping Coding left Ask Redstein running. Stop restored the draft before the first text and kept visible partial text afterward. A simulated unexpected Codex exit discarded incomplete output and restored the Coding draft while Redstein stayed open.

The [regression tests](../../apps/desktop/tests/codex-mode.test.tsx) remount React. A separate temporary, offscreen Electron fixture restarted the process and reopened both chats from simulated storage. Only completed exchanges returned. Neither chat sent a prompt or saved another turn on reopen.

The fixture used the real renderer with simulated providers and input events. It did not exercise live provider access, an actual Codex process failure, native keyboard input or the FastAPI and SQLite storage path. No live prompts were sent.

## Check Standard Local in Coding

[Install a Standard model](../setup.md#local-model-library) and choose **Coding → Select model → Local**. Verify that Send requires a project. Send a short message and check reply statistics. After restarting, verify the next Send reloads the saved model. With the model unloaded the draft should stay editable without a cloud request.

## Check Uncensored in Coding

[Install an Uncensored model](../setup.md#local-model-library), choose a Coding project and select **Uncensored**. Send a short message and restart. Verify that the chat restores the last saved model and requires the same project. Switch to Local and confirm the project stays fixed. Start a new chat to return to Codex.

## Live Coding model switching

**Passed on 27 December 2026.** The built Electron app switched from Gemma 4 12B to Qwen 3.5 9B Uncensored and back in one Coding chat. Both installed models ran through bundled llama.cpp on CUDA. The test automated the Coding interface and accepted both switch confirmations. It used a temporary profile, project and SQLite database with the real FastAPI backend.

| Turn | Model | Prompt summary | Saved reply |
| --- | --- | --- | --- |
| 1 | Gemma | Remember build label `LANTERN-5829` and choose a mascot. | `Falcon` |
| 2 | Qwen | Remember region `FJORD-6147`, recall the label and mascot, and choose a color. | `LANTERN-5829 Falcon Neon` |
| 3 | Gemma | Recall the region and color. | `FJORD-6147 Neon` |
| 4 · After restart | Gemma | Recall all four values without repeating them in the prompt. | `LANTERN-5829, FJORD-6147, Falcon, Neon` |

After Electron and FastAPI restarted, the chat reopened with Gemma selected, the engine idle and both model change notices visible. **Send** reloaded Gemma. SQLite confirmed that all four exchanges belonged to one local-only Coding conversation and retained the correct model ID and category for each turn.

To repeat the check, use fresh labels and let the models choose the mascot and color. Compare the final reply with the earlier turns. The test checks recall of the saved conversation within this chat.

## P3.11.10 Standard Local verification

**Complete.** The [Coding check](#check-standard-local-in-coding) used the former Standard model on Ollama 0.40.22. Send required a Coding project. After Electron and FastAPI restarted, the chat reopened under the same project with the same fixed model and saved history. Earlier statistics cleared and Redstein sent nothing automatically. The follow-up recalled the code word from the first exchange. The chat stayed out of Ask Redstein.

| Coding turn | Reply | Output tokens | Tokens/s | First text | Total |
| --- | --- | ---: | ---: | ---: | ---: |
| Remember the code word | `ORANGE.` | 4 | 69 | 4.9 s | 5.0 s |
| Recall it after restart | `ORANGE` | 3 | 102 | <0.1 s | 0.1 s |

Both rates matched Ollama’s final records. These short replies verify the display only.

**Coverage limits.** The automated check used an isolated Electron profile, FastAPI’s desktop project and chat routes and a temporary SQLite database. It excluded native typing and personal chats. Ollama stayed running. Cloud connections were simulated as disconnected. An empty model list simulated a missing model. The draft stayed editable and Redstein made no cloud request.

## P4.1 repository selection verification

The built Electron app used a temporary profile, real preload and IPC handlers, a simulated folder picker and a simulated local API. Choosing **…** opened the [project menu](../design/coding.md#project-menu). The section submenu created a section and moved the project. **Local project settings** opened [Edit project](../design/coding.md#repository-tools). Adding a second folder and cancelling another picker produced no writes. Save wrote the name and both paths together. Reopening, unlinking the first folder and cancelling produced no further writes.

Tests cover caller validation, workspace isolation, duplicate paths, migration from a single folder, rollback and draft preservation. To check the native picker, choose **… → Local project settings** and use **Add folder** twice, select **Make primary** on the second row and save. Restart Redstein and verify the order. Unlink a folder and save, then verify the folder still exists in Windows.

### Source folders during project creation

Open **New project** in Coding and select **Add** under **Source folders**. Choose two folders, make the second primary and cancel. Reopen the dialog from **Choose project → New project** and verify the list is empty. Repeat the selection and create the project. Open **Local project settings** and check that both folders appear with the primary folder first.

### Project logo verification

Open **New project** in Coding. Click the gray folder beside the name, choose an emoji, then select **Clear** and verify the folder returns. Create the project and check the folder in the sidebar and project chooser.

In [Local project settings](../design/coding.md#local-project-settings), click the logo beside the name, choose blue, search for **Heart** and select it. Leave the name and folders unchanged. **Save** should be enabled. Save and check the sidebar and project chooser.

Reopen the editor, switch the picker to **Emoji**, select **Rocket** and cancel the edit. The blue heart should remain. Repeat and save, then restart the same Redstein installation. Verify the rocket appears on that project only. Choose **Clear** and save to restore the globe. The folder order, pin and section should stay unchanged throughout.

## P4.2 local file tree verification

An isolated Electron check used a temporary profile, two sample folders, simulated project storage and offline providers. It verified that the panel starts closed, browses nested folders, switches sources and closes. At 1280 px it sat beside the chat. At 850 px it overlaid the right edge. Windows IPC tests rejected traversal and junctions. Renderer tests checked draft preservation, retries and keyboard dismissal. No live model was used.

To repeat the check manually, use a temporary Coding project with two [source folders](../design/coding.md#repository-tools). Give each a distinct filename and put a nested folder in the first.

1. Select the project and type a draft. The [file explorer](../design/coding.md#local-file-tree) should start closed.
2. Choose **Files**, expand the nested folder and select a file. Check its relative path. Confirm the draft has no attachment and the text is unchanged.
3. Choose **Collapse all**, then switch sources. Check that only the second folder’s entries appear. Verify that a link pointing outside the selected folder cannot expose the target’s files.
4. Close with **Escape**, reopen and close with **×**. Check that browsing made no model requests or changes on disk.

## P4.3.2 read-only preview verification

1. Open **Files** in a sample Coding project. Check two files and confirm the count changes without opening a preview.
2. Click a UTF-8 filename. Check that its path and plain text appear below the tree. Confirm you can scroll and copy text but cannot edit it.
3. Try an empty file, a binary file and a file larger than 256 KiB. Check that each shows an empty state or a clear error and the tree stays usable.
4. Switch sources and return. The checkboxes and path should return without reopening the preview. Verify the draft and files are unchanged and no model request was made.

## P4.3.3 Coding draft attachment verification

1. Choose a Coding project and type a draft. Open **+**, check two files and choose **Attach selected files**. Confirm the paths appear above the unchanged text and the checkboxes reset.
2. Attach one file again, then add a file with the same name from another source folder. Check that each distinct file appears once.
3. Open a different chat and return to the draft. Check that only the original draft shows the files. Confirm Send and Enter open a local review before submitting a draft with attachments. Cancel the review.
4. Choose **Clear attachments**. Verify the message text remains and normal text sending is available with a configured model.

## P4.3.4 attachment review verification

1. Type a Coding draft and attach two files with the same name from different source folders.
2. Click the first attached filename. Check its source folder, relative path and plain text. Press **Escape** and confirm the draft, attachments and Files panel stay as they were.
3. Open the second file and choose **Remove attachment**. Verify the first file remains. Use **×** beside the remaining filename to remove it without opening a preview.
4. Check that your draft text is intact and no model request or file change occurred. With a model selected, text sending should be available again.

## P4.3.5 sending selected files verification

The desktop tests use simulated providers and temporary files. They cover both Codex connections, both local categories, changed content, invalid paths and saving the original message.

1. Attach a small sample file and type a question. Press **Enter** and verify the destination, message and file text. Cancel and confirm the draft stays intact.
2. Open the review again, change the file on disk and choose **Send with files**. Verify the request stops with a message to review again.
3. With a test connection and non-sensitive files, reopen the review. Check the updated text and confirm. Verify the saved question contains only your message and the attachments clear.
4. Send a follow-up without attaching anything. Confirm the previous file contents are absent from the new request apart from any excerpts in the saved conversation.

## P4.3.6 privacy and permission verification

An isolated Windows Electron check used the real [review dialog](../../apps/desktop/src/coding/ConfirmFileSend.tsx), sandboxed preload, IPC handlers and temporary files. Project storage and the Codex provider were simulated. No live account or workspace files were used.

- Listing two files opened neither for reading. Canceling review made no provider request.
- Changing the selected file after review blocked the send. Reviewing again and confirming sent only the updated file and its relative path with the question. Every observed file open in the sample folder was read-only and targeted the selected file.
- The saved question contained only the typed message. The next request omitted the attachment. A model reply can quote the original text, and that reply remains in history.

The desktop regression tests also cover both Codex connections and both local categories. They check revoked source folders, links, stale callers, interrupted reads, unchanged file bytes, draft recovery and save retries. Simulated Codex App Server requests for file changes, commands and tools are blocked even when the attached text asks for a write.

To repeat the focused offline checks from the repository root, run

```powershell
Set-Location apps\desktop
npm.cmd test -- tests/codex-app-server.test.js tests/ipc.test.js tests/coding-send.test.tsx tests/coding-file-explorer.test.tsx --maxWorkers=4
```

Run on Windows to include junction, hard-link and local path checks. These tests verify Redstein’s handling of the request. They do not test a live provider’s retention practices.

## P4.4 agent activity verification

To check [Coding activity](../design/coding.md#agent-activity) with simulated providers, run these commands from the repository root.

```powershell
Set-Location apps\desktop
npm.cmd test -- tests/ipc.test.js tests/coding-send.test.tsx tests/replies.test.tsx --maxWorkers=4
```

Check that a plain request skips the attached file step. Expand the row during a reply and confirm that activity belongs to the current request. A delayed save should show **Saving reply** until storage responds. A failed save should allow a retry without a second model request. An interrupted request should show **Request failed** near the restored draft.

An isolated Electron check expanded the activity row using simulated events and verified the elapsed times, saved state and failure indicator. It used a temporary profile without a live connection.

## P4.4.1 repository exploration verification

Run the [repository exploration](../design/coding.md#explore-a-repository) checks from the repository root on Windows. They use temporary folders and simulated providers.

```powershell
Set-Location apps\desktop
npm.cmd test -- tests/repository-exploration.test.js tests/repository-exploration-ipc.test.js tests/coding-exploration.test.tsx tests/ipc.test.js --maxWorkers=4
```

1. In a sample Coding project with two source folders, ask **What can you say about this repo?**. Cancel and confirm the question remains. Try again and allow only the primary folder.
2. Verify that local discovery skips links, hidden entries and likely secrets. Cancel while reading and check that late progress cannot reopen the review.
3. Review the destination and text, remove a file and confirm only the retained files reach the simulated provider. Check that changing a reviewed file or removing a source blocks sending. A follow-up should omit the files.

## P4.4.2.1 repository access verification

Run the [repository access](../design/coding.md#repository-access-permissions) checks from the repository root. Tests use disposable folders, synthetic credentials, simulated providers and a test database.

```powershell
Set-Location apps\desktop
npm.cmd test -- tests/repository-access.test.js tests/coding-exploration.test.tsx tests/coding-projects.test.tsx tests/ipc.test.js --maxWorkers=4
Set-Location ..\..\services\api
..\..\.venv\Scripts\python.exe -m unittest discover -s tests -p test_desktop_projects.py
```

1. Confirm **Review files** starts selected. With manual attachments, verify review stays required.
2. Choose **Allow once** and a cloud connection. Check that changing folders resets the sharing checkbox and that a second send cannot reuse the first permission.
3. Save **Trust this project** and reopen the same project. Check that **Use saved trust** selects only approved folders. Try a different connection, account or replacement folder and verify that permission does not transfer.
4. Choose **Revoke trust** in **Local project settings**. Verify that pending results cannot be sent and the saved permission disappears without saving other project edits.

## P4.4.2.2 repository tool verification

Run these checks from the repository root on Windows. They use temporary folders and simulated providers. No live model or terminal tool is required.

```powershell
Set-Location apps\desktop
npm.cmd test -- tests/repository-tools.test.js tests/repository-tools-ipc.test.js tests/ipc.test.js tests/repository-exploration.test.js tests/repository-exploration-ipc.test.js --maxWorkers=4
```

The [tool tests](../../apps/desktop/tests/repository-tools.test.js) check literal searches, line ranges, input validation, cancellation and limits. The [Windows checks](../../apps/desktop/tests/repository-tools-ipc.test.js) search beyond the initial ten files, follow a match to its source line and verify that a long directory listing leaves the Files panel unaffected. They also check unapproved folders, links, likely credentials, revocation during a read and calls after the turn ends.

The [simulated provider](../../apps/desktop/tests/ipc.test.js) uses all three tools during an approved request. A changed API identity blocks the result. A manually reviewed request receives no tools. See [live Codex exploration](#p442362-live-codex-exploration) for the separate ChatGPT check and its unresolved result.

## P4.4.2.3.6.2 live Codex exploration

Restart the updated desktop app. In Coding, select a project and a Codex model through ChatGPT. Open **Explore**, check the intended folders and select **Allow once**. Confirm cloud sharing only for files you want the model to access. **Review files** remains the default. The read-only tools cannot edit files or run commands.

The optional [development check](../../apps/desktop/electron/check-codex-exploration.cjs) consumes ChatGPT plan allowance. Run it only with explicit approval for one live turn. Select a ChatGPT Codex model in Coding first, close Redstein and use the verified bundled CLI.

```powershell
Set-Location apps\desktop
npm.cmd run check:codex-exploration
```

The check uses the signed-in plan and a one-time grant for two temporary TypeScript files. It asks Codex to read `main.ts`, follow its import and return only the random exported value. It bypasses the chat UI and saved projects, saves no trust and makes no automatic retry. It removes the temporary files after the check.

The first live turn completed with two file previews. The combined check failed and did not identify whether the import sequence or the exact reply failed. The updated check reports successful reads, import order and value matching separately without logging the reply. These diagnostics passed simulated tests. Live verification remains open.

The desktop regression run passed 1,102 tests across 84 files. The production build passed. The bundled CLI followed different imports in two simulated repositories. These offline checks cover the desktop wiring and tool loop. Confirming the live answer requires a separately approved turn.
