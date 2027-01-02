# Redstein desktop plan

**Next planned feature** · [L4.0.4](#l40-local-profile) will automatically use relevant saved profile details in local Ask Redstein chats. [M1 database verification](engineering/backend.md#m1-on-disk-verification), [M2.4 combined verification](engineering/architecture.md#m24-combined-verification) and [M3 reply saving](engineering/architecture.md#m3-reply-saving) are complete.

**Code health** · The [audit](engineering/code-health.md) reproduced four issues. [H1 · API disconnect](bugs/README.md#bug-031), [H2 · Stop during the first local Coding request](bugs/README.md#bug-032), [H3 · Unsaved Coding replies](bugs/README.md#bug-033) and [H4 · API model refresh](bugs/README.md#bug-034) are fixed. The [local model catalog](engineering/local-chat-rollout.md#catalog-verification) shipped separately.

**Already working** · Ask Redstein supports ChatGPT, OpenAI API and [local llama.cpp chat](setup.md#chat-with-llamacpp). The [sidebar](design/ask-redstein.md#step-818--conversation-management) shows the newest chats first. [Canvas](design/ask-redstein.md#step-8113--canvas) works without a project, even before the first message.

**Local images** · Ask Redstein can send image requests to [ComfyUI on this PC](setup.md#local-image-generation) and reopen the result in [Image Canvas](design/ask-redstein.md#image-canvas). The integration is optional and off by default. Pixel art from square emoji works independently.

**Coding paused** · When work resumes, [live Codex exploration through ChatGPT](setup.md#p442362-live-codex-exploration) still needs an import-chain and exact-answer check before API work.

## Development focus

Focus development on the Windows app in `apps/desktop`. The legacy browser app has been removed. Preserve its existing conversations and saved memories when changing [local storage](engineering/backend.md#sqlite-ownership-and-migrations).

The shared backend stays on [Python, FastAPI and SQLite](engineering/backend.md#why-redstein-keeps-python). The [Windows x64 preview](setup.md#windows-python-bundle) now includes its own runtime. The packaged API passed startup, persistence and shutdown checks on the development PC. [L3.7](#l37-offline-windows-package-verification) covers the remaining offline test on a clean PC. macOS and Linux packages and migration between preview data folders remain future work.

## Proposed Ask Redstein tasks

**Maturity goal** · Use Ask Redstein as the primary personal assistant for [30 consecutive days](#l6-30-day-trial) without regularly switching to another app to finish core tasks. Review the results before deciding whether to resume Coding.

L3.1 and L3.2 apply to Ask Redstein and Coding. L3.3 manages the shared llama.cpp engine. L3.4–L3.6 verified reply quality, longer conversations and local attachments in Ask Redstein. Coding stays on hold.

**Remaining order** · [L4.0 Profile](#l40-local-profile) → [L4.1–L4.7 memory and search](#l4-persistent-memory-and-chat-history-search) → [L5 recovery and backups](#l5-draft-recovery-and-local-backups) → [L6 trial and review](#l6-30-day-trial) → [L3.7 offline Windows package verification](#l37-offline-windows-package-verification). Schedule M4–M8 alongside the related work below.

| Step | User-visible goal | How to check it |
|---|---|---|
| L3.1 · Implemented | On **Send**, load the selected local model if needed. Show **Loading model…** in reply activity, then send the message once. | Selecting a model starts no load or request. Confirm before replacing a loaded model. Never interrupt an active reply. On cancellation or failure, keep the draft and send nothing. Preserve saved chat bindings and local-only locks. |
| L3.2 · Implemented | [Switch local models](#l32-local-model-switching) between replies in either workspace while keeping the conversation on this device. | Switch from Local to Uncensored and back. Verify recall, model change notices and the last saved selection after restart. |
| L3.3 · Implemented | [Unload the idle chat model](engineering/local-chat-rollout.md#l33-automatic-model-unloading) after 5, 15, 30 or 60 minutes, or choose Never. | Check the countdown in Local settings. Keep active replies running, preserve drafts and reload the selected local model on the next Send. |
| L3.4 · Recall verified | Improve accuracy, tone and instruction following. | The [L3.4.4 comparison](engineering/local-chat-rollout.md#l344-local-reply-comparison) exposed a regression in Gemma. After the [same-chat recall fix](engineering/local-chat-rollout.md#same-chat-recall-fix), both models recalled 6/6 codes and avoided guesses in 6/6 empty chats. Both repeated these results in L3.5.4. |
| [L3.5 · Verified](#l35-longer-local-conversations) | Keep important details in longer local conversations. | Both models recalled an early correction and an unchanged fact across restarts and model switches. Both preserved the draft and saved history when the request exceeded the context window. |
| [L3.6 · Complete](#l36-local-attachments) | Use [attachments](design/ask-redstein.md#step-819--chat-attachments) in local Ask Redstein chats for one message. | [Gemma and Qwen handled all ten formats](engineering/local-chat-rollout.md#l365-local-attachment-verification). Redstein saves the question and completed reply, which can quote file content. Reattach a file to read it again. |

### L3.2 Local model switching

The [live Coding check](setup.md#live-coding-model-switching) passed with Gemma → Qwen → Gemma. After a restart, Gemma recalled all four details from the earlier turns.

**Multiple downloads per category · Complete.** Each compatible model needs [one catalog entry](engineering/local-chat-rollout.md#add-a-local-chat-model). First launch keeps Gemma and Qwen as defaults. Settings lists every entry and installs only the selected models. [Offline checks](engineering/local-chat-rollout.md#catalog-verification) covered additional text and vision models, repair and reopening the library.

- Let users choose another llama.cpp model within or across **Local** and **Uncensored** between saved replies. Apply the choice on the next **Send** and include the completed exchanges. Keep legacy Ollama chats read-only.
- Keep local chats permanently on this device. Block switches between local and cloud in both directions in the picker and backend. Verify the restriction survives Stop, failure, switching back to Standard and restart. Preserve existing ChatGPT and API switching rules.
- Keep L3.1 loading and confirmation behavior. If loading fails, the user cancels or the history exceeds the selected model's context limit, explain why and preserve the draft and history. Never switch models or retry automatically.
- Save the model and category for each reply. Show changes in the transcript and restore the latest successfully saved model when reopening the chat. Verify older replies retain their original model.

### L3.5 Longer local conversations

The [local trials](engineering/local-chat-rollout.md#l35-context-window-trials) support using more of the current conversation on both verified models. Keep the complete transcript in SQLite and send the verified exchanges in order. Avoid silent truncation, automatic summaries and retries. [L4](#l4-persistent-memory-and-chat-history-search) covers memory across chats.

| Step | Scope | Verification |
|---|---|---|
| [L3.5.1 · Implemented](engineering/local-inference.md#l351-hardware-aware-context) | Choose 4,096, 8,192 or 16,384 tokens at load time using the verified weights, backend and available memory. | Exercise both defaults, manual and automatic loads, CPU, CUDA, changing memory and custom weights. Check the effective window in Settings. |
| [L3.5.2 · Implemented](engineering/local-inference.md#l352-local-ask-token-budgeting) | Count the fully formatted local Ask request with the loaded model. Leave at least 512 tokens for a reply. Keep the ChatGPT character check separate. | Compare counts to actual usage for both models, including multilingual text and model switches. Test the last fitting request and the first overflow. |
| [L3.5.3 · Implemented](engineering/local-inference.md#l353-local-context-limit-recovery) | Explain whether the message, saved history or reply exhausted the window. Preserve the draft, saved turns and local-only lock. | Test oversized input, a reply cut short, cancellation and text typed during generation. Save no incomplete turn. |
| [L3.5.4 · Verified](engineering/local-chat-rollout.md#l354-longer-conversation-verification) | Repeat the [short recall checks](engineering/local-chat-rollout.md#same-chat-recall-fix) and exercise longer conversations in the desktop app. | Each model passed 14/14 long recall questions and 8/8 recovery cases on CUDA. All 750 synthetic exchanges across 15 local chats survived the final restart. |

### L3.6 Local attachments

The [attachment trials](engineering/local-chat-rollout.md#l36-local-attachment-trials) support a shared approach for **Local** and **Uncensored** in Ask Redstein. Keep selected files on this device and use them only for the current request. Save the question and completed reply, which may quote a file. Require reattachment to inspect the source again. Keep OpenAI API file storage, ChatGPT restrictions and Coding repository permissions separate.

| Step | Scope | Verification |
|---|---|---|
| [L3.6.1 · Complete](engineering/local-inference.md#l361-local-text-attachments) | [Pick, drop, paste, preview and remove](setup.md#attach-text-to-a-local-message) UTF-8 TXT, Markdown (.md) and JSON files. CSV now uses the range picker in L3.6.3. Keep the draft limits of four files, 10 MiB combined and 100,000 text characters. | Find a phrase in selected files. Count the full request with the loaded model and reserve 512 reply tokens. Recover the draft and files on failure. Prevent transfer to a cloud connection. |
| [L3.6.2 · Complete](engineering/local-inference.md#l362-local-document-attachments) | [Preview and compare](setup.md#compare-local-documents) DOCX body text and selectable PDF text locally with source labels. | Both models compared a Word table with a two-page PDF. Unreadable pages, locked files and unsupported content stop the selection with recovery guidance. |
| [L3.6.3 · Complete](engineering/local-inference.md#l363-local-spreadsheet-ranges) | [Choose a visible CSV or XLSX range](setup.md#total-a-local-spreadsheet-range) and show its exact decimal sum alongside the source. | Both models reported the correct totals for 24 values, a refund and a second sheet. Hidden cells, incomplete ranges and formulas with or without cached results block attachment. |
| [L3.6.4 · Complete](#l364-local-images) | [Ask about images](setup.md#understand-image) or [review printed English text](setup.md#read-printed-text) locally. | [Both modes worked together](engineering/local-chat-rollout.md#l3646-desktop-verification) on Gemma and Qwen. Each model used the approved text from one image and the visual content of another. |
| [L3.6.5 · Complete](engineering/local-chat-rollout.md#l365-local-attachment-verification) | Test mixed files, unrelated content, misleading instructions, overflow, Stop, manual retry, switching and restart on both models. | The final chat reopened with 23 completed exchanges, both model changes and zero saved attachments. Follow-ups omitted source files. A simulated cloud switch blocked Send. Check important answers against the source. |

#### L3.6.4 Local images

Offer **Understand image** for scenes, charts and screenshots and **Read printed text** for reviewed English text. The first uses the selected model's matching vision projector. The second uses bundled optical character recognition (OCR) without a projector. Explain an unavailable option and preserve the draft. Never switch modes or send files to a cloud provider automatically. Keep [ComfyUI image generation](setup.md#local-image-generation) separate.

| Step | Scope | Verification |
|---|---|---|
| [L3.6.4.1 · Complete](setup.md#vision-projectors) | Automatically include the [matching vision projector](engineering/local-chat-rollout.md#verified-vision-projectors) with every default model download in the setup wizard and Local settings. | [Check both files](engineering/local-chat-rollout.md#l3641-projector-installation) before marking installation complete. Keep verified models on cancellation and retry only missing files. |
| [L3.6.4.2 · Complete](setup.md#test-vision-loading) | Verify the model, projector, memory, vision support and context. Ask before reloading the same text model with vision on Send. | [Both defaults loaded on CPU and CUDA](engineering/local-chat-rollout.md#l3642-vision-loading), including 4,096-token checks. Tests covered busy replies, cancellation, low memory and a simulated image draft. |
| [L3.6.4.3 · Complete](setup.md#preview-local-images) | Pick, drop, paste, preview and remove still PNG, JPEG and WebP images. Convert WebP to PNG locally. Limit each image to 8,192 pixels per side and 16 megapixels. Keep four files and 10 MiB per draft. | [Electron checks](engineering/local-chat-rollout.md#l3643-image-selection) confirmed orientation, transparency and identical thumbnail and preview bytes. Malformed and oversized files preserved the draft. |
| [L3.6.4.4 · Complete](setup.md#understand-image) | **Understand image** sends validated images with the current question. Count the full request, reserve 512 reply tokens and tune image detail per model. | [Both models](engineering/local-chat-rollout.md#l3644-understand-image) matched token counts for single and multiple images, mixed files and long histories. Verified the one-token boundary, small text, misleading instructions and text-only follow-ups. |
| [L3.6.4.5 · Complete](setup.md#read-printed-text) | **Read printed text** uses the shared offline English OCR worker. Limit image scaling and let users review and correct the result. | [Both models received only approved text](engineering/local-chat-rollout.md#l3645-read-printed-text) and its file name without a projector. Checked clean and small print, shapes, cancellation and retry. |
| [L3.6.4.6 · Complete](engineering/local-chat-rollout.md#l3646-desktop-verification) | Verify both image modes in Ask Redstein, including Stop, manual retry, model switching and restart. | After the second restart, the chat held nine completed exchanges and zero attachments. Follow-ups omitted the files and switching to a simulated API blocked Send. Saved replies can quote the files. |

### L4.0 Local profile

Today the [Profile form](design/ask-redstein.md#local-profile-and-personalization) saves details and updates navigation. AI requests still exclude those fields. The [L4.1.1 review](engineering/code-health.md#before-adding-memory) is complete. Resume memory storage at L4.1.2 after L4.0.4.

| Step | Goal | How to check it |
|---|---|---|
| L4.0.1 · Complete | Replace the static name in **Settings → Profile** with editable, optional personal details. | Edit and clear fields, check keyboard navigation and narrow windows. Leave without saving and verify that the edits are discarded. |
| L4.0.2 · Complete | Give each [local profile](engineering/backend.md#local-profile-and-memory-ownership) a stable ID and save its details in SQLite. | Save, restart and verify edits and cleared fields. A second profile starts empty. Changing a connected account leaves the profile intact. |
| L4.0.3 · Complete | Show the saved name and initials in the navigation menu and profile button. | Rename the user and verify both update immediately and after restart. Check the empty profile fallback. |
| L4.0.4 · Next | Explain automatic use beside **Save**. Supply only relevant saved fields [across Local and Uncensored models](engineering/architecture.md#personalization-across-local-models) in Ask Redstein. | Change a preferred name, switch from Gemma to Qwen and inspect a fresh request. Clear it, restart and check again. Test an empty profile, unrelated questions and the context limit. Exclude Coding, image generation and cloud requests. |

[Profile tests](../apps/desktop/tests/profile-settings.test.tsx) covered editing, clearing, tab order and resetting on exit. The 34 Profile and provider tests, 16 architecture checks and production build passed. An isolated Electron preview showed no horizontal overflow at 395, 640 and 1,150 pixels.

L4.0.2 passed 265 targeted desktop tests, 16 architecture checks, 183 backend tests and the production build. Four isolated Electron launches used the Profile component, preload, IPC handlers and FastAPI on a temporary port. A synthetic name survived restart, a second profile opened blank and clearing the name persisted after reopening. [Backend checks](../services/api/tests/test_desktop_profile.py) cover two profiles, invalid updates and upgrading a version 14 database with legacy memories.

L4.0.3 passed 109 targeted desktop tests, 16 architecture checks and the production build. Four isolated Electron launches exercised the navigation rail and Profile form with synthetic data and a temporary SQLite database. Saving changed the initials immediately, reopening restored them, a second profile stayed blank and clearing the name restored the generic icon across restarts.

### L4 Persistent memory and chat history search

**Planned behavior** · Local and Uncensored Ask chats will automatically use relevant profile details, save useful long-term facts and preferences, retrieve memories and recall relevant past chats. No switches or per-memory approvals are required. Users can review and change memories, exclude individual chats or start a temporary chat.

Use [completed exchanges](engineering/architecture.md#m3-reply-saving) from the current desktop profile’s local Ask chats. Keep unanswered questions visible in their original transcript. Manual search remains separate from automatic recall. A search match alone never makes a chat eligible for personalization.

Keep all personalization on this PC. Exclude Coding, cloud chats, legacy browser data and image generation. Give the model only relevant facts or excerpts that fit the [context budget](#l35-longer-local-conversations). Preserve the current conversation and reply allowance. Never give the model direct database access.

Apply these boundaries as each feature ships. Starting at L4.0.4, temporary chats bypass personalization. They never create memories or become sources for later replies. From L4.1.3, users can exclude individual chats from new memory creation and past chat recall.

| Step | User-visible goal | How to check it |
|---|---|---|
| L4.1.1 · Complete | Review existing SQLite ownership and local model instructions. | [Review findings](engineering/code-health.md#before-adding-memory) cover the legacy table and both prompt paths. |
| L4.1.2 | Store saved memories separately in SQLite under the L4.0.2 profile and Ask workspace. | Check new and upgraded databases, profile isolation and preservation of legacy data. |
| L4.1.3 | Automatically save durable facts and preferences the user states in completed exchanges. Keep profile fields editable only through Profile. | Mention “I prefer metric units” in passing. Verify one memory without a prompt, even after a save retry. Skip one-off instructions, assistant guesses, attachments and incomplete turns. |
| L4.1.4 | Automatically retrieve relevant memories for local Ask replies. | Inspect both models’ requests for a recipe and an unrelated question. Include the unit preference only where useful and count it against the context budget. |
| L4.1.5 | Verify persistence, retrieval and privacy. | Restart, switch models and ask in a new chat. Check other profiles, temporary chats, Coding and cloud requests for leaks. Verify excluded chats create no memories. |
| L4.2 | Reconcile repeated facts and corrections automatically. | Repeat a preference in different words, then correct it. Verify one current memory. A conflicting statement must never silently change the saved profile. |
| L4.3 | View, edit, delete or clear saved memories in Settings. | Correct a preference, delete it and test clearing all memories. Preserve original transcripts. Check after restart that older turns cannot automatically restore corrected or deleted facts. |
| L4.4 | Extend [Search chats](design/ask-redstein.md#step-818--conversation-management) to search user messages and replies locally. Show matching snippets and open the matching turn. | Find a phrase absent from the title. Check active and archived filters, title matches and deleted chats. |
| L4.5 | Automatically recall relevant excerpts from past local Ask chats. Link to the turns used. | Ask about an earlier discussion and follow the source link. Exclude unrelated, deleted, temporary and excluded turns. Check that old excerpts cannot reintroduce corrected or deleted memories. Verify an honest answer when no match exists. |
| L4.6 | Use local embeddings to find related messages with different wording. | Find a paraphrased detail offline. Keep keyword search available without embeddings and remove deleted messages from the index. |
| L4.7 | Verify automatic personalization, chat exclusions and temporary chats together. | Inspect requests and stored records across restarts and model switches. Test matching, empty, conflicting and deleted data, a full context window and profile isolation. Verify temporary chats neither use nor supply personal context. Recheck excluded chats, Coding and cloud requests. |

### L5 Draft recovery and local backups

Today, Redstein keeps [unsent messages and unsaved Canvas edits](setup.md#local-data) in memory. Backups are manual. Test the proposed features with sample data in a temporary profile and a [separate test database](engineering/backend.md#sqlite-ownership-and-migrations).

| Step | User-visible goal | How to check it |
|---|---|---|
| L5.1 | Recover or discard unfinished work after an unexpected shutdown. | Leave different drafts in two chats and edit a Canvas document. Interrupt the app and reopen offline. Check that each draft returns to the right chat without sending. Recover the edits without overwriting a newer document. Discard one draft and verify it stays gone after restart. |
| L5.2 | Let users enable automatic backups to a local folder. | Verify the backup includes saved Ask chats, Canvas documents, current Ask memories and chat exclusions. List any files kept separately, such as [folder-only images](design/ask-redstein.md#image-canvas). Exclude credentials, model weights, Coding records and legacy browser data. |
| L5.3 | Restore a local backup without losing existing work. | Restore offline into an empty test database. Reopen chats and documents. Verify memories, chat exclusions, model choices, account bindings and local-only restrictions. Check that older turns cannot revive facts deleted before backup. Reject a damaged backup without changing existing data. |

### L6 30-day trial

After L5, use Ask Redstein as the primary assistant for 30 consecutive days. Include offline days and ordinary restarts. Try these tasks alongside everyday work.

- Mention a preference for Python explanations that use Apex examples. Verify automatic saving and compare a new local chat with a temporary chat.
- Find a past discussion by a phrase that appears only in a reply. Open the exact message. Check that an automatic reference links to it, then exclude that discussion and repeat in a fresh chat.
- Compare two versions of a proposal locally, save a revision in Canvas and continue editing it the next day.

Keep a private log of the date, task, problem and workaround. Leave out conversation text and file contents.

**Review after day 30** · Identify tasks that repeatedly required another app. Fix the underlying problems and retry those tasks. Consider resuming Coding once everyday work no longer depends on recurring workarounds and any issues with data loss or unintended sharing have been resolved and retested.

Voice, specialist agents, autonomous tasks, calendar and email integrations, advanced media generation, additional providers and cross-device sync can wait until after this review.

### L3.7 Offline Windows package verification

Run this final check after the [L6 trial and review](#l6-30-day-trial). On a clean Windows x64 PC without Python or Ollama, copy the full [Windows package](setup.md#windows-python-bundle) to a writable folder. Copy the [Gemma and Qwen GGUF files](setup.md#chat-with-llamacpp) separately.

1. Disconnect external networking and open `Redstein.exe`.
2. Save a Canvas document and reopen it.
3. Use [Add GGUF](setup.md#local-model-library) and the native Windows file picker to register Gemma as **Standard** and Qwen as **Uncensored**.
4. Load one model at a time and complete a chat exchange with each.
5. Restart Redstein while still offline. Reopen chat history and verify that both questions and replies are saved.

## Maintainability and performance

**M1–M8** · M1–M3 are complete. Schedule M4–M8 when the related code changes. Review each refactor separately from feature work and follow the [verification steps for code moves](engineering/architecture.md#architecture-cleanup). The A1–A11 cleanup remains complete.

The [code health audit](engineering/code-health.md) records H1–H12, [synthetic performance measurements](engineering/code-health.md#performance-baseline) for M7 and [proposed follow-ups](engineering/code-health.md#proposed-follow-ups) M9–M13. The proposals have no scheduled phase yet.

| Step · Priority | When | Change | How to verify it |
|---|---|---|---|
| M1 · High | Complete | [Index messages by conversation](engineering/backend.md#chat-list-query-experiment) so SQLite can find the latest model without scanning unrelated messages. | [Fresh and upgraded databases](engineering/backend.md#m1-on-disk-verification) used the index and returned identical summaries in both workspaces, including model changes, legacy chats and tied timestamps. |
| M2.1 · High | Complete | Create [chat action menus](engineering/architecture.md#chat-history-rendering) only when **More** (…) opens. | With 1,000 chats, the initial menu count fell from 1,000 to zero. Verified keyboard access, dismissal and actions in the sidebar, compact picker and header. |
| M2.2 · High | Complete | Render only the active [chat history layout](engineering/architecture.md#chat-history-rendering) and limit sidebar rows to the visible area and a small buffer. | With 1,000 active chats at 1,200 × 740 pixels, the sidebar rendered 20 rows initially and 25 in the middle. Verified resizing, scrolling, keyboard navigation and opening the last archived search result. |
| M2.3 · High | Complete | Load [generated image previews](engineering/architecture.md#generated-image-previews) within 400 px of the visible conversation. | Initial reads fell from 100 to 2 in both test layouts. Verified scrolling, missing files, copying the original PNG, opening Canvas and releasing preview URLs. |
| M2.4 · High | Complete | [Verify both layouts](engineering/architecture.md#m24-combined-verification) with long histories and image conversations. | With 2,000 chats and 100 image replies, both layouts passed menu, search, keyboard and Canvas checks. [Compact Search](bugs/README.md#bug-030) keeps the latest reply visible and preserves earlier reading positions. |
| M3 · High | Complete | [Ask Redstein and Coding](engineering/architecture.md#m3-reply-saving) save only completed replies through [one typed helper](../apps/desktop/src/chat/session/saveDesktopTurn.ts). The direct API still saves the question and files before sending. | [Verify Stop, failure and save retry](setup.md#m3-reply-saving-checks). Check account, project and previous turn IDs and exclude unanswered questions from follow-ups, summaries and branch history. |
| M4 · High | Alongside L4.1.3 automatic memory saves | Split [Electron chat handlers](../apps/desktop/electron/ipc/chat-handlers.cjs) by responsibility, one group at a time. Keep caller checks in Electron and preserve the preload interface. | Run the [IPC tests](../apps/desktop/tests/ipc.test.js) before and after each move. Verify rejected callers, cancellation and retries. |
| M5 · High | Alongside L4.2 memory corrections | Simplify Python’s [`save_turn`](../services/api/app/db/conversation_repository.py). Extract input validation first. Keep checks against saved data and the write in one transaction. | Retry the same save and confirm one exchange. Check that stale turns, invalid history, account mismatches and attempts to cross workspace or local-only boundaries leave stored data unchanged. |
| M6 · Medium | Alongside L5.1 draft recovery | Separate [chat session](engineering/architecture.md#how-a-message-travels) responsibilities for sending, streaming, stopping and retrying saves. Keep each session tied to its chat ID. | Run two simulated replies. Stop one early and check draft recovery. Repeat after text appears and check the visible partial reply. Verify the other chat finishes once and a save retry sends no new prompt. |
| M7 · Medium | Start with M1–M2, extend at L4.4 and repeat before L6 | Automate performance regression checks on synthetic histories. Measure listing chats, opening and saving a long chat, rendering the sidebar and searching messages separately. | Compare results on identical data. Flag repeated scans, excess rendering and unnecessary image reads. Record median timings and test conditions with each run. |
| M8 · Medium | Start with M3 and expand during M4–M6 | Introduce consistent formatting and linting for React, Electron and Python. Start with checks on changed files and keep formatting edits separate. | Confirm a sample violation is reported without rewriting files. Exclude dependencies, build output and local data. Retain the [architecture checks, tests and build](setup.md#useful-checks). |

## Chat reliability

Ask Redstein and Coding now [share the OpenAI API model list](bugs/README.md#bug-034). The four earlier checks below passed at the time. The Ollama save path and Ask Redstein project controls have since been retired.

| Order | Issue | Regression check |
|---|---|---|
| 1 · Fixed | [BUG-022 · Unreadable API responses](bugs/README.md#bug-022) | Simulate truncated JSON and an interrupted response body. Keep the current history and unsaved reply warning until a valid save acknowledgement arrives. |
| 2 · Fixed | [BUG-026 · Ollama history validation](bugs/README.md#bug-026) | Reject both a direct Ollama save and an explicit local-only lock when history includes attachments or unanswered turns. Verify the original connection, history and local-only flag are unchanged. |
| 3 · Verified | [BUG-020 · Retry and separate drafts](bugs/README.md#bug-020) | With and without Retry, switch chats and return. Verify the draft displays and sends its original model and intelligence level. |
| 4 · Fixed | [BUG-021 · Project creation during startup](bugs/README.md#bug-021) | The original check covered a project created while the list was loading. Today, reopen an older project chat from history and verify that Canvas opens independently. |

Canvas export includes regression coverage for [Markdown fences](bugs/README.md#bug-023), [link destinations](bugs/README.md#bug-024) and [footnote numbering](bugs/README.md#bug-025). Track the [Finance key warning](bugs/README.md#bug-027) separately.

## Completed desktop milestones

The [Finance review](engineering/finance-review.md#step-720-verification) closed Phase 3. The [Ask Redstein guide](design/ask-redstein.md) covers the desktop features added since then.

| Step | Delivered |
|---|---|
| 8.1.1–8.1.9 | Streaming chat, model controls, history, message actions, attachments and web search |
| 8.1.10–8.1.12 · Retired in Ask | Removed project folders, project context and the selectors above the composer. Use the navigation rail to switch workspaces. Older conversations remain in history. |
| [Chat sidebar](design/ask-redstein.md#step-818--conversation-management) | **Active chats** lists non-archived chats by last update without date groups. The header combines the filter, **New chat** and **Search chats**. The compact picker uses the same search and filters. |
| 8.1.13 · Standalone [Canvas](design/ask-redstein.md#step-8113--canvas) | “Open a canvas” opens a local Markdown editor without a model call. Each chat keeps its own unsaved edits. **Open reply in canvas** edits a copy. |
| 8.1.13.1 | [Local chat and reply exports](design/ask-redstein.md#step-81131--chat-and-reply-export) with strikethrough and numbered notes in Word and PDF |
| 8.1.13.2 | [Canvas export](design/ask-redstein.md#step-81132--canvas-export) includes the current title and unsaved edits in Word, PDF and Markdown. |
| 8.1.13.3 | [Ask for a draft in Canvas](design/ask-redstein.md#step-81133--ai-generated-documents) through the selected model. Substantial structured documents and code can open automatically after the reply is saved. This adds no second request and preserves existing edits. |
| Provider selector | OpenAI, Local and Uncensored offer live chat. |
| Ask Redstein reply length | All Ask connections request brief answers by default. [Two live comparisons](engineering/ask-verbosity.md) found mixed results. The additional Ollama example remains experimental. |
| L1.1 | The original [model picker](design/ask-redstein.md#step-814--model-and-intelligence-dropdowns) added **Local** and **Uncensored** preview tabs with disabled example models. Browsing them never downloads or runs a model. |
| L1.2 | Benchmarked Qwen on the local PC. |
| L1.3–L1.5.1 | Local chat moved to [llama.cpp](setup.md#chat-with-llamacpp). Keep [legacy conversations](setup.md#legacy-local-chats) readable and preserve local-only locks. |
| L2.5.1 | [Local model library](setup.md#local-model-library) registers single-file GGUF models without Ollama. Edit labels and categories, reconnect moved files and remove entries without deleting weights. Chat routing is unchanged. |
| L2.5–L2.6 | [Manual model management](engineering/local-inference.md#l25-model-management) and local chat in Ask Redstein and Coding. |
| L2.5.2, L2.7–L2.8 | [Ollama discovery, chat migration and weight copying](engineering/local-chat-rollout.md#how-the-implementation-changed) were implemented and later retired. Existing independent files and copies retain their IDs. |
| Ask defaults | Added Standard and Uncensored defaults and removed Claude and Gemini previews. Local replies use llama.cpp. |
| P1.1–P1.6 | [ChatGPT sign-in](setup.md#sign-in-with-chatgpt), verified identity, plan permission and protected session storage. |
| P1.7 | Settings checks for expired sessions and automatically tries to renew them. See [refresh and restart verification](engineering/architecture.md#chatgpt-session-refresh-verification). |
| P1.8 | [Disconnect ChatGPT on this PC](setup.md#disconnect-chatgpt) while keeping saved chats and the OpenAI API key. See [disconnect verification](engineering/architecture.md#local-disconnect-verification). |
| P2.1 | [AI connections](setup.md#sign-in-with-chatgpt) shows the available ChatGPT model count for accounts with plan access. |
| P2.2 | The [model picker](design/ask-redstein.md#step-814--model-and-intelligence-dropdowns) lets you browse and search ChatGPT models without changing the API model or draft. |
| P2.3 | Each chat keeps its selected connection. The model picker shows the active provider and keeps API requests separate from [ChatGPT model preferences](engineering/architecture.md#model-preferences-and-chat-binding). |
| P2.3.1 | [Intelligence levels](setup.md#how-redstein-chooses-intelligence-levels) are saved per ChatGPT model and account. |
| P2.4 | The [live ChatGPT check](setup.md#live-chatgpt-connection-check) verified a complete text reply using plan access without starting FastAPI or saving a chat. |
| P2.5 | [ChatGPT replies](setup.md#ask-redstein) stream in Ask Redstein. A failed request restores the draft. |
| P2.6 | [Stop response](design/ask-redstein.md#step-816--reply-activity) keeps visible ChatGPT text or restores the draft if no text has appeared. |
| P2.7 | Completed ChatGPT exchanges share [local history](engineering/architecture.md#conversation-metadata) with API chats and remain readable, even offline. |
| P2.7.1 | ChatGPT, OpenAI API and llama.cpp use one [Redstein identity](engineering/architecture.md#shared-assistant-identity). |
| P2.8 | [ChatGPT follow-ups](setup.md#verify-chatgpt-follow-ups) use completed exchanges from the active chat and check the linked account before sending. |
| P2.9 | [Local ChatGPT titles](setup.md#verify-local-chatgpt-titles) appear in the heading and **Active chats** while the reply streams. |
| P2.10 | [ChatGPT conversation limits](setup.md#chatgpt-conversation-limits) protect drafts and saved history when a request is too large. |
| P2.11 | [ChatGPT availability and usage](setup.md#chatgpt-model-availability-and-usage) offers model refresh and **Manage usage** while preserving drafts. |
| P2.12 | [New chats default to ChatGPT](setup.md#default-chatgpt-selection) with plan access and no previous connection choice or saved API model. |
| P2.13 | [Switch ChatGPT models](design/ask-redstein.md#step-814--model-and-intelligence-dropdowns) within a linked conversation and keep its saved context. |
| P2.13.1 | Linked ChatGPT chats use the same model picker heading, provider tabs and connection tabs as new chats. |
| Windows profile | Renamed the product to Redstein and migrated the local profile. Other installations using `redstein-desk` need the [manual migration steps](setup.md#windows-profile). |
| A1–A11 | [Desktop architecture cleanup](engineering/architecture.md#architecture-cleanup) grouped renderer code by feature, consolidated Electron modules and added automated dependency checks. See the [migration verification results](engineering/architecture.md#migration-verification). |

## Build order

Review each step before starting the next. P1–P4 identify provider work within Step 8, separate from the [product phases](#product-phases). See [desktop architecture](engineering/architecture.md) for implementation details.

| Order | Proposed scope | How to verify it |
|---|---|---|
| [P1 · ChatGPT connection](#p1--chatgpt-connection) · Complete | Sign in, check plan permission, refresh expired sessions and disconnect locally. | Sign in, restart, recover from expiry and disconnect without changing the API key. |
| [P2 · ChatGPT conversations](#p2--chatgpt-conversations) · Complete | Chat using the ChatGPT plan allowance. | Complete a follow-up with the API key disconnected. |
| **L1.5.1 · Local chat switching** · Complete | Keep history across model changes and enforce the local-only restriction on send. | Stop an Uncensored reply, reopen the chat and check that only local models are available. |
| [Chat reliability](#chat-reliability) · Complete | Protect saved replies, conversation routing and drafts. | Reopen older chats and verify that retries preserve current drafts. |
| [P3 · Codex chat](#p3--codex-chat) · Complete | Add Codex as a mode under OpenAI → ChatGPT in Ask Redstein. | Resume a text conversation with file access and commands disabled. |
| [P3.11 · Workspace separation](#p311--workspace-separation) · Complete | Keep Ask Redstein and Coding conversations separate. Only Coding requires a project. | Switch during a reply and reopen the app. Verify each workspace shows only its own saved chats. |
| [P3.11.8 · Fast and Ultrafast](setup.md#p3118-speed-verification) · Complete | Verify speed availability in both workspaces. | GPT-6.2 Sol accepted both Fast requests. Direct ChatGPT reported Standard. Codex did not report a tier. |
| [P3.11.9 · Reply statistics](#response-speed-and-statistics) · Complete | Show available output tokens and tokens per second beside reply actions. Keep timing and speed tier details in memory. | Check simultaneous replies and missing provider data. |
| [P3.11.10 · Standard Local in Coding](#standard-local-in-coding) · Complete | Add the loaded Standard library model to the Coding picker under **Local**. | Verify project ownership, local processing, reply statistics and reopening with the original model. |
| **[8.1.13.2 · Canvas export](design/ask-redstein.md#step-81132--canvas-export) · Complete** | Export the document being edited as DOCX, PDF or Markdown using the existing local exporters. | Export an edited reply copy. Verify the title, edits, strikethrough and notes. Exclude chat labels and unrelated messages. Make no AI request. |
| **[8.1.13.3 · AI-generated documents](design/ask-redstein.md#step-81133--ai-generated-documents) · Complete** | Ask Redstein to write a draft in Canvas or open an existing reply in the editor. | Ask for a project brief, compare it with the original conversation, revise it and export it. Preserve the source chat. |
| **[8.1.13.4 · File viewer and editor](design/file-viewer.md) · Complete** | Open external files in My desk. Edit copies of text, code, Markdown and delimited data. Preview Word, Excel, PDFs and images. | Check that read-only formats are clearly labeled and that opening a file leaves the original intact. |
| [Ask Redstein maturity](#proposed-ask-redstein-tasks) · In progress | Build Profile, memory and search in that order in L4, then recovery and backups in L5. Schedule M4–M8 with the related changes. | Review the [L6 30-day trial](#l6-30-day-trial) before deciding whether to resume Coding. Finish with [L3.7 offline Windows package verification](#l37-offline-windows-package-verification). |
| **8.1.14 · [P4 · Local repositories and coding agents](#p4--local-repositories-and-coding-agents) · Paused** | Start with local browsing, then add scoped access and approvals. | Selecting a folder sends no files. Verify the user can review context and reject edits and commands. |
| **Remaining Step 8 · Assistant isolation** | Extend the P3.11 workspace checks to stable assistant IDs before adding the Finance assistant. | Verify that renaming a specialist preserves its conversations and that other assistants cannot access them. |
| **Step 9 · Finance assistant** | Open a specialist panel over the selected Finance view using the shared chat components. | Minimize and reopen the panel. Verify its draft, thread, filters and scroll position survive independently of Ask Redstein. |

## Provider implementation steps

Build one row at a time. Add a regression test for each behavior change, run the [relevant checks](setup.md#useful-checks) and review the visible result. Commit each approved change separately so it can be reverted independently.

- Keep API key chat available as an explicit choice. Never switch to the key automatically, including for retries, titles or summaries. Leave Finance and receipt scanning unchanged.
- Share one authorized ChatGPT connection between direct chat and Codex. Keep credentials out of React, logs and chat history. Inference still sends requests to OpenAI and consumes eligible plan allowance.
- Start with text only. Keep unsupported actions disabled. Verify attachments, web search and citations, regeneration and branching in separate changes before enabling each for a new connection.

### P1 · ChatGPT connection

**Signed in** confirms identity. **ChatGPT plan access** reports the permission granted at sign-in. Sending a message verifies actual model access. See the [Sign in with ChatGPT desktop example](https://developers.openai.com/cookbook/articles/sign-in-with-chatgpt).

| Step | Change | Review check |
|---|---|---|
| P1.1 · Complete | Separate **ChatGPT** and **API key** rows. | API key controls work independently. |
| P1.2 · Complete | Previewed five connection states with sample data. | The temporary selector was removed when browser sign-in shipped. |
| P1.3 · Complete | Start browser sign-in with a stable installation ID. | **Sign in** opens the browser. Cancel and retry from Settings. |
| P1.4 · Complete | Verify identity and show the account. | Confirm the browser result and account details. Reject invalid callbacks and identity tokens. |
| P1.5 · Complete | Check granted plan permission. | A verified account without permission stays signed in and shows **Not granted**. Cancelling sign-in creates no session. |
| P1.6 · Complete | Encrypt credentials locally and restore unexpired sessions. | Restart and verify the account and permission reappear without exposing tokens to React. |
| P1.7 · Complete | Automatically refresh expired sessions during account checks. | Simulate expiry and verify the refreshed session survives restart. Simulate failed recovery and confirm the sign-in prompt appears. |
| P1.8 · Complete | Disconnect ChatGPT locally. | Restart and verify the session is gone, saved chats remain and API key chat still works. |

### P2 · ChatGPT conversations

Follow the [model discovery and streaming guide](https://developers.openai.com/siwc/token-sharing-open-source/models-and-inference). Test each request path with the key absent and with a configured test key. Assert zero key-based calls in plan mode.

| Step | Change | Review check |
|---|---|---|
| P2.1 · Complete | Load the signed-in account’s model catalog. | Switch accounts or disconnect and verify stale models disappear. Confirm discovery makes no API key requests. |
| P2.2 · Complete | Add ChatGPT to the animated picker alongside OpenAI API. | Switching lists preserves the draft and sends no message. |
| P2.3 · Complete | Store model preferences separately by connection and account. Bind each request to the active chat's provider before enabling Send. | Switch chats and restart. Verify the last model used elsewhere cannot override the active chat's provider. |
| P2.3.1 · Complete | Reuse the intelligence picker for ChatGPT models with supported levels. | Refresh and restart. Check that preferences stay separate by account, model and connection. |
| P2.4 · Complete | Send one isolated text prompt with plan authorization. | Consume the stream through completion with the API key disconnected. Save no chat yet. |
| P2.5 · Complete | Display streamed text in the chat. | See incremental output. An interrupted stream never appears complete. |
| P2.6 · Complete | Stop a ChatGPT reply. | Cancel mid-reply and verify later chunks are ignored. |
| P2.7 · Complete | Save completed ChatGPT turns in the [shared conversation tables](engineering/architecture.md#conversation-metadata). Keep the existing picker. | Restart and reopen a ChatGPT chat and a legacy API chat using the same model. Verify their connections stay distinct and ChatGPT makes no automatic title request. |
| P2.7.1 · Complete | Share the assistant name and core behavior across chat providers. | Check that each chat request includes the same identity, its own connection and the selected model. |
| P2.8 · Complete | Include the active chat’s saved exchanges in follow-ups. Require explicit account linking for older ChatGPT chats. | [Check recall after reopening](setup.md#verify-chatgpt-follow-ups), isolation in a new chat and blocked sends with a different account. |
| P2.9 · Complete | Save a local title from the first completed ChatGPT exchange. | Send the first message and verify the sidebar title persists without a second AI request. |
| P2.10 · Complete | Check the full ChatGPT history before sending. | Verify the local limit, provider errors and draft recovery without truncating history or using the API key. |
| P2.11 · Complete | Handle unavailable models and exhausted allowances. | Simulate failures before and during streaming. Preserve the draft or retry option and show the reason. |
| P2.12 · Complete | Default new chats to ChatGPT when authorized and no explicit preference exists. | Chat with the key disconnected. Preserve existing chats and explicit API choices. |
| P2.13 · Complete | Allow model changes within a linked ChatGPT chat. | Send a follow-up with another model. Verify the saved history, model change notice and last model after reopening. |
| P2.13.1 · Complete | Restore the shared model picker layout in linked ChatGPT chats. | Verify both connections appear in the picker and browsing preserves the draft. |
| P2.13.2 · Complete | Allow explicit [ChatGPT and API switches](design/ask-redstein.md#step-814--model-and-intelligence-dropdowns) in Ask Redstein text chats. | Switch in both directions, verify history and account ownership, then reopen with the last saved connection and model. |

### P3 · Codex chat

Build the [Codex engine](engineering/architecture.md#codex-engine) in `apps/desktop/electron/codex/` starting in P3.1. It will own CLI detection, App Server lifecycle and protocol messages. Reuse the P1 connection for the [Codex App Server integration](https://developers.openai.com/siwc/token-sharing-open-source/codex-app-server).

P3 delivered text-only Codex conversations in Ask Redstein. [P3.11](#p311--workspace-separation) separates the workspaces while keeping repository access, file edits and commands disabled.

| Step | Change | Review check |
|---|---|---|
| P3.1 · Complete | [Check the Codex CLI version](setup.md#verify-codex-cli-detection) through the provider bridge in **Settings → AI connections → OpenAI**. | Test bundled and development installations, a missing executable, a timeout and unreadable output. Start no server or task. |
| P3.1.1 · Complete | [Bundle a verified, pinned Codex CLI](setup.md#windows-codex-cli-bundle) with Redstein for Windows x64, including required files and notices. | Verify the packaged version without a separate CLI. Confirm a different CLI on `PATH` cannot override or replace the bundle. |
| P3.2 · Complete | [Test the local App Server](setup.md#test-the-local-codex-app-server) on request using the detected CLI. Initialize over standard input and output, then stop the server. | Verify a successful handshake, readable startup failure, timeout and shutdown. Keep prompts and credentials out of the test. |
| P3.3 · Complete | [Test the ChatGPT plan configuration](setup.md#test-codex-with-chatgpt) with the verified bundle and the current authorized session. | Check provider settings locally. Block a disconnected account even with a saved API key. Cancel on session loss and send no prompt. |
| P3.4 · Complete | [Load the Codex catalog](setup.md#load-the-codex-model-catalog) on request and show the visible model count in Settings. | Check empty and paginated results, errors, retry and disconnect. A listed model still needs a successful request to confirm access. |
| P3.5 · Complete | Introduce [Chat and Codex modes](design/ask-redstein.md#chatgpt-mode-picker). P3.11 moved new Codex chats into Coding. | Verify separate model preferences and reopen older Codex conversations in Ask Redstein. |
| P3.6 · Complete | [Complete a text-only Codex turn](setup.md#send-a-codex-message). | Receive a reply with the API key disconnected. Verify file and command requests are blocked. |
| P3.7 · Complete | Translate Codex response events into streaming text for the shared transcript. | Switch chats during a reply. Verify the reply stays with its original chat, text appears in order, the final text appears once and the other draft stays intact. |
| P3.8 · Complete | [Cancel an active turn](setup.md#stop-a-codex-reply). | Stop before and after text appears. Start another turn and check for stale output. |
| P3.9 · Complete | [Save Codex conversations](setup.md#resume-a-codex-conversation) and associate each completed turn with its isolated thread. | Reopen two conversations and verify each resumes its own context. |
| P3.10 · Complete | [Handle shutdown, disconnect and recovery](setup.md#recover-an-interrupted-codex-reply). | Exit Redstein and verify its child process stops. Disconnect during a turn and check that incomplete output disappears. Recover from an unexpected exit without automatically resending a prompt. |
| P3.10.1 · Complete | Retry stalled Codex shutdown and warn if the process stays open. | Verify one automatic retry, manual retry, delayed close and repeated quit requests. Check that a draft survives disconnect and sign-in with the same account. |

### P3.11 · Workspace separation

Give [Ask Redstein](design/ask-redstein.md) and [Coding](design/coding.md) separate places in the desktop app. Share the [conversation components and Codex engine](engineering/architecture.md#chat-and-coding-workspaces). Keep the existing ChatGPT sign-in and separate model preferences.

| Step | Deliverable | Review check |
|---|---|---|
| P3.11.1 · Complete | Document the workspace design, architecture and build order. | Check links and distinguish current features from planned behavior. |
| P3.11.2 · Complete | Persist workspace IDs for desktop conversations, projects and deletion markers in SQLite. Enforce [ownership in FastAPI](engineering/backend.md#desktop-workspace-ownership). | Run the [regression checks](setup.md#useful-checks). Upgrades keep desktop records in Ask Redstein and preserve browser data. Reject cross-workspace reads and writes, including history loads for exports and AI requests. |
| P3.11.3 · Complete | Switch between Ask Redstein and Coding using the navigation rail. | Return to the same chat with its draft and unsaved Canvas edits intact. Verify a background reply saves once. |
| P3.11.4.1 · Complete | Show the Coding sidebar and **What should we build?** | Toggle each workspace’s sidebar independently. Opening Coding starts no model request. |
| P3.11.4.2 · Complete | List and create Coding projects through Electron. | Use **+** beside **Projects**, then switch workspaces and return. Verify Coding keeps its project list and Ask Redstein opens chat history without loading projects. |
| P3.11.4.3 · Complete | Add the project picker and [New chat shortcut](design/coding.md#starting-a-coding-conversation). | Search and create projects in the sidebar and picker. Verify the checkmark follows the selection and the **New chat** icon on the project row preselects the project. |
| P3.11.4.4 · Complete | Reuse the composer and transcript for [Coding drafts](design/coding.md#starting-a-coding-conversation). Open [local project settings](design/coding.md#local-project-settings) from the **…** menu. | Selecting or renaming an existing project keeps the draft. Creating a project opens a blank chat and preserves the previous draft. [Check background replies and navigation](setup.md#desktop-workspace-checks). |
| P3.11.4.5 · Complete | Verify the Coding screen and project workflow. | Check both entry points, independent sidebars, draft retention and project isolation without inference. Rename a different project and verify the selection stays put. Check duplicate names, cancellation and persistence after reopening Coding. |
| P3.11.5 · Complete | Start new Codex conversations in Coding. Verify the selected Coding project before sending and enforce membership in FastAPI. Simplify the Ask Redstein picker. | With no project, preserve the draft and send nothing. Reject missing or foreign project assignments. Send a text-only message with a valid project. Never fall back to another provider. Reopen legacy Codex chats in Ask Redstein. |
| P3.11.6 · Complete | Group chats under Coding projects. Separate chat history, search, archives and drafts. Require a destination project for [explicit moves](design/coding.md#moving-an-existing-codex-chat). | Verify the moved chat retains history and thread IDs without inheriting source project context or permissions. Switching workspaces must prevent exporting the previous chat or reply. |
| P3.11.6.1 · Complete | Preload configured Codex and API catalogs once at startup. Restore the saved Codex model when available. Offer plan, API and local-only Uncensored choices in Coding. | [Check model selection](setup.md#choose-a-codex-connection) across drafts, restarts, refreshes and account changes. Verify both API lists use Codex order for shared models and keep each saved chat on its original connection. |
| [P3.11.7 · Complete](setup.md#p3117-workspace-verification) | Verify navigation, background replies, restart and [interruption recovery](setup.md#recover-an-interrupted-codex-reply). | Switch during streaming, stop one reply and check the other workspace stays intact. Reopen saved chats and verify no prompt is resent automatically. |

### Response speed and statistics

Use the two [live verification results](setup.md#p3118-speed-verification) as examples for reply statistics in both workspaces.

| Step | What to verify |
|---|---|
| P3.11.8 · Complete · [Fast and Ultrafast availability](setup.md#p3118-speed-verification) | Both plan catalogs offered Fast for nine models. Neither offered Ultrafast. Separately billed API coverage used simulated responses. |
| P3.11.9 · Complete · [Reply statistics](design/ask-redstein.md#reply-statistics) | [Live checks](setup.md#p3119-reply-statistics-verification) covered direct ChatGPT, plan Codex and local Ollama. Simulated tests covered API connections, simultaneous replies and missing metrics. Statistics stay in memory per chat and turn. |

### Standard Local in Coding

**P3.11.10 · Complete.** Coding offers [Standard Local](design/coding.md#standard-local-support) alongside Codex and Uncensored. Require a verified Coding project before sending and on every save. Allow local model changes under the [L3.2 rules](#l32-local-model-switching).

The [live Standard Local check](setup.md#p31110-standard-local-verification) verified the project, fixed model, local history and [Ollama statistics](design/ask-redstein.md#reply-statistics) across a restart. A simulated missing model preserved the draft without cloud fallback. Both local categories now use the same local-only lock.

[AI-generated documents](setup.md#ai-generated-documents-verification) and the [file viewer](setup.md#file-viewer-verification) are complete.

### P4 · Local repositories and coding agents

The [Redstein agent harness](engineering/architecture.md#redstein-agent-harness) is part of the desktop architecture. Build it first in Coding. Redstein hosts the Codex loop for both Codex connections and will run its own local loop for compatible llama.cpp models. Each turn has one loop owner. Electron enforces repository permissions across both paths.

| Milestones | Harness responsibility |
|---|---|
| [P4.4.2.3.1](#p44231--codex-capability-comparison) | Compare native and isolated capabilities before choosing which operations to expose. |
| [P4.4.2.3.2–P4.4.2.3.6](#p4423--ai-directed-tool-execution-loop) | Verify authorized, multi-step reads through Codex on the ChatGPT plan, including cancellation, revocation and limits. |
| [P4.4.2.3.6.1](#p442361--redstein-agent-harness-foundation) | Extract shared turn coordination and controls while preserving the verified Codex workflow. |
| [P4.4.2.3.6.2](setup.md#p442362-live-codex-exploration) | Enable and verify live Codex agent exploration through ChatGPT. |
| [P4.4.2.3.7–P4.4.2.3.9](#p4423--ai-directed-tool-execution-loop) | Extend the harness to the API proxy and local llama.cpp loop. Verify consistent permissions, cancellation and provider isolation. |
| P4.4.2.4–P4.4.2.5 | Show consistent activity across adapters and verify that stopped or revoked turns cannot share pending results. |
| P4.5–P4.10 | Add change previews, edit approvals, command approvals, tests and Git inspection in order. |
| P4.11–P4.12 | Delegate Coding tasks within the parent turn’s permissions and track each subagent independently. |

At Step 8.1.14, add development tools to the selected project in Coding. Use `apps/desktop/src/coding/` for the file tree, change previews, approval prompts and command output. Keep each permission separate so browsing a repository never grants permission to change it.

| Step | Change | Review check |
|---|---|---|
| [P4.1 · Complete](setup.md#p41-repository-selection-verification) | Manage [source folders](design/coding.md#repository-tools) per Coding project. | Add folders, change the primary folder and test Save and Cancel. Confirm no files are sent. |
| [P4.2 · Complete](setup.md#p42-local-file-tree-verification) | Browse the [local file tree](design/coding.md#local-file-tree) in the right panel. | Verify browsing stays inside the selected folder and makes no AI request. |
| [P4.3 · Complete](setup.md#p436-privacy-and-permission-verification) | Allow read-only exploration of selected context. | Review files before sending. Confirm unrelated files remain private and writes fail. |
| [P4.3.3.1 · Complete](design/coding.md#model-switching-in-coding) | Switch models within a saved Coding connection. | Verify draft preservation, the change notice and the latest model on reopen. |
| [P4.3.4 · Complete](setup.md#p434-attachment-review-verification) | [Review and remove individual attachments](design/coding.md#review-and-remove-attachments) in a Coding draft. | Verify only the requested file is read and removal preserves the draft and other files. |
| [P4.3.5 · Complete](setup.md#p435-sending-selected-files-verification) | [Send reviewed files](design/coding.md#send-files-with-a-coding-message) with the current message. | Verify the model receives only confirmed content, changed files block sending and follow-ups omit the attachments. |
| [P4.3.6 · Complete](setup.md#p436-privacy-and-permission-verification) | Verify file privacy and read-only permissions. | Check cancellation, retries, source removal, write denial and follow-ups. |
| [P4.4 · Complete](setup.md#p44-agent-activity-verification) | Show agent activity. | Identify the current action, completion and errors. |
| [P4.4.1 · Complete](setup.md#p441-repository-exploration-verification) | [Autonomous read-only repository exploration](#p441--autonomous-read-only-repository-exploration). | Ask “What can you say about this repo?” without attaching files. Verify the answer cites reviewed files and explains gaps. |
| [P4.4.2](#p442--agent-directed-repository-exploration) | Agent-directed repository exploration. | Ask “What can you say about this repo?” and verify the model chooses what to inspect next based on earlier results. |
| [P4.4.2.1 · Complete](setup.md#p4421-repository-access-verification) | [Repository access permissions](design/coding.md#repository-access-permissions). | Compare **Review files**, **Allow once** and **Trust this project**. Verify the approved folders, destination and duration. |
| [P4.4.2.2 · Complete](setup.md#p4422-repository-tool-verification) | Directory listing, file reading and code search tools. | List a folder, search for a symbol and read matching lines. Verify Electron blocks access outside approved folders. |
| [P4.4.2.3](#p4423--ai-directed-tool-execution-loop) | AI-directed tool execution loop. | Follow an import first seen in a tool result. Cite the relevant paths and explain gaps when limits apply. |
| P4.4.2.4 | Live exploration activity. | Show actions, relative paths, limits and errors. Choose **Stop** and verify late results are discarded. |
| P4.4.2.5 | Verification and privacy checks. | Test restart, revocation, scope changes, cancellation and isolation between projects and providers. Confirm no unapproved data is sent. |
| P4.5 | Preview proposed file changes. | Inspect the affected paths and proposed content while files remain unchanged. |
| P4.6 | Approve or reject edits. | Reject a change and verify the file is untouched. Approve another and check only that change applies. |
| P4.7 | Show file differences. | Compare additions and deletions with the approved preview. |
| P4.8 | Request approval for terminal commands. | Review the exact command and working directory. Verify rejection prevents execution. |
| P4.9 | Run approved tests and display results. | Check passing, failing and cancelled runs. |
| P4.10 | Display Git status and changes. | Compare with Git and verify existing edits remain intact. |
| P4.11 | Enable subagents where supported. | Delegate a small task and verify the same access limits apply. |
| P4.12 | Display progress per subagent. | Track two tasks independently through completion, failure or cancellation. |

#### P4.4.1 · Autonomous read-only repository exploration

1. Ask permission to explore specific source folders in the active Coding project for this turn. Saving a folder path grants no access. Keep manual attachments available.
2. Discover relevant files locally, starting with the folder structure, README, dependency manifests and source entry points. Show progress, skipped files and limits in the activity row. Allow cancellation.
3. Enforce folder boundaries in Electron. Skip links, sensitive files and unsupported formats. Apply the existing [file and size limits](design/coding.md#send-files-with-a-coding-message). Allow no writes or terminal commands.
4. Show the proposed paths, text and destination in **Review before sending**. Let the user remove files. Recheck permissions and file contents in Electron before sending only confirmed context. Discard exploration context after the turn.

The [isolated checks](setup.md#p441-repository-exploration-verification) use temporary repositories and simulated providers. They cover denied access, cancellation, paths outside approved folders, changed files and follow-ups without attachments. Citation quality depends on the selected model.

#### P4.4.2 · Agent-directed repository exploration

Let the model decide what to inspect as it learns about the repository. For example, it can list the root, read a manifest, open the entry point it identifies and search for an imported function before answering. Keep [P4.4.1](#p441--autonomous-read-only-repository-exploration) available for users who want to review files themselves.

**P4.4.2.1 · Repository access permissions · Complete**

These permissions apply to local file discovery and scope the tools available for a Coding turn. Choose **Use saved trust** to reuse a matching grant.

| Choice | Access |
|---|---|
| **Review files** (default) | Keep the existing per-turn folder permission and review the destination, paths and text before sending. |
| **Allow once** | Let the agent explore selected folders and receive results without individual file prompts for this turn only. |
| **Trust this project** | Save permission locally for the verified Coding project, selected folders and connection across chats and restarts. Show the active scope and **Revoke trust** in **Local project settings**. |

For either agent option, require separate, explicit consent before sharing discovered paths, search matches or file text with a named cloud connection and account. Match the consent duration to the chosen option. Local access never grants cloud access. Require new approval for new or changed folders, connections or accounts. Saving a path grants no permission. Trust never authorizes edits or terminal commands.

**P4.4.2.2 · Read-only tools · Complete**

Electron can list directories, search code for literal text and read line ranges within an approved turn. A [simulated provider](setup.md#p4422-repository-tool-verification) verified that a search can lead to a file outside the initial ten.

##### P4.4.2.3 · AI-directed tool execution loop

The [hybrid architecture](engineering/architecture.md#hybrid-repository-exploration) is approved. The pinned CLI advertised only the three authorized tools to a simulated provider. Authorized Coding turns can use these tools through Codex via ChatGPT. Keep [Review files](design/coding.md#agent-directed-exploration) available throughout. Verify and review each step before continuing.

| Step | Scope | Evidence required |
|---|---|---|
| P4.4.2.3.1 · Complete | [Compare native Codex tools, skills and MCP with isolated dynamic tools](#p44231--codex-capability-comparison). | The [comparison report](engineering/codex-capability-comparison.md) records the tool round trip and isolation checks. See the [skills and tools roadmap](#skills-and-tools-roadmap). |
| P4.4.2.3.2 · Complete | Separate permission from file selection. | An empty approved folder retained its original source number. The initial prompt contained no automatically selected file text. |
| P4.4.2.3.3 · Complete | Register tools for authorized Codex turns. | The [CLI comparison](../apps/desktop/scripts/compare-codex.mjs) verified list, read and search on authorized isolated turns and no tools on reviewed sends. |
| P4.4.2.3.4 · Complete | Handle a native request and response. | Electron read a temporary file once and answered the original RPC ID. Tests rejected stale and duplicate calls. |
| P4.4.2.3.5 · Complete | Follow multiple results. | Changing the import changed the second read and the simulated provider’s citation. Both targets were outside the initial ten-file sample. |
| P4.4.2.3.6 · Complete | Enforce cancellation and budgets. | Tests covered interrupted reads and the limits of 20 calls, 60 seconds and 48,000 serialized result characters per authorized turn. |
| [P4.4.2.3.6.1 · Complete](#p442361--redstein-agent-harness-foundation) | Redstein Agent Harness Foundation. | Run the same Codex scenarios before and after extraction. Verify identical permissions, activity, limits, cleanup and results. |
| [P4.4.2.3.6.2 · Paused](setup.md#p442362-live-codex-exploration) | Enable live Codex exploration through ChatGPT. | One live turn completed with two file previews. Confirm the import chain and exact answer in a separately approved check. |
| P4.4.2.3.7 | Extend the FastAPI proxy for Codex via OpenAI API. | Complete multiple simulated rounds under one bounded turn grant. Reject mismatched outputs, changed credentials, expired grants and reuse after completion. |
| P4.4.2.3.8 | Add the local llama.cpp loop. | Exercise tool-only replies and follow-ups in Local and Uncensored. Verify all processing stays local. |
| P4.4.2.3.9 | Verify compatibility across connections. | Offer review for unsupported models. Confirm no silent provider switch, tool access on reviewed sends or tool context in later turns. |

Expose only read-only tools to the selected model. Electron must verify the project, folder boundaries and destination before each operation and before returning results. Reject links, path escapes and sensitive files. Treat repository text as untrusted data. Bound tool calls, elapsed time and returned text per turn. Keep provider isolation and show when a connection lacks tool support. Offer reviewed files without silently switching providers.

###### P4.4.2.3.1 · Codex capability comparison

Use the pinned Windows CLI, synthetic credentials, a simulated provider and a fresh temporary home and repository for each case. Use harmless fixture files, a marker-only `SKILL.md` and a local mock MCP server. Keep personal profiles, real projects, downloaded scripts and live providers out of the investigation.

| Case | What to verify |
|---|---|
| Reviewed send | Confirm no tools, skill instructions or MCP results reach the model. |
| Isolated dynamic tools | Verify the isolation response before sending evidence. Trace one `item/tool/call` through Electron and match the reply to the RPC ID. Check that native tools, inherited skill instructions and MCP stay unavailable. |
| Ordinary Codex thread | Inventory native tools. Test project and user skill discovery separately, then check whether the model receives the selected marker. Verify a harmless mock MCP call and result. |
| Combined configuration | Try a Redstein function alongside native tools, a skill and mock MCP. Identify which operations pass through Electron and which can bypass its checks. |

For each case, record what Codex discovered, what the simulated provider saw and what actually ran or loaded. Check unapproved folders, synthetic sensitive files, cloud consent, write and command denial, cancellation, revocation and cleanup. Record unsupported or unverified behavior explicitly. Review the evidence before P4.4.2.3.2. Keep isolated execution if any required protection cannot be demonstrated.

###### P4.4.2.3.6.1 · Redstein Agent Harness Foundation

The [shared harness and Codex adapter](engineering/architecture.md#turn-lifecycle-and-ownership) preserve the read-only ChatGPT-plan workflow verified through P4.4.2.3.6. The App Server still owns the Codex loop. IPC still validates callers and manages persistence through FastAPI.

- The [CLI comparison](../apps/desktop/scripts/compare-codex.mjs) runs seven scenarios against a simulated provider. Before and after extraction, the two import variants followed different files and cited the correct lines. Reviewed sends advertised no tools.
- [Turn coordination tests](../apps/desktop/tests/turn-coordinator.test.js) cover concurrent chats, stale updates and Stop during cleanup. [Adapter tests](../apps/desktop/tests/codex-agent.test.js) check cancellation, progress events and which turns receive tools.
- [IPC tests](../apps/desktop/tests/ipc.test.js) verify that saving a completed turn a second time does not write it again. The follow-up receives the saved question and reply without the previous grant or tool results.
- Repeat the [desktop tests and build](setup.md#useful-checks) and the Coding UI checks for file review, activity, Stop and draft recovery when changing this boundary.

##### P4.4.2.4 · Live exploration activity

Translate each adapter’s events into the same activity row for the active request. Show progress as the model works. Stopping or revoking access must halt further reads and sharing, discard pending results and preserve the draft. Discard tool context after the turn. A saved answer may quote reviewed or authorized content.

##### P4.4.2.5 · Verification and privacy checks

Use a temporary repository and simulated providers. Change an import between runs and verify the agent follows the new path. Confirm that one-turn access expires, saved trust survives restart only within its approved scope and revocation during a read blocks pending results. Test denied access, unsupported providers, cross-project requests, writes and commands.

#### Skills and tools roadmap

Follow the [folder ownership and permission rules](engineering/architecture.md#skills-and-tools). Introduce folders as their features land. The comparison above does not enable extensions or change the order of the repository milestones.

1. Establish `shared/skills/` for bundled instructions and `apps/desktop/electron/tools/` for trusted operations. Verify the existing read-only tools before and after any later move.
2. After the repository loop, add skill discovery in `apps/desktop/electron/skills/`. Verify bundled skills in the Windows package, then test user and project skills with separate scopes.
3. Add reviewed, revision-pinned GitHub imports. Verify an imported skill stays disabled until approved and cannot run a script on discovery.
4. Evaluate explicit MCP server registration in `apps/desktop/electron/mcp/` and a Settings view for managing skills and tools. Verify disabling a source removes access.

## Ideas to revisit

These questions can wait. They do not change the [build order](#build-order).

- **Personal workflows beyond Coding.** Which tasks in Ask Redstein, My desk or Finance would benefit from the [agent harness](engineering/architecture.md#redstein-agent-harness)? Define workspace-specific permissions and data boundaries before extending it. P4.11–P4.12 cover Coding subagents only.
- **Provider-specific reply instructions.** The [local prompt experiment](engineering/ask-verbosity.md) shortened replies on both tested models. Check more topics, follow-ups, accuracy and explicit requests for detail before adopting it. Test cloud changes separately.

## Product phases

Steps 8 and 9 prepare the Phase 4 Finance assistant. Ask Redstein chats and Canvas documents grant no access to Finance records.

| Phase | Deliverable | Review check |
|---|---|---|
| 1. Local provider setup · Complete | FastAPI tests the OpenAI key and saves it encrypted in SQLite. | Reopen Settings and see the key suffix. A failed replacement preserves the working key. Disconnect removes it. |
| 2. Ask Redstein · Complete | The active chat supplies conversation context. [OpenAI API chats](engineering/backend.md#what-happens-when-you-send-a-desktop-message) summarize older messages as the conversation grows. | Reopen a chat and ask a follow-up about an early message. Start a new chat and verify it has its own context. |
| 3. Manual Finance workspace · Complete | [Finance workflows](guides/finance.md) use labeled sample data. | With AI off, select a month and multiple groups. Open a category, reconcile the expenses to its total, then return with the filters intact. |
| 4. Finance chat panel | Add the lower-right launcher and specialist panel with a temporary display name. | Type a draft, minimize, and reopen. The draft and selected Finance view survive. The main Redstein chat retains its own draft. |
| 5. Local Finance records | Store Finance records in Redstein’s SQLite database. Use Redstein’s FastAPI backend for Overview and expense details. | With RedTally unavailable, restart Redstein and verify that saved test expenses still add up to the Overview total for the selected group and month. Verify an inaccessible group returns no private records. |
| 6. Answers backed by records | Give the Finance assistant and Redstein access to that report. Scope conversation history and memory retrieval to the active context. | Ask both assistants for the total shown on screen and follow each answer to its records. Check an unavailable report separately from an empty period. |
| 7. Saved expense entry | Connect the Step 7.10 entry form to Redstein’s FastAPI validation and SQLite storage. | Reject invalid entries. Restart Redstein and verify a valid expense appears once in the list and updated total. |
| 8. Additional workspaces | Choose Health or Fitness. Define its first manual task, record types, and named assistant before adding the next workspace. | Complete the task by hand, then ask the specialist about the same saved record. |

## Storage decisions

Desktop conversations share one SQLite database. [FastAPI checks workspace ownership](engineering/backend.md#desktop-workspace-ownership) independently of the provider, mode or model. Ask Redstein uses the default `chat` workspace. Coding uses `coding` and requires a project. Earlier Codex chats stay in Ask Redstein until explicitly moved.

- **Canvas** · Saved documents share a local Ask Redstein library across chats. Deleting a chat keeps its saved documents. Older project documents remain separate. Save unsaved edits before restarting.
- **Today** · See [local data and backups](setup.md#local-data) for what survives a restart and [FastAPI storage](engineering/backend.md) for schema ownership. Preserve existing records during migrations.
- **Phase 5** · Store real Finance records separately from samples in Redstein’s SQLite database. Keep RedTally independent.
- **Phase 6** · Use the same authorized reporting query for both assistants and the Finance screen. Show the period, currency and source records. Distinguish a failed lookup from zero spending.
