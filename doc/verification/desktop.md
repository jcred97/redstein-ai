# Desktop verification

[Setup and test commands](../setup.md#useful-checks) · [Coding checks](coding.md) · [Provider checks](providers.md)

Use disposable data for manual checks. Test counts describe the individual runs recorded here.

## Simultaneous chats

All 1,999 desktop tests across 133 files and all 183 backend tests passed. The production build passed, including the 16 architecture checks. This run used simulated providers. Live model responses remain unverified.

| Scenario | Expected result |
|---|---|
| Switch chats during a [local model check or load](../../apps/desktop/tests/llama-chat.test.tsx). | The request continues. A model replacement prompt waits until you return and appears only if still needed. |
| Start a [second Coding chat](../../apps/desktop/tests/coding-send.test.tsx) while the first loads or replies. | The first chat stays in its project list. Replies can finish out of order. Each saves once in its own project and preserves its follow-up draft. |
| [Stop a competing load](../../apps/desktop/tests/local-model-handlers.test.js) for the same model, or cancel a queued message. | The first load continues. Remaining messages run in arrival order. |
| Change a reviewed file or remove its source while a [local Coding request waits](../../apps/desktop/tests/ipc.test.js). | Redstein blocks the stale request before generation and lets the next request proceed. |
| Start two Codex turns during [catalog recovery](../../apps/desktop/tests/chatgpt-storage.test.js). | Both share one lookup. A [busy refresh](../../apps/desktop/tests/codex-startup.test.tsx) preserves the model list only for the same account. |
| Disconnect ChatGPT during concurrent plan and API turns, then [quit with turns running](../../apps/desktop/tests/codex-app-server.test.js). | Disconnect stops plan turns and leaves API work running. Quit waits for every remaining child process to close. |

## Local profile personalization

Use a disposable desktop profile and a temporary SQLite database. In **Settings → Profile**, save fictional names, occupation, country, language, birthday, time zone and a short description of interests. Start a fresh local Ask chat for each question so earlier replies cannot supply the answer.

| Check | Observed result |
|---|---|
| Ask “Who am I”, “Do you know me?”, “What do you know about me?”, “Tell me about myself.” and “Describe me.” | Gemma 4 12B and Qwen 3.5 9B Uncensored each used the saved profile in all five replies. |
| Ask “Who am I talking to?” and “What is 25 + 4?” | Both models identified the assistant and answered 29 respectively. Neither request included names, occupation, country or About excerpts. |
| Compare the token count and generation requests | All 14 pairs used identical messages. None included the birthday or time zone fields. |
| Edit, switch models, clear and restart | In a separate run Gemma used the first preferred name, Qwen used the edit and Gemma received no name after clearing and restarting the runtime. |

The live checks used the local CUDA runtime and empty chat histories. The 484 targeted automated tests included profile selection, settings, IPC, local model handling, token budgeting and architecture checks. The temporary request flag was tested programmatically. The temporary chat interface is still planned.

## Windows package checks

For the current build and runtime check commands, see the [Windows Python bundle](../setup.md#windows-python-bundle).

**Verified on the development PC.** The isolated check passed. A separate hidden copy of `Redstein.exe` with a temporary profile and empty `PATH` started the bundled API and released port 8000 on quit. The bundled encryption helper created and reopened a temporary configuration. The [L3.7 offline test on a clean Windows PC](../plan.md#l37-offline-windows-package-verification) is scheduled after the L6 trial and review.

**Release checks.** The combined Python and local image build passed 1,265 desktop tests across 98 files, 155 backend tests and the Windows production build. The private runtime and its 26 dependencies added about 48 MiB unpacked. The generated package contained no development virtual environment, environment file, SQLite database or GGUF weights. Keep downloaded archives, staged dependencies and generated packages out of Git.

## M3 reply saving checks

Use the [offline test suites](../setup.md#useful-checks) with simulated providers and temporary storage. The [save policy](../engineering/architecture.md#m3-reply-saving) covers both desktop workspaces.

1. **Stop before and after text.** Check that an early Stop restores the draft. After text appears, Stop keeps only the visible text marked **Stopped**. Switch chats and return, then restart. The fragment disappears on restart. A direct API question can still show **Retry**.
2. **Interrupt a stream.** Confirm the fragment disappears, the draft returns and nothing resends automatically. For an API question with saved files, use **Retry** to reuse those files. A fresh Send shares only newly attached files. Retry a Canvas draft and verify the editor opens after a successful save.
3. **Fail a final save.** Confirm the completed answer stays visible and closing prompts for confirmation. Select **Retry saving reply**. Verify that the turn ID and answer stay the same, no new model request starts and the close warning clears. Check images without generating them twice.
4. **Check the next request.** The [backend tests](../../services/api/tests/test_chat_context.py) check provider input, context limits, summaries and branches. Only answered pairs enter the history. The [bridge tests](../../apps/desktop/tests/ipc.test.js) check completion, account and project details, earlier turn IDs and late results.

An isolated Windows run of the production build kept a direct API stream open past the former save interval. Stop left the fragment in memory and ignored late completion. A second simulated interruption restored the draft. Sending it again reused the same turn, and a failed final write succeeded on retry with no additional model call. The check used a disposable profile, simulated storage and input, and blocked network requests.

## Ask Redstein sidebar and Canvas checks

Use disposable chats and a sample text file. These checks require no model replies. Ask Redstein opens chats directly, including older chats that belonged to projects. Use the main rail to switch workspaces. **Coding** still requires a project before sending.

1. Open **Active chats**. Check that dated chats run from most recently updated to oldest in one list without date headings. Hover over a saved chat or focus it with the keyboard. Its **…** menu should show **Rename**, **Pin chat** or **Unpin chat**, and **Archive chat**.
2. Pin an older chat and check that it keeps its chronological position. Select **Pinned chats** to find it. Archive it and verify it appears in **Archived chats** and **All chats**. Choose **Restore chat** to return it to **Active chats**.
3. Select **Search chats** (magnifying glass) and enter part of a title. Check that the results respect the selected filter, including in the compact chat picker at narrow widths. Press **Esc** to close search. Check the filter with the keyboard and confirm the selected label fits beside both icons at the minimum sidebar width. **New chat** (pencil) clears search and returns to **Active chats**, the default after restart.
4. Start a new chat. If using **OpenAI API**, select **+** to open the file picker directly and choose the sample file. Type `Open a canvas` and press **Enter**. This works without a model. The editor should open blank and the message box should clear. Any attachment should remain in the draft. Remove it before continuing.
5. Enter a title and some text. Choose **Hide canvas** on a wide screen or **Back to chat** in a narrow window. Type `Use canvas` and press **Enter** to reopen your edits. On a wide screen, repeat with Canvas open and verify the edits stay visible. Switch chats and return. Each chat keeps its own unsaved editor. A blank chat with only Canvas edits appears as **Draft · Canvas**.
6. With the editor focused, press **Ctrl+S** to save the document locally. Restart Redstein, open a blank Canvas and choose the saved title under **Documents**. Verify the saved text appears only after selection. On a saved reply, try **Open reply in canvas** and export an edited copy. Check the original reply stays intact.

The [desktop tests](../setup.md#useful-checks) simulate the Electron bridge, file selection and model responses. [Canvas storage tests](../../services/api/tests/test_desktop_canvas.py) use FastAPI and an in-memory SQLite database. Verify native keyboard interaction, picker appearance, resizing and persistence across an actual restart in the [built preview](../setup.md#windows-desktop-preview). The earlier export results below describe a separate check.

### Recent verification results

These commits record the [sidebar](../design/ask-redstein.md#step-818--conversation-management) and [Canvas](../design/ask-redstein.md#step-8113--canvas) redesign. The test suites overlap.

| Commit | What changed | Verification |
|---|---|---|
| [f5d99fc](https://github.com/jcred97/redstein-ai/commit/f5d99fc9f5579a921e12c0265b5c905efe1c3ca0) | Chat history switched to one newest-first list in both layouts. | See the ordering and filter checks above. |
| [5d77931](https://github.com/jcred97/redstein-ai/commit/5d77931e5996344d3246f0b47fa4cb6114a2570b) | Ask Redstein retired its project controls, composer selectors and project-bound editor. Existing conversations remained accessible. | See the workspace and Canvas checks on this page. |
| [2d88cbc](https://github.com/jcred97/redstein-ai/commit/2d88cbcb4ebb802e81c0928abc3a70a5321e456b) | Standalone Canvas added a local library, per-chat drafts, typed commands, automatic opening and editable reply copies. | 415 targeted desktop tests across 19 suites, 153 backend tests and 16 architecture checks passed. The production build succeeded. Simulated providers covered automatic opening, edits during generation, cancellation and save retries. |
| [444d763](https://github.com/jcred97/redstein-ai/commit/444d7635b99a8d8c27a6f989d68118d91513f1d9) | The sidebar gained a dark filter dropdown, icon controls and a corrected [three-dot actions button](../bugs/README.md#bug-028). | 31 focused tests passed for the header and filters. After styling the picker, 13 sidebar tests and 16 architecture checks passed. An isolated Electron preview checked the 190 px sidebar and a 360 px window. Space, arrows, Enter and Escape worked in the filter. |
| [BUG-028](../bugs/README.md#bug-028) | The rebuilt preview displayed the corrected menu. | 18 targeted tests passed. After rebuilding, the JavaScript entry contained U+2026. A separate offscreen Electron check loaded the compiled app with synthetic chats and confirmed the hovered row displayed the ellipsis. |

The renderer checks used temporary profiles or simulated bridges. They did not verify a separately installed Windows package or send live Canvas requests.

## Desktop workspace checks

Use sample projects and disposable chats for these checks. The desktop regression tests simulate provider replies and storage. The isolated Electron preview also checked the dividers and narrow layouts with sample data.

1. **Create a Coding project from a saved chat.** In **Coding**, type a follow-up and choose **+** beside **Projects**. Cancel once and check that the text remains. Create a second project. Its chat should be blank. Reopen the first chat and check the follow-up. For an unsaved conversation, use **Search projects → Drafts** before closing Redstein.
2. **Check a reply in progress.** In the simulated Coding send tests, type a follow-up during streaming. Verify that Send and Enter wait for cleanup and saving without a **Finishing…** label below the composer. Creating another project during a reply should leave the reply and follow-up in the original chat.
3. **Manage a saved Coding chat.** Give a sample chat a long title. Verify that the title shortens when Pin and Archive appear and that both icons hide while the menu is open. Check Copy title, Move to project, Archive and Unarchive. Cancel Delete before confirming it on a disposable chat.
4. **Resize both workspaces.** Drag the dashed grips beside Projects and Files in Coding, then chat history and Canvas in Ask Redstein. Check that each width survives a workspace switch. Focus a divider and try the arrow keys, Home and End. Double-click to reset only that panel.
5. **Check narrow windows.** Files should overlay Coding at 850 px. An open Canvas should fill Ask Redstein at that width. Widen the window and check that the previous widths return. Both conversation areas should have a rounded upper-left corner against the charcoal panel background.

## File viewer verification

An isolated Electron check opened generated PDF, PNG, Word, Excel and Markdown files in the built [My desk viewer](../design/file-viewer.md) with simulated connections and a temporary profile. The PDF worker rendered the first page, the image loaded and both Office previews showed the expected text. Changing June to July in Markdown updated the preview. The downloaded copy contained July and preserved Windows line endings. The original still contained June. This check supplied files programmatically and skipped the native file picker.

Desktop tests also cover type and size checks, sheet selection, Markdown and table previews, editing across navigation and discard prompts.

For a manual check, open a Markdown file, edit it, switch to chat and return. Preview the changes, choose **Save a copy** and compare the downloaded file with the original. Open a PDF and verify the **Read-only** label, page controls and zoom.

## AI-generated documents verification

The [AI-generated documents](../design/ask-redstein.md#step-81133--ai-generated-documents) tests use simulated OpenAI API and llama.cpp connections. They check that a chat produces an unsaved Canvas draft, that its revised Markdown exports with one title and that saving the copy leaves prior messages intact. They also cover a late reply after Stop, a failed chat save and edits made during generation.

For an optional live check, send “Use canvas to write a project brief from our discussion” in Ask Redstein. This sends a request to the selected model and can use plan allowance or API credit. The completed reply should open as an editable draft even when short. Edit a section, export a copy and verify the original reply is unchanged. Save or discard your edits before requesting another draft.

For automatic opening, try “Write a detailed progress report with headings and several sections.” A sufficiently long, structured report or a substantial block of code can open in Canvas automatically. Ordinary conversational replies stay in chat. The [automatic opening tests](../../apps/desktop/tests/automaticCanvas.test.tsx) use fixed replies so their results do not depend on the selected model.

## Canvas export verification

**[8.1.13.2 · Canvas export](../design/ask-redstein.md#step-81132--canvas-export) is complete.** An earlier automated Electron check opened a sample reply in Canvas, changed the title to **Weekend in Cebu**, struck out Friday, added Saturday and a footnote, then exported from Preview. All three downloads completed offline. The edits remained unsaved. No document save or AI request occurred.

| File | Verified in the downloaded copy |
|---|---|
| Word | The document XML contained the edited title, revised text, strikethrough formatting and a numbered note. |
| PDF | Extracted text included the edited title, revised text, numbered note and standard Redstein page footer. |
| Markdown | The file matched the title heading and edited source, including the strikethrough and footnote syntax. |

All three files excluded the question and chat speaker labels. The format choices and Cancel button remained accessible after resizing the window from 1280 to 600 pixels wide. The desktop suite passed all 874 tests and the production build succeeded. A focused rerun passed all 46 Canvas and export tests, including checks for unfinished Markdown fences, nested link destinations and duplicate footnote definitions.

**Coverage limits.** The check used an isolated Electron profile, simulated chat data and a test bridge with external network access blocked. Electron wrote files to a temporary directory. The check excluded the packaged installer, personal chats and the native save dialog. File inspection verified content programmatically. Visual layout in Microsoft Word and a PDF viewer remains unverified.
