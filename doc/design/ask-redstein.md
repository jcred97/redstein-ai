# Ask Redstein workspace

For cloud conversations, [sign in with ChatGPT](../setup.md#sign-in-with-chatgpt) and grant plan access or [connect an OpenAI API key](../setup.md#configure-openai). Sending through either connection shares the request with OpenAI. For local processing, choose a [loaded llama.cpp model](../setup.md#chat-with-llamacpp) under **Local** or **Uncensored**.

**Reply length.** Ask Redstein requests 2–4 sentences and at most one example for simple questions. Actual length varies by model. Ask for a step-by-step walkthrough or a specific format when you need more detail. You can keep your current intelligence level. [See the live comparisons](../engineering/ask-verbosity.md).

| I want to… | Go to |
|---|---|
| Start a conversation | [New chat](#step-812--new-chat-layout-and-branding) · [Choose a model](#step-814--model-and-intelligence-dropdowns) · [Attach files](#step-819--chat-attachments) |
| Review an answer | [Reply activity](#step-816--reply-activity) · [Edit, regenerate or retry](#step-817--message-actions) · [Animation settings](#step-8161--animation-preferences) |
| Find a chat | [Filter chats and search titles](#step-818--conversation-management) · [Resize the sidebar](#step-8110--sidebar-width-and-older-chats) |
| Work on a document | [Open Canvas](#step-8113--canvas) · [Generate a draft](#step-81133--ai-generated-documents) · [Export edits](#step-81132--canvas-export) |
| Keep a copy | [Save or export](#which-action-saves-my-work) · [Word, PDF and Markdown](#step-81131--chat-and-reply-export) |
| See what's proposed | [Ask Redstein roadmap](../plan.md#proposed-ask-redstein-tasks) · [Local profile](#local-profile-and-personalization) · [Memory and message search](../plan.md#l4-persistent-memory-and-chat-history-search) · [30-day trial](../plan.md#l6-30-day-trial) |

## ChatGPT sign-in and chat access

Open **Profile menu → Settings → AI connections → OpenAI**. The **API key** row controls access to OpenAI API models. Select **Sign in** in the **ChatGPT** row to open your browser.

With plan access, **Available models** shows the number of ChatGPT models the account can choose from. Discovery uses the ChatGPT sign-in and sends no chat message. Use [Manage usage](../setup.md#chatgpt-model-availability-and-usage) to review plan or app limits in your browser. Disconnecting removes the count. Signing in with another account loads its own catalog.

After verification, **Signed in** appears with your name and email when available. **ChatGPT plan access** shows **Granted** if you authorized plan use or **Not granted** if you signed in without that permission. Both states leave your API key unchanged.

Redstein restores your encrypted sign-in when you reopen the app. Redstein automatically tries to renew expired sessions. If you see a sign-in prompt, follow the [session recovery steps](../setup.md#sign-in-with-chatgpt).

To switch accounts or remove your sign-in from this PC, [disconnect ChatGPT](../setup.md#disconnect-chatgpt). Your saved chats remain available. Redstein never switches a ChatGPT request to your API key.

## Step 8.1.1 · Shell and sidebar

Use the navigation rail to open **Ask Redstein**. The sidebar highlights the selected chat in burgundy. You can collapse the sidebar and reopen it without losing your draft.

### Local profile and personalization

At the bottom of the navigation rail, select your initials or the person icon to open the profile menu. Choose **Settings → Profile**. Select **Save** to keep your changes on this PC. To remove a value, clear it and save again. If saving fails, your edits stay in the form so you can try again. Leaving Profile discards unsaved edits. Saving updates the profile menu immediately. Profile details are still excluded from AI requests.

| Step | What you'll see |
|---|---|
| L4.0.1 · Complete | An editable form with optional fields for **Full name**, **What should Redstein call you?**, **Birthday**, **Occupation**, **Country or region**, **Time zone** (automatic by default), **Preferred language** and **About you**. |
| L4.0.2 · Complete | **Save** keeps your details in SQLite on this PC under your desktop profile. They survive a restart and stay separate from your ChatGPT sign-in. |
| L4.0.3 · Complete | The menu shows your saved full name, falling back to your preferred name. The button shows the first and last initials, or one initial for a single name. Leave both fields blank for a person icon and **Local profile**. |
| L4.0.4 · Planned | **Settings → Profile** will explain that **Local** and **Uncensored** Ask Redstein chats automatically use relevant saved details. Clear a field and save to stop supplying it from your profile. |

**Planned personalization.** Your current request will take priority, followed by your profile, [saved memories and past chats](../plan.md#l4-persistent-memory-and-chat-history-search). All three sources will work automatically [across local models](../engineering/architecture.md#personalization-across-local-models) on this PC. Personalization will stay within your desktop profile and local Ask chats. Coding and cloud connections will neither contribute nor receive this context. Saving a detail won’t train the model.

- **Saved memories.** If you say “I prefer metric units,” Redstein will automatically save that preference after a completed exchange and use it in a later recipe. You won’t need to say “remember this” or approve each memory. Only changes you save in **Settings → Profile** will update your profile fields.
- **Past chats.** If you ask how you solved a problem last week, Redstein will automatically look for relevant earlier messages and link to the turns it used.
- **Manage saved memories.** In Settings, you’ll be able to review, edit, delete or clear memories. Your original conversation will stay intact. Redstein won’t use older turns to bring back a detail you corrected or deleted.
- **Conversation controls.** You’ll be able to exclude individual chats from future recall. Start a temporary chat to leave out your profile, memories and past chats. Temporary conversations won’t create memories or become a source for future replies.

**Custom instructions** remain a proposal for a later release.

## Step 8.1.2 · New chat layout and branding

Select the pencil icon (**New chat**) and type in the multiline message box, called the composer. The heading shows **Ask Redstein**. The prompt reads “What would you like to work on?”

Ask Redstein uses the same compact composer as [Coding](coding.md). In new and ongoing conversations, the box grows to 864 px wide. The message and model name use 14 px text, and the send and stop buttons are 34 px across. The input grows as you type and scrolls when it reaches the available height.

## Step 8.1.2.1 · Model intelligence levels

Available [intelligence levels](../setup.md#how-redstein-chooses-intelligence-levels) depend on the connection and model. For ChatGPT, choosing a level saves it immediately for that account and model. The control stays hidden when the catalog lists no recognized levels. For OpenAI API, Redstein remembers the level you last used to send a message with that model.

## Step 8.1.3 · Composer toolbar

Choose the model and, when available, the intelligence level at the lower left. The arrow on the right brightens when the message is ready to send. Select the square that replaces it to stop the reply.

## Step 8.1.3.1 · Reply formatting

Assistant replies display Markdown tables with a shaded header and bordered cells. Scroll a wide table sideways or focus it and use the arrow keys. Reopen a saved conversation to see the same formatting. Task lists show read-only checkboxes, and double tildes mark strikethrough text. Fenced code keeps its original punctuation.

## Step 8.1.4 · Model and intelligence dropdowns

With [ChatGPT plan access](../setup.md#default-chatgpt-selection), new chats start on **ChatGPT** unless you already chose a connection or have a saved API model. Redstein uses the model saved for your account. If you have no saved ChatGPT model, automatic selection uses the first model in the list. If a saved model becomes unavailable, refresh the list or choose another model.

New chats show the **Select model** heading and provider tabs. Saved cloud chats show only cloud connections. Under **ChatGPT** (OpenAI logo), choose **ChatGPT** for plan access or **API** for your OpenAI API key. The API list follows Codex order for shared models, then shows API-only models. If the Codex catalog is unavailable, the API list keeps its own order.

New chats list all available [library models](../setup.md#local-model-library) in their assigned categories, including unloaded models. [Redstein Standard and Redstein Uncensored](../setup.md#chat-with-llamacpp) appear first under **Local** and **Uncensored** respectively when available. Each row shows the model name and a checkmark for the current selection. Settings shows the model details. Browsing leaves your draft and selection intact. Redstein loads the selected model on **Send**.

A saved llama.cpp chat reopens with the model from its latest saved reply. [Legacy local chats](../setup.md#legacy-local-chats) are read-only. Choose a chat model in a new chat to remember that connection and model. To check the connection, reopen the model picker. Embedding models cannot answer chat messages.

Between replies, open **Select model** to switch within or between **Local** and **Uncensored**. The next message includes the completed exchanges. A notice above the message identifies the change. Switching in a saved chat leaves your new-chat preference alone. Start a new chat to change between cloud and local processing.

Selecting either local category in a new chat displays a warning. You can still change your selection. Sending permanently limits this conversation to local models, even if you stop the reply, inference fails or you reopen Redstein. Stopped partial replies stay in memory until exit. If a request fails, the draft remains available for you to retry.

To switch connections in a cloud text conversation, open the model picker, choose **ChatGPT** or **API**, then select a model. Browsing a tab leaves the current selection and draft intact. Both connections use completed exchanges for follow-ups. Unanswered API questions stay visible in the original chat. Chats with saved API attachments still require the API.

Selecting a ChatGPT model in an API chat leaves the chat unlinked until you save your first ChatGPT exchange. If you disconnect or change accounts before then, you can select an API model again and keep your draft.

In a linked ChatGPT chat, select the model name to check the connection or choose another model for this conversation. Your draft and new-chat default stay unchanged. When you send, the new model receives the completed exchanges from this chat. A notice above your message shows which model changed. The notice remains when you reopen the saved conversation.

Search by name or model ID. Search filters the loaded list locally. **Refresh** checks the selected connection. Refreshing **API** also updates the models and options available in Coding. Switching lists clears the search and keeps your draft.

In a new chat, choose a model under **ChatGPT** to remember it for your [signed-in account](../setup.md#sign-in-with-chatgpt). Switching tabs alone keeps your current choice. Reopening the menu starts on the selected connection. If you explicitly chose ChatGPT and then switch to an account without a saved model, select a model for that account before sending.

**ChatGPT** accepts questions with [images](#step-819--chat-attachments). Continue in the same chat or reopen it from **Active chats**. Follow-ups include saved questions and completed replies. Attach the image again to ask the model to inspect it again. Branching and regeneration are unavailable for ChatGPT.

You can switch chats while a reply streams. If the stream fails, Redstein restores your draft and keeps earlier messages. Redstein saves the question and completed reply together. If saving fails, choose **Retry saving reply** before continuing. This retries the local save without sending another prompt.

You can read saved chats offline. To continue, sign in with the linked ChatGPT account and plan access. For older chats that have no account link, check the account shown before choosing **Continue with this account**. Linking saves the association locally. Your next message shares the saved history with that account.

**API** uses your API key and may incur charges. In a chat linked to ChatGPT, the composer shows **API** beside the model when you choose API billing. The chat stays linked to the same account. Reopening restores the last saved connection and model. Redstein saves an API question before requesting the reply and saves a ChatGPT exchange when the reply completes.

Press **Enter** to choose a single available match, or use the up and down arrows to focus an option and **Enter** to select it.

Both menus mark the current selection with a checkmark. The intelligence menu shows the levels available for the selected model with a short description of each.

### ChatGPT mode picker

In a new Ask Redstein chat, choose **ChatGPT → ChatGPT** for direct plan replies. Start new text-only Codex conversations in [Coding](coding.md#sending-a-message). Both workspaces share your ChatGPT sign-in and remember separate model choices.

Older Codex chats remain in Ask Redstein. Reopen one from **Active chats** to continue with its original model and saved exchanges. The composer omits the **ChatGPT · Codex** label in both workspaces. Use **… → Move to Coding** to [move a chat to a Coding project](coding.md#moving-an-existing-codex-chat).

## Step 8.1.5 · Active conversations

Press **Enter** to send. The conversation title replaces the heading and the composer moves below the conversation, keeping keyboard focus. The brief transition plays only on the first send when motion is enabled.

Your messages appear on the right and replies stream on the left. You can [switch to Finance](#step-8112--switching-workspaces) while Redstein replies and return to the same chat.

### Warnings and recovery

Warnings appear directly below the message box. On narrow screens the action can wrap onto the next line. Redstein saves completed replies locally without showing a success message.

- If a [local chat reaches its context limit](../setup.md#recover-from-a-local-context-limit), the warning explains whether to shorten the message, start a new local chat or ask for a shorter reply. Redstein restores the original message above any text typed during the reply.
- If a reply is visible but failed to save, choose **Retry saving reply**. This retries the local write without sending the question again.
- If a ChatGPT model is unavailable, choose **Refresh models**. If the list failed to load, choose **Retry**. Neither action sends your draft.
- If ChatGPT reports a usage limit, choose **Manage usage** to open [ChatGPT usage settings](https://chatgpt.com/settings/usage) in your browser.

## Step 8.1.6 · Reply activity

Send a message and expand **Working…** to see elapsed time and the steps reported for this request. The dots stay still when reduced motion is enabled. Web search and conversation compaction appear only when reported. **Writing reply…** appears when text starts streaming.

**Worked for** measures the time from sending the message until the full response arrives. Redstein displays any remaining text immediately when the response completes. Expand the row to see when each step started.

On every connection, **Stop response** restores the draft if no text has appeared. Once text appears, stopping keeps the visible portion marked **Stopped** in memory until exit. Later messages skip that exchange. Other chats continue streaming.

If the request fails, Redstein discards any unfinished answer and restores your draft. If the answer finishes but saving fails, choose **Retry saving reply**. This saves the same answer without another model request. [Check the save behavior](../setup.md#m3-reply-saving-checks).

### Reply statistics

**[P3.11.9 · Complete](../setup.md#p3119-reply-statistics-verification).** Ask Redstein and [Coding](coding.md) show a compact summary beneath each completed reply. Statistics stay in memory for the current session. They follow each reply when you switch chats and disappear after a restart. Stopped or failed replies have no summary.

Hover over a reply or focus one of its actions to see **≈24 tok/s · 120 tokens** beside the timestamp. On touch devices the actions and figures stay visible. The count covers output tokens. If the provider omits the count, the row shows no statistics.

Redstein keeps first-token timing, total duration and available speed tiers in memory. Display animation adds no time to the measurements. Redstein skips the rate when its duration is zero or unreliable.

- **llama.cpp** · Redstein uses the server’s generation time and output token count when both measurements cover the same tokens.
- **Direct ChatGPT, OpenAI API and Codex** · Redstein estimates average tokens per second using the turn’s reported output tokens divided by total elapsed seconds. It uses [Codex turn usage](https://github.com/openai/symphony/blob/main/elixir/docs/token_accounting.md) without double-counting cumulative updates. [Reported output](https://developers.openai.com/api/docs/guides/token-counting) can include hidden reasoning, and elapsed time includes network delays. This average cannot be compared directly with llama.cpp’s generation rate.

## Step 8.1.6.1 · Animation preferences

Open **Profile menu → Settings → Appearance → Animations**. **System default** follows Windows, including changes while Redstein is open. Choose **Enabled** to see the diagonal wave across the nine dots even when Windows animation effects are off. The preview updates immediately. Redstein remembers the choice locally without changing Windows settings.

The setting applies throughout the desktop app. **Disabled** keeps the dots and Recents spinner still, skips the first-send transition and transcript fade, and shows model loading status immediately. Replies still stream. Each chunk appears as it arrives without the letter-by-letter effect. Elapsed time and progress updates continue in every mode.

**Live previews** shows all six effects using local examples. Choose **Replay all** to restart the short animations. With motion off, the examples stay still and replay is disabled. Previewing does not send a message, load models or save a conversation.

## Step 8.1.7 · Message actions

Hover over a message or use **Tab** to see its saved date and time alongside the actions. Touchscreens show both directly. Times use your device’s local time zone. In **Active chats**, hover over a chat title to see when it was last updated. **Copy message** copies your question. **Copy reply** preserves Markdown, including tables and code. Neither includes the timestamp.

In API chats without a linked ChatGPT account, **Edit message** opens the question in the composer. While editing, you can select another API model. Select **Cancel edit** below the message box or press **Escape** to restore your draft. **Send in new chat** submits the edited question. **Regenerate reply** immediately asks the same question again in a new chat using the selected model and intelligence level.

Both actions create a separate local conversation labeled **Branch ·** in **Active chats**. It contains only the completed exchanges before the selected question and the new exchange. The original conversation remains available. Each chat can be deleted independently.

If you switch chats or workspaces while Redstein creates a branch, the reply starts in the background. Open the branch in **Active chats** to follow the reply or retry a failed request.

Direct OpenAI API chat saves the question, model and attached files locally before requesting the answer. **Retry** appears on the latest unanswered question after a failure or stop, even after reopening. It reuses that turn with the original model. If the chat is linked to ChatGPT, select the original API model to retry. Linked chats do not support branching. In unlinked chats, retrying with a different model starts a separate chat.

For a restored text-only question, **Enter** or **Send message** with the text unchanged works like **Retry**. Editing the question or attaching a file starts a new turn. If the original question had files, use **Retry** to share those saved files with OpenAI again. A new message sends only the files you attach to it.

## Step 8.1.8 · Conversation management

For ChatGPT, the heading and **Active chats** preview the first question on one line. Redstein shortens long titles to 60 characters or fewer, keeping whole words where possible and ending with an ellipsis. It saves the title locally with the first completed reply. A stopped first attempt stays temporary. Follow-ups keep the saved title.

Once the reply finishes saving, open **More** (…) beside the chat heading or in **Active chats** to rename, pin, archive or delete the conversation. A name you choose takes priority over an automatic title. Deletion requires confirmation.

The sidebar starts on **Active chats**. Open the dropdown at the top left to change the filter. A checkmark and a burgundy highlight show the selection. With the dropdown focused, press **Space** to open it, use the arrow keys to move, then press **Enter** to select or **Escape** to cancel.

| Filter | Chats shown |
|---|---|
| All chats | Every chat, including archived conversations |
| Active chats | All unarchived chats, including pinned ones |
| Archived chats | Only archived conversations |
| Pinned chats | Only unarchived chats you pinned |

Each view shows one list ordered by last update, newest first, without date headings. Pinning gives you a filter while preserving date order. Chats without an update time appear last.

Choose the pencil icon for **New chat**. This clears the search and restores **Active chats**. The magnifying glass opens **Search chats**. Each word you enter must appear in the title, in any order and regardless of case. Search runs locally within the current filter. Press **Escape** to close it and return focus to the search icon.

Archiving keeps the conversation available in **Archived chats**. The open chat and draft stay in place. Choose **Restore chat** to return it to **Active chats** with its pin preserved. In narrow windows, the conversation picker follows the same filter and search.

## Step 8.1.9 · Chat attachments

Choose **+** beside the model picker, drop files into the composer or paste files. Select a file to preview it and use **×** to remove it. Press **Enter** or choose **Send** with or without a question. If you leave the message blank, Redstein uses “Attached files” as the prompt and saves that label in chat history. A message can include up to four files totaling 10 MiB. Text files share a limit of 100,000 characters.

**Local and Uncensored** accept UTF-8 TXT, Markdown (.md) and JSON, [PDF and DOCX](../setup.md#compare-local-documents) and [CSV and XLSX ranges](../setup.md#total-a-local-spreadsheet-range) in Ask Redstein. Preview a document to see exactly which text will go to the model. PDFs show selectable text by page. Word files show body text with tabs between table cells. Extraction can change the reading order. Check important details against the original.

Choose one visible range per spreadsheet attachment. When every cell contains a plain number, Redstein shows the **Local total** with the sheet and range before sending and above the question. Text and blanks allow a values-only preview. A hidden cell or formula blocks the range. The 100,000-character limit includes document labels, extracted text, formatted rows and totals.

Local drafts also support [still image previews](../setup.md#preview-local-images). PNG, JPEG and WebP share the four-file limit with other attachments. The 10 MiB limit applies to the original files and again after image preparation. The thumbnail shows the whole image. Open it and choose **Enlarge image** to inspect details or **Fit image** to return.

With a verified default model, the composer shows [Understand image](../setup.md#understand-image) when you attach an image. If the current model needs to reload with vision, confirm the reload to continue. Declining keeps the draft. Image generation and Canvas commands remain separate.

Sent local images appear as clickable thumbnails alongside any file cards or spreadsheet summaries. When switching chats, Redstein keeps previews for the eight most recent local messages with attachments in memory. Closing Redstein clears these previews. After that, a message sent without text appears as “Attached files”.

The preview offers [Read printed text](../setup.md#read-printed-text) for each local image, including with text-only models. Review or correct the English text beside the source, then choose **Use text**. This marks the image **Text only** for the current message. **Review needed** blocks sending until you approve the text, choose **Understand image** or remove that attachment. A mixed draft can include reviewed text and images for vision.

For a [mixed selection](../engineering/local-chat-rollout.md#l365-local-attachment-verification), the notice below the message box names each kind of content the local model will receive. It updates when you remove a file or change how an image is read.

Local files stay on this PC for one message. Redstein saves the question and completed reply. A reply may quote the file, and those quotes remain in the chat. Reattach the file to read it again. If you switch a draft between a local model and the API, switch back or remove the files and choose them again. A [context warning](../setup.md#recover-from-a-local-context-limit) restores the files with the draft.

**ChatGPT** accepts still PNG, JPEG and WebP images in Ask Redstein. Paste a screenshot with **Ctrl+V**, drop an image or choose **+**. Open the thumbnail to review the prepared copy. Redstein converts WebP to PNG on this PC. Sending shares the images with the selected ChatGPT model for this question and saves them locally with the completed reply. Select a saved image above the question to reopen it. If the model declines the image, the draft stays available for another attempt.

Images in a ChatGPT draft stay with the account that selected them. To send through another account or connection, remove the images and attach them again after switching.

**OpenAI API** accepts PNG, JPEG, WebP, PDF, DOCX, TXT, Markdown (.md), JSON and whole CSV files. XLSX and the range picker are available only for local models. You can paste screenshots and preview images or UTF-8 text. In API chats, PDF and DOCX cards show the name and size only.

API drafts stay in memory while you switch chats. Sending saves a copy of each file with the question in local SQLite and shares those files with the selected OpenAI model. Images appear above the message, including when you reopen the chat. Select an image for a larger local preview. Documents and unavailable images show their file names and sizes.

The OpenAI API model can automatically search the web when answering a question with attachments. Search providers may receive terms drawn from file contents. Remove sensitive details before sending.

Retrying, regenerating or editing an API message shares its original files again when you send it. Follow-up questions include conversation text, which may quote earlier files, without automatically sending the earlier files themselves. Editing or regenerating copies files into the new chat. Deleting one chat leaves copies in other chats intact.

<a id="step-8110--projects-and-sidebar"></a>

## Step 8.1.10 · Sidebar width and older chats

Drag the right edge of chat history to resize it. Double-click to reset its width. With the divider focused, use **Left** or **Right** to adjust it and **Home** or **End** for the narrowest or widest setting.

Ask Redstein no longer uses projects. Find older project conversations in chat history. Saved project data stays in local storage. [Coding](coding.md) still requires a project.

<a id="step-8112--workspace-and-project-selectors"></a>

## Step 8.1.12 · Switching workspaces

Use the navigation rail to switch workspaces. The composer has no workspace or project dropdown. The **+** button opens the file picker directly when attachments are available. Ask Redstein and Coding remember their sidebar visibility independently. Drafts, attachments and background replies stay in place during the session.

<a id="step-8113--project-canvas"></a>

## Step 8.1.13 · Canvas

Open Canvas in any writable Ask Redstein chat, including a blank one.

- **Type a command.** Send “Open a canvas” or “Use Canvas” to open the editor locally. The command leaves any attachments in the composer. Include a task, such as “Use Canvas to write a proposal”, to request a draft from your chosen model.
- **Edit a reply.** Choose **Open reply in canvas** on an answer to edit a copy. The original answer stays in chat.
- **Ask for a document or code.** After a creation request, Redstein checks the saved reply locally. It opens structured Markdown with a title, another section and at least 600 characters, or a fenced code block with at least 12 nonblank lines. Add “without Canvas” to keep the result in chat. Automatic opening makes no extra model request and preserves unsaved edits.

A fresh Canvas opens blank. Use **Documents** to choose an existing file from the local library. Select **New document** to start another draft.

Use **Preview** to check Markdown formatting. Give the document a title and choose **Save document** or press **Ctrl+S** inside Canvas. Saved documents are available across Ask Redstein chats on this device. Deleting a chat leaves saved documents intact. Older project documents remain separate.

Each chat keeps its own open document and unsaved changes while the app is running. Choose **Hide canvas** in the editor header to keep editing later. Type “Open a canvas” to return to those edits. If the chat has no messages, find the unsaved document under **Draft · Canvas** in history. Save before restarting. Save or discard edits before replacing a draft, deleting its chat or moving a Codex chat to Coding. If another editor saves a newer version, Canvas keeps your edits and blocks a stale save or deletion. Export a copy before reopening the latest version.

**Insert into message** copies the document body into your message for review. Only sending the message shares that text with the selected model. Drag the divider to resize Canvas. In narrow windows, choose **Back to chat** to return to the conversation.

## Step 8.1.13.1 · Chat and reply export

Open **… → Export chat** beside a saved chat title or in **Active chats**. Choose **Word (.docx)** for an editable transcript, **PDF (.pdf)** for printing or **Markdown (.md)** for the original reply formatting. To save just one answer, hover over it or use Tab and choose **Export reply**.

Redstein generates the file locally. A chat export reads the saved messages in order, including available local timestamps and attachment names. It excludes attachment contents, unsent drafts, Canvas documents and temporary activity. Reply exports omit the chat title, questions and other turns. Neither action calls OpenAI.

If two replies use the same Markdown label for different links or footnotes, **Export chat** gives them separate labels in the downloaded file. Each reference still points to its own source. **Export reply** keeps the original Markdown labels.

Word and PDF preserve strikethrough in replies, including table cells. Numbered references such as `[1]` point to a **Notes** section at the end of each reply. Repeated references share a number, and numbering restarts with the next reply.

Both formats style headings, tables and code for reading. Tables in block quotes keep their rows and columns and follow the quote’s indentation. PDF tables wider than six columns use text rows.

## Step 8.1.13.2 · Canvas export

Choose **Export document** for Word, PDF or Markdown. The download includes your current title and edits, even if you have not saved them. Export runs locally and leaves the saved version and source chat unchanged.

## Step 8.1.13.3 · AI-generated documents

Include “in Canvas” in your request, for example “Write a project brief in Canvas.” This sends the request with Markdown formatting instructions through your selected model. After the reply is saved, Canvas opens an editable copy. If you start editing another draft while waiting, your edits take priority. The generated answer stays in the chat.

## Image Canvas

[OpenAI API image requests](../setup.md#openai-image-generation) use GPT Image and show a separate billing notice. The ChatGPT plan connection cannot generate images. A prompt stays in the composer when that connection is selected.

After [connecting ComfyUI](../setup.md#local-image-generation), select **Local** or **Uncensored** in Ask Redstein and send `/image a lighthouse at dusk`. The image request uses the selected checkpoint and skips loading the text model. A saved image opens beside its chat when there are no unsaved Canvas edits. Select its thumbnail or **Open image in Canvas** to return later without generating it again.

You can also edit pixel art from a text reply without setting up ComfyUI. Redstein recognizes one continuous rectangle of colored square emoji, from 3 to 128 rows and 3 to 128 columns. Each row must have the same number of squares. **Copy reply** keeps the emoji text.

- Choose **Fit** or zoom from 50% to 200% to change the view. **Resize** changes the exported dimensions by 1×, 2× or 3×.
- Pick a color and click a cell to draw. **Erase** clears a cell to transparency. Generated photos use a 64 × 64 editing grid. **Undo** removes the last change to a cell. **Reset** restores the original image and size.
- **Copy original image** in the transcript copies the saved PNG. **Copy image** and **Download PNG** in Canvas include your current edits. Closing an edited image prompts you to keep editing or discard the changes.

Local images default to **Database only**. [Image storage](../setup.md#local-image-generation) also offers **Database and folder** and **Folder only**. In **Folder only**, chat and Canvas reopen the original file. Moving, replacing or deleting it breaks the link. Deleting a chat removes its database copy or file reference and leaves separate PNGs intact. Image edits stay in memory and do not create entries in the Documents library.

## Which action saves my work?

| Goal | Action | Result |
|---|---|---|
| Edit a document later | Choose **Save document** in Canvas. | A local document accessible from any Ask Redstein chat. |
| Keep an edited image | Choose **Download PNG** in Image Canvas. | A local PNG with the current edits and dimensions. |
| Download current edits | Choose **Export document**. | A Word, PDF or Markdown file. |
| Keep the full discussion as a file | Choose **Export chat**. | A transcript of saved messages in order. |
| Keep just the answer | Choose **Export reply**. | One reply without the question or chat title. |

Unsent messages and unsaved Canvas edits stay in memory until you close Redstein. Save documents before exiting. See [local data](../setup.md#local-data) for what to back up manually. [Crash recovery and automatic local backups](../plan.md#l5-draft-recovery-and-local-backups) are proposed features.

## Recent desktop changes

| Commit | What changed |
|---|---|
| [f5d99fc](https://github.com/jcred97/redstein-ai/commit/f5d99fc9f5579a921e12c0265b5c905efe1c3ca0) | Chat history switched to one newest-first list in both layouts. |
| [5d77931](https://github.com/jcred97/redstein-ai/commit/5d77931e5996344d3246f0b47fa4cb6114a2570b) | Ask Redstein retired its project controls, composer selectors and project-bound editor. Existing conversations remained accessible. |
| [2d88cbc](https://github.com/jcred97/redstein-ai/commit/2d88cbcb4ebb802e81c0928abc3a70a5321e456b) | Standalone Canvas added a local library, per-chat drafts, typed commands, automatic opening and editable reply copies. |
| [444d763](https://github.com/jcred97/redstein-ai/commit/444d7635b99a8d8c27a6f989d68118d91513f1d9) | The sidebar gained a dark filter dropdown, icon controls and a corrected [three-dot actions button](../bugs/README.md#bug-028). |

## Proposed specialist delegation

Specialist delegation is a design proposal. See the [build order](../plan.md#build-order) and [desktop architecture](../engineering/architecture.md) for current priorities.

Under this proposal, a removable `@Finance` mention would select a specialist for one request. FastAPI would enforce workspace permissions and separate histories. You could preview what each specialist would receive, see what would leave the device and approve proposed file or record changes.

The main thread would show each assignment, its progress, a stop action and its result. If one task failed, the other results would stay visible.
