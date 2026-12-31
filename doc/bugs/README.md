# Bugs and fixes

The [desktop plan](../plan.md) tracks active development. Entries about the retired browser app are historical.

## Open

No bugs are currently open. All four issues reproduced in the [code health audit](../engineering/code-health.md) are fixed.

## Deferred

No bugs are currently deferred.

## Retired

### BUG-004

**The browser app clipped Memory below Chat on narrow screens.** A local layout fix passed wheel, simulated touch and keyboard checks in Chromium. The browser app was removed before the fix shipped.

## Fixed

The project-specific fixes in [BUG-007](#bug-007), [BUG-016](#bug-016) and [BUG-021](#bug-021) describe earlier versions. Ask Redstein now uses [standalone Canvas](../design/ask-redstein.md#step-8113--canvas) and a single chat history.

### BUG-034

**H4 · Coding showed stale OpenAI API models after Refresh in Ask Redstein.** The audit loaded model A in both workspaces, changed the simulated list to model B and refreshed in Ask. Ask showed B while Coding still offered A.

[Both workspaces now share one API list](https://github.com/jcred97/redstein-ai/commit/98f5e51e046c9886403abe5d43b3a83d2797bc45). Refreshing either picker updates the models, intelligence levels and speeds in both. Each chat keeps its own selection while the model remains available. If the selected model disappears, [Coding disables Send and Explore](https://github.com/jcred97/redstein-ai/commit/d941544e41504d4b4ec1a3faa69891cc43eda81f) and keeps the draft. Disconnect clears both lists and late responses cannot repopulate them.

The [workspace tests](../../apps/desktop/tests/codex-mode.test.tsx) verified one startup lookup per catalog, refresh in both directions and recovery after model removal. The [API tests](../../apps/desktop/tests/coding-api-models.test.tsx) covered disconnect during refresh and manual retry from the other workspace. These checks used simulated providers and sent no prompts.

All 1,891 desktop tests across 129 files passed, including 16 architecture checks. TypeScript and the production build passed.

### BUG-033

**H3 · An unsaved first Coding reply could disappear from navigation.** After a failed save or a stopped partial reply, switching chats left the original session in memory without a sidebar entry. The local-only restriction had already taken effect, so the sidebar treated the chat as saved before it had a saved title.

[Fix ac20307](https://github.com/jcred97/redstein-ai/commit/ac203071b653d94e73bef0b19edf851d933be636) keeps a temporary title based on the first question. [Coding history](../../apps/desktop/src/coding/useCodingHistory.ts) reopens the existing session and replaces the temporary entry when saving succeeds. After a failed save, the sidebar can still show **Reply in progress**. [Reopen the chat](../design/coding.md#finding-a-conversation) and choose **Retry saving reply**.

All three [regression tests](https://github.com/jcred97/redstein-ai/commit/e6371997096c173a97841f53191bce183774108f) failed before the fix and passed afterward. A background reply produced one saved entry. Retrying a failed save reused the same answer without another model request. A stopped Uncensored reply retained its visible text and ignored a late answer.

All 1,887 desktop tests across 129 files passed, including 16 architecture checks. Two additional checks reopened a failed save and a stopped partial reply through **Recents**. The H3 checks used simulated storage and model requests. TypeScript and the production build passed.

### BUG-032

**H2 · Stop could miss the first local Coding request.** The audit delayed the write that permanently restricts a new Coding chat to local processing. Pressing **Stop** during that write had no effect. Once the write finished, the simulation recorded one model request and one reply save.

The [chat session](../../apps/desktop/src/chat/session/useChatSession.ts) now restores the original prompt immediately, followed by any text typed since sending. **Send** stays disabled until the write finishes. A successful write keeps the chat local-only. A failed write shows an error and leaves the draft intact for a manual retry.

All four [Coding regression tests](../../apps/desktop/tests/coding-send.test.tsx) failed before the fix and passed afterward. For both **Local** and **Uncensored**, stopping during the write resulted in zero model requests and zero reply saves. The other checks verified that a manual retry repeats a failed write and that attached project files require a fresh review before sending.

All 1,884 desktop tests across 129 files passed, including 16 architecture checks. TypeScript and the production build passed. The H2 tests simulated storage and model requests. They did not run a live llama.cpp model.

### BUG-031

**H1 · OpenAI API replies could arrive after disconnect.** The audit held a simulated text request open, disconnected the key and released the response. The late reply reached the save operation and the draft stayed empty. Image generation showed the same behavior.

[Fix a74788a](https://github.com/jcred97/redstein-ai/commit/a74788a4b9bce14e5a8c73bdd910d2ae025e2ee6) cancels pending API text and image requests when a key change starts. [Electron](../../apps/desktop/electron/ipc/provider-handlers.cjs) blocks new API requests during the change. Each affected [chat session](../../apps/desktop/src/chat/session/useChatSession.ts) discards partial output and restores the draft. If the question is still saving, the session waits for that write and skips generation. Reconnecting never resends a prompt automatically.

The [Electron checks](../../apps/desktop/tests/ipc.test.js) rejected late results after disconnect and key replacement. The [chat tests](../../apps/desktop/tests/replies.test.tsx) verified background drafts and manual retry on the same saved question. [Saved attachments](../../apps/desktop/tests/attachments.test.tsx) require explicit **Retry** to resend. [Image tests](../../apps/desktop/tests/openai-image-chat.test.tsx) verified that a late image never opens Canvas and that retrying a failed save does not regenerate the image. Active [ChatGPT](../../apps/desktop/tests/chatgpt-stream.test.tsx) and [local](../../apps/desktop/tests/llama-chat.test.tsx) replies continued.

All 1,880 desktop tests across 129 files passed, including 16 architecture checks. TypeScript and the production build passed. The H1 checks used simulated providers. They did not verify cancellation or billing at OpenAI.

### BUG-030

**Opening Search chats in a narrow window hid the bottom of the latest reply.** At 600 × 690 px, opening Search reduced the visible conversation height from 382 to 333 px. The scroll position stayed 49 px above the bottom, hiding the reply controls and the last 7 px of a generated image. In a 100-turn text chat, the marker moved from turn 100 to 98. Both cases also occurred before M2 at `507949e`.

The [conversation navigator](../../apps/desktop/src/chat/transcript/ConversationNavigator.tsx) now remembers whether the reader was at the bottom before the height changed. If so, it scrolls to the new bottom. Readers who scrolled up keep their place.

The [text and image regression tests](../../apps/desktop/tests/conversation-navigator.test.tsx) reproduced the 49 px gap before the fix. In the [rebuilt Electron preview](../engineering/architecture.md#m24-combined-verification), opening and closing Search left a 0 px gap at turn 100 and preserved the scroll position at turn 50.

### BUG-012

**Deleting a purchase opened from Billing hid the remaining expenses.** The [expense history](../../apps/desktop/src/finance/expenses/GroupExpenses.tsx) kept filtering by the deleted purchase ID. It now applies that filter only while the purchase exists in the selected group. After deletion, the remaining expenses for the selected month appear immediately.

The [Billing regression tests](../../apps/desktop/tests/billing.test.tsx) reproduced the zero total with the sample date set to December 14, 2026. Deleting **Breakfast supplies** now leaves two December expenses totaling ₱412.75. Deleting **Breakfast staples** from the older bill keeps November selected and shows **Ride home** at ₱215.00.

### BUG-029

**Ask Redstein missed “An image” after “Generate a smiley”.** In a Qwen 3.5 9B Uncensored chat, the assistant replied with a text smiley and asked about style. The follow-up went back to the text model, which returned ASCII art. The [image request check](../../apps/desktop/src/chat/session/imageIntent.ts) evaluated each message independently.

Short image clarifications now use the subject from the immediately preceding completed Local or Uncensored request. [Electron](../../apps/desktop/electron/ipc/chat-handlers.cjs) checks the subject against the saved user message before passing it to ComfyUI. The conversation keeps both original messages.

The [renderer tests](../../apps/desktop/tests/local-image-chat.test.tsx) reproduced the missed image request and missing checkpoint notice before the fix. Both now pass, and explicit ASCII and emoji requests stay in text chat. An isolated Windows run used a simulated first text reply and real ComfyUI generation. The chat thumbnail and Canvas displayed the 512 × 512 PNG, and SQLite retained both user messages.

**Reopened and fixed for “of it”.** The original rule accepted “An image” but missed “An image of it” and “A picture of it”. Both now reuse the previous subject under the same local checks. The [matching tests](../../apps/desktop/tests/imageIntent.test.ts) and simulated Uncensored chat reproduced the failure before the change. The [Electron tests](../../apps/desktop/tests/ipc.test.js) verify that “An image of it” preserves the follow-up in history. A ready local model receives only the verified subject for [prompt interpretation](../../apps/desktop/electron/local-models/image-prompt.cjs). Otherwise, ComfyUI receives the subject directly.

### BUG-027

**Finance group controls shared a React key on Categories and Recurring.** Opening either tab in Personal expenses produced a duplicate `personal` key warning. The [group header](../../apps/desktop/src/finance/groups/GroupWorkspace.tsx) now gives settings, category creation and recurring expense creation distinct keys that include the group ID. Switching groups still resets each control.

The [expense history regression test](../../apps/desktop/tests/expense-history.test.tsx) caught both warnings before the fix. It now visits Categories and Recurring, returns to Expenses and verifies that the month, category and grouping survive without duplicate keys. The [filter tests](../../apps/desktop/tests/expense-filters.test.tsx) also verify that changing groups resets the filters.

### BUG-028

**The three-dot chat menu showed garbled characters, even after the source fix.** Hovering over a saved conversation exposed a corrupted ellipsis. The shared [chat actions button](../../apps/desktop/src/chat/history/ChatActions.tsx) also appears in the chat header and compact picker.

[Fix 444d763](https://github.com/jcred97/redstein-ai/commit/444d7635b99a8d8c27a6f989d68118d91513f1d9) uses the HTML entity `&hellip;`. The [regression test](../../apps/desktop/tests/chat-management.test.tsx) checks the rendered character and opens the menu to verify **Rename** is available.

**Why it persisted.** The source preview showed the correct icon, but the JavaScript bundle referenced by `apps/desktop/out/index.html` still contained the corrupted text. Rebuilding the Windows preview replaced that bundle. The new entry contained U+2026, and an isolated Electron check with synthetic chats confirmed the three dots on hover. The rebuild required no second source change.

**If it recurs**, follow the [Windows preview instructions](../setup.md#windows-desktop-preview). Close the preview, run `npm.cmd run build` in `apps/desktop`, then run `npm.cmd start`. A separately packaged executable uses its own bundled files.

### BUG-014

**Retrying a failed browser question duplicated the prompt.** The [chat endpoint](../../services/api/app/api/chat.py) now saves the question and reply together after a successful local response. A failed request leaves the database history unchanged.

### BUG-023

**Fixed in 8.1.13.2.** Close an unfinished fence before the next message. Leave the final section intact.

**Medium · An unfinished code block can absorb later messages in a whole-chat Markdown export.**

**Reproduce** · Give the [Markdown exporter](../../apps/desktop/src/documents/exportMarkdown.ts) a reply starting with `~~~js` followed by a line of code and no closing fence. Add another question and a reply containing a link. Render the transcript with React Markdown and remark-gfm.

**Observed** · The code block included both later speaker headings, the question and the reply. The link appeared as literal Markdown.

**Expected** · The code block ends with its message. Subsequent messages retain their headings and formatting.

### BUG-024

**Fixed in 8.1.13.2.** Resolve nested HTTP and HTTPS definitions when writing linked text.

**Medium · Word and PDF exports can lose link destinations defined inside quotes or lists.**

**Reproduce** · Pass the following reply through the [shared export parser](../../apps/desktop/src/documents/markdownBlocks.ts) and generate Word and PDF files. Repeat the parser check with the link and definition inside one list item.

```markdown
> [Price list][r]
>
> [r]: https://example.org/prices
```

**Observed** · React Markdown resolved the link. The generated DOCX and PDF retained `Price list` but omitted the URL. The list example also lost its destination during parsing.

**Expected** · Each exported link retains its destination even when its definition appears inside a quote or list.

### BUG-025

**Fixed in 8.1.13.2.** Keep the first definition for each normalized footnote identifier.

**Low · Word and PDF exports can assign the same footnote number to conflicting definitions.**

**Reproduce** · Export a reply containing `A[^one] and B[^ONE]` with separate definitions `[^one]: alpha` and `[^ONE]: beta`. Compare the rendered Markdown with the generated Word and PDF files.

**Observed** · React Markdown resolved both references to `alpha`. The [shared export parser](../../apps/desktop/src/documents/markdownBlocks.ts) numbered both references `[1]` and included both definitions. Both files showed `[1] alpha` and `[1] beta` under **Notes**.

**Expected** · Both references point to one numbered note using the first definition, consistent with the rendered reply.

### BUG-001

**Closing during typing lost part of a completed reply.** With animation enabled, a simulated 10,000-character reply had only 250 characters saved after 1.8 seconds.

[Fix d49bb1e](https://github.com/jcred97/redstein-ai/commit/d49bb1eac4b608e1857c98e6bf103169529ac367) starts the final save on receipt. The same simulation saved all 10,000 characters while 300 were visible. [Desktop regression tests](../../apps/desktop/tests/replies.test.tsx) cover reopening mid-animation and skipping during a delayed save.

### BUG-002

**A failed browser memory save cleared both fields.** Returning HTTP 500 from `POST /api/memory` reproduced the loss of the title and content.

[Fix 61701fc](https://github.com/jcred97/redstein-ai/commit/61701fc8a1ff06e3b043dae5c0a2192742287452) cleared the fields only after validating the saved row. Simulations covered HTTP errors, network failures and malformed responses.

### BUG-003

**Long chats failed when Luna was unavailable.** A simulated provider accepted Sol and rejected Luna. Short chats worked, but a 12-turn chat with no cached summary failed before Sol received the question. Both reply formats reported a key or model error.

The [chat service](../../services/api/app/services/chat_service.py) now passes the selected model to [history summarization](../../services/api/app/ai/chat_context.py). Summaries use the lowest supported reasoning effort when available. The answer keeps the user's setting. Switching models can require new summaries.

Repeating the test with an empty cache for each reply format produced two Sol summaries and a Sol answer each time. A cached retry requested only the answer. The saved transcript stayed intact. [Regression tests](../../services/api/tests/test_chat_context.py) cover reasoning settings, model changes, cache reuse and provider errors.

### BUG-005

**Closing the desktop during a pending save lost the end of a completed reply.** Electron displayed `Part two` but closed without warning and left only `Part` in SQLite. This happened when we delayed either the partial save acknowledgement or the final request by four seconds.

The [chat session](../../apps/desktop/src/chat/session/useChatSession.ts) guards closing while a completed reply awaits storage. The [desktop warning](../../apps/desktop/electron/main.cjs) defaults to **Stay in Redstein**. [Regression tests](../../apps/desktop/tests/replies.test.tsx) cover pending saves, failure, retry and closing after a successful save. The original check below predates [M3](../engineering/architecture.md#m3-reply-saving).

We repeated both delays with disposable databases and automated dialog choices. **Stay in Redstein** kept the window open. Closing again after the save preserved `Part two` in both databases. Closing after a normal save showed no warning. **Discard and close** during the delayed final request left only `Part`, as expected.

### BUG-006

**Closing during streaming could lose visible reply text.** In the [desktop test harness](../../apps/desktop/tests/desktop.tsx), we saved `Part`, streamed ` two` and tried to close before the next partial save. The app allowed the close without warning. Reopening the chat restored only `Part`. [BUG-005](#bug-005) covers completed replies.

[Fix e4caf39](https://github.com/jcred97/redstein-ai/commit/e4caf3911d4609cafe53a9e5e799c66e76d842fd) added a close warning for streams awaiting a partial save. [M3](../engineering/architecture.md#m3-reply-saving) supersedes that behavior. Streaming and stopped text are temporary on every connection. Only a completed reply awaiting storage triggers the [close warning](#bug-005).

Verified on 2026-12-16 in the built Electron app with a simulated stream and in-memory saves. Closing with `Part two` visible and only `Part` saved triggered the [close warning](../../apps/desktop/electron/main.cjs). Automatically choosing **Stay in Redstein** kept the window open. After the final save of `Part two`, the window closed without another warning.

### BUG-007

**New chat cycled between unsent drafts.** In Travel, we typed `A` and attached `sample.txt`, chose **New chat**, typed `B` and chose **New chat** again. The second click restored `A` with its attachment. Another click restored `B`.

[Fix 77ed438](https://github.com/jcred97/redstein-ai/commit/77ed43823e767e4691515db00106522e57d5e499) opened a blank composer in the selected project for every **New chat** click. Existing drafts stayed in the sidebar. Switching projects and deleting the active conversation still resumed an available project draft.

Verified on 2026-12-16 in the desktop React test harness. The original project regression test failed before the fix and passed afterward. With drafts named `Flights` and `Hotels`, the third composer opened empty. Both drafts reopened from the sidebar with `sample.txt` only on `Flights`. No message was sent or saved.

### BUG-008

**Desktop chat could exceed its 64,000-character context budget.** Both reply modes sent a 63,985-character first question to the mock provider, totaling 64,001 with overhead. A one-character question, a 50,000-character reply and a 20,000-character follow-up reached 70,049.

[Fix 6e032cb](https://github.com/jcred97/redstein-ai/commit/6e032cb99f4fd4b9d873e33b7d0159158ebaee93) makes the [ask route](../../services/api/app/api/ask.py) [check the budget](../../services/api/app/ai/chat_context.py) before opening a stream or contacting the provider. The newest exchange stays intact. Both new and cached summaries must fit the remaining space. If the required text cannot fit, the API returns HTTP 400 with guidance to shorten the message or start a new chat. The [desktop chat routes](../../services/api/app/api/desktop_chats.py) also reject questions over 63,984 characters before saving a new draft or creating a branch.

Verified on 2026-12-16 with [backend regression tests](../../services/api/tests/test_chat_context.py), in-memory SQLite and a mock provider. Both complete and streamed replies accepted exactly 64,000 characters with and without history. The oversized cases produced no provider calls and left stored transcripts unchanged. A shorter retry succeeded after an oversized draft was rejected.

### BUG-009

**Browser chat lost context after refresh.** After sending `Our code is mango` and refreshing, we asked `What is our code?` and then `Repeat it`. Both requests included the page greeting as history. FastAPI skipped the saved exchange even though it was still in SQLite.

[Fix 3f283b4](https://github.com/jcred97/redstein-ai/commit/3f283b415b35a6b6b7acf20205ef67469a8fc892) changed the browser client to send only the new question. The [API regression test](../../services/api/tests/test_web_chat.py) checks message order and the ten-message history limit across seven turns.

Verified on 2026-12-16 by remounting the panel in jsdom and replaying its requests through FastAPI with in-memory SQLite and a mocked Ollama endpoint. Both follow-ups included the original exchange exactly once. The greeting and a simulated connection error stayed out of the model input.

### BUG-010

**SPayLater created unpaid ₱0.00 bills.** In Travel, a ₱0.01 purchase over 12 months due on the 5th produced one ₱0.01 bill for January 2027 and eleven unpaid ₱0.00 bills for February through December.

[Fix b292c1a](https://github.com/jcred97/redstein-ai/commit/b292c1a4a815febe53f0d3ccccf95ae2b8632a87) updates the [billing calculation](../../apps/desktop/src/finance/sample/sampleBilling.ts) to skip zero-centavo installments before grouping payments by expense group and due date. This keeps the original payment term and dates intact and prevents empty line items on bills shared with other purchases.

Verified on 2026-12-16 with [billing regression tests](../../apps/desktop/tests/billing.test.tsx). The Finance screen in jsdom showed one bill due January 5 and one expense totaling ₱0.01. A ₱0.12 purchase still produced twelve ₱0.01 bills. A ₱0.13 purchase produced one ₱0.02 bill followed by eleven ₱0.01 bills. A separate check across 1,024 combinations of amounts, dates and terms found no zero-value bills and preserved every purchase total.

### BUG-011

**A question rejected by Redstein could reach the provider on a later turn.** After a one-character question and a 50,000-character reply, Redstein saved a 20,000-character follow-up before [the ask route](../../services/api/app/api/ask.py) rejected it with HTTP 400. Sending `Short` then included the rejected text in the provider request. A 63,984-character follow-up blocked even `Short`.

[Fix a3b1869](https://github.com/jcred97/redstein-ai/commit/a3b18698177fb524f9f7a4228f8191bd70608d1c) makes the [conversation repository](../../services/api/app/db/conversation_repository.py) apply the [BUG-008 budget check](#bug-008) before saving a new question or creating a branch. Older chats have no record of why a question went unanswered. The original fix omitted unanswered questions that exceeded the budget. [M3](../engineering/backend.md#what-happens-when-you-send-a-desktop-message) now excludes all unanswered questions from later requests, summaries and branch history. The [SQLite upgrade](../engineering/backend.md#sqlite-ownership-and-migrations) preserves the local transcript and distinguishes new questions checked against filtered history.

Verified on 2026-12-16 with [backend regression tests](../../services/api/tests/test_chat_context.py), in-memory SQLite and a mock provider. Invalid saves and branches returned HTTP 400 without changing the chat. For both follow-up sizes, the retry sent only the original exchange and `Short` in one request. Tests also covered streaming, summaries, a growing partial reply and branching after an upgrade with several rejected retries. Valid unanswered messages stayed in context.

### BUG-013

**Quoted Markdown tables lost their cell boundaries in Word and PDF exports.** Adding `>` to every line of a two-column table with headings `Item` and `Price` and one row of `Tea` and `50` collapsed it into `ItemPriceTea50`. The same table outside a quote kept all four cells.

[Fix dc5bcac](https://github.com/jcred97/redstein-ai/commit/dc5bcac26eeb76638402b93e7965dbebe289474b) makes the [shared export parser](../../apps/desktop/src/documents/markdownBlocks.ts) keep quoted tables separate from the text around them. Both exporters indent the table and italicize its contents to match the quote. Tables inside list items and footnotes use line breaks between rows and vertical bars between cells.

Verified on 2026-12-17. The [Word test](../../apps/desktop/tests/export-word.test.ts) found two rows of two editable cells in the generated DOCX, indented between the original quoted paragraphs. The [PDF test](../../apps/desktop/tests/export-pdf.test.ts) checked the positions of all four labels in the generated file and confirmed two aligned columns on two distinct rows. [Parser tests](../../apps/desktop/tests/export-chat.test.ts) cover nested quotes, list items, strikethrough, footnotes and a missing cell.

### BUG-015

**Reopening a draft reset the selected model and intelligence level.** With Sol and Medium last used, choosing Luna and None for `Sample` and opening **New chat** cleared both choices. Reopening **Draft · Sample** restored the text but displayed and sent Sol and Medium.

[Fix c0aa6fb](https://github.com/jcred97/redstein-ai/commit/c0aa6fba6fb473408641231e4d1c96aacb00edde) makes the [session component](../../apps/desktop/src/chat/session/ChatSession.tsx) keep explicit choices with each draft when switching chats or workspaces. Only sending a message updates the defaults. If the selected model becomes unavailable, the user must choose another one before sending. If only the intelligence level becomes unavailable, the draft keeps its model and uses a supported level.

Verified on 2026-12-17 with [model picker tests](../../apps/desktop/tests/models.test.tsx) and a [saved chat regression test](../../apps/desktop/tests/conversations.test.tsx) in jsdom with a simulated Electron bridge. The new chat kept Sol and Medium. The reopened draft displayed and sent Luna and None. A Sol draft kept its High setting even after another chat sent a message with Astra. Tests also covered a missing model and a change in supported levels after visiting **My desk**.

### BUG-016

**Clearing a restored draft removed its project.** After reopening a Travel draft from **All projects**, erasing the last character changed the composer to **No project**. The first save omitted the project ID because clearing the text also discarded the draft’s assignment.

[Fix 9d49ff8](https://github.com/jcred97/redstein-ai/commit/9d49ff86efd510ba14b71f1066b3231e673969c5) preserved a restored draft’s project when the sidebar showed a different filter, even after clearing the composer. Opening another chat released the empty draft.

Verified on 2026-12-17 with the original composer selector regression tests in jsdom and a simulated Electron bridge. Replacing `Flights` with `Hotels` kept Travel selected, left the sidebar on **All projects** and sent the Travel ID with the first save. Explicitly choosing Work or **No project** changed the save destination. Visiting **My desk** and returning preserved the assignment, and **New chat** opened an unassigned composer without losing a second Travel draft.

### BUG-017

**Resending a failed question after switching models duplicated it in the original chat.** When Sol failed before displaying a reply to `Sample`, switching to Luna and pressing **Enter** or **Send message** added a second turn to the same conversation. Only **Retry** created a separate chat.

[Fix c771de2](https://github.com/jcred97/redstein-ai/commit/c771de21903d952894b72e32b9c317706661be23) makes the [chat session](../../apps/desktop/src/chat/session/useChatSession.ts) check whether the restored text still matches the saved, unanswered turn. The [session component](../../apps/desktop/src/chat/session/ChatSession.tsx) applies the same [retry behavior](../design/ask-redstein.md#step-817--message-actions) to all three actions. Keeping the same model reuses the turn. Switching models creates a separate chat.

Verified on 2026-12-17 with [message action tests](../../apps/desktop/tests/message-actions.test.tsx) and [reply tests](../../apps/desktop/tests/replies.test.tsx) in jsdom with a simulated Electron bridge. Each action created one branch and sent one Luna request, leaving the original Sol turn intact. A failed branch could be retried with the selected intelligence level. Editing the text or attaching a file sent a new turn in the original chat. When the first save failed, resending saved the question once in that chat.

### BUG-018

**Whole-chat Markdown exports could point to the wrong sources.** Two replies used `[A][source]` and `[B][source]` with different destinations. Both also used `[^1]`, defined as Alpha in the first reply and Beta in the second. Markdown treated the whole file as one document, so both links led to `/a` and only Alpha appeared.

[Fix c02825f](https://github.com/jcred97/redstein-ai/commit/c02825f048da39d74475618d7621a5bd16a6e857) makes the [Markdown exporter](../../apps/desktop/src/documents/exportMarkdown.ts) give conflicting labels separate names in the download. It checks each message independently so that a question or reply cannot borrow another message’s definition. Unique labels, code samples and single-reply exports keep their original Markdown.

Verified on 2026-12-17 with [regression tests](../../apps/desktop/tests/export-markdown.test.tsx) that rendered the downloaded Markdown using React Markdown and remark-gfm. A led to `/a` and B led to `/b`. The first note pointed to Alpha and both references in the second reply pointed to Beta. A separate check with 40 synthetic replies confirmed all 40 link destinations and all 40 footnote targets.

### BUG-019

**Navigating away during branch creation left the new chat unanswered.** With branch creation delayed, choosing **New chat** after **Regenerate reply** or **Send in new chat** added the branch to Recents but made no reply request. Reopening it showed **Retry** with no error. Staying in the original view sent one request and saved the answer.

[Fix c2c4988](https://github.com/jcred97/redstein-ai/commit/c2c498867ca82d157ee16672d937a1dbf895914c) makes the [chat screen](../../apps/desktop/src/screens/ChatScreen.tsx) start each confirmed branch in its own chat session. Navigation determines whether the branch opens on screen. If the user has moved elsewhere, the reply runs in the background with the model and intelligence level chosen for that branch.

Verified on 2026-12-17 with [message action tests](../../apps/desktop/tests/message-actions.test.tsx) in jsdom and a [simulated Electron bridge](../../apps/desktop/tests/desktop.tsx). Both actions sent one request and saved one answer whether the user stayed or moved to a new chat. The original exchange stayed intact, and the new draft kept its text, model and keyboard focus. Switching to **My desk** preserved the original chat on return. Reopening a running branch created by **Retry** sent no duplicate request, and a simulated failure appeared in that branch and could be retried there.

### BUG-020

**Retrying an earlier question cleared a separate draft’s model and intelligence level.** The draft kept its text but inherited Luna and Medium after another chat sent a message. Without **Retry**, the draft kept Sol and High.

[Commit 14ee5f6](https://github.com/jcred97/redstein-ai/commit/14ee5f6b3f0ad74c95c23f8fd80d9fe772bf5c20) removed the model and effort resets from the send callback and introduced [per-chat model selection](../../apps/desktop/src/chat/models/useChatBinding.ts). The current desktop passed the regression check without further application changes.

The [model tests](../../apps/desktop/tests/models.test.tsx) open an unanswered Sol question, type `Separate followup` and choose High. With and without retrying the earlier question, they send `Second` in a new chat using Luna and Medium. Back in the original chat, the composer still shows the draft, Sol and High. The outgoing request uses those settings and a new turn ID in the original chat.

### BUG-021

**Creating a project during startup hid existing projects and their Canvas controls.** Creating `New` before the initial project list arrived caused the desktop to discard the entire list. The saved chat `Itinerary` still opened, but its project `Old` disappeared from the sidebar along with access to **Open canvas** and **Project context** until restart.

The original fix tracked project IDs that changed during each load. It kept local creations, renames and deletions while accepting the remaining projects from the response. It ignored responses from earlier visits to Ask Redstein.

Five original project regression cases covered lists captured before and after creation, a list that arrives before creation is confirmed, and lists that predate a rename or deletion. Each verified the sidebar and both project controls in the saved chat. A separate check confirmed that a delayed response arriving after a round trip through Finance could not replace the newer list.

### BUG-022

**The desktop treated unreadable HTTP 200 responses as successful requests.** Truncated JSON or a failed body read returned `{}` through the Electron bridge. This could clear the unsaved reply warning without a readable acknowledgement. No data loss was observed.

The [API client](../../apps/desktop/electron/ipc/api-client.cjs) now waits for JSON parsing to succeed before returning data. Malformed JSON and interrupted reads produce recoverable errors. A failed HTTP request still shows the server’s error detail when available.

Three [IPC regression cases](../../apps/desktop/tests/ipc.test.js) failed before the fix and passed afterward with mocked HTTP 200 responses. Truncated and interrupted history reads returned errors. A truncated save acknowledgement also returned an error, and retrying the same turn with a readable acknowledgement succeeded.

### BUG-026

**A direct Ollama save could switch a chat with attachments or unanswered questions to a local model.** The explicit local-only lock rejected these histories, but a direct save returned HTTP 200. An Uncensored save also permanently blocked cloud models for that chat.

The [conversation repository](../../services/api/app/db/conversation_repository.py) now checks the saved history before switching to either Ollama connection. The explicit lock uses the same check. A rejected switch leaves the original conversation and local-only flag intact.

All four [regression cases](../../services/api/tests/test_chatgpt_history.py) failed before the fix and passed afterward. Each paired a text attachment or unanswered question with a standard or Uncensored model in a temporary database. Both the explicit lock and direct save returned HTTP 409. Reloading the chat and checking its route after each attempt confirmed that the history, connection and local-only flag were unchanged.

## Maintaining this register

1. Search for the symptom first. Give each new report the next unused `BUG-NNN` ID. Keep its heading stable so links survive status changes.
2. Start under **Needs reproduction**. Move confirmed reports to **Open** with steps, expected behavior and observed behavior. Use synthetic examples and omit credentials and personal data.
3. Move the same entry to **Fixed** after verification. Link the commit and describe the regression check. If the symptom returns, reopen the entry and preserve its history.
4. For a lengthy investigation, link a file such as `bug-003-long-chat-summaries.md` from the entry. Keep the cause, fix and test evidence together in that file.

## Other review findings

SQLite foreign-key enforcement and bundle size are maintenance work. Closing the Windows desktop currently stops a matching manually started API by [documented design](../setup.md#windows-desktop-preview). Track a change to that behavior as a product decision.
