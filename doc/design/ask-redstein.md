# Ask Redstein workspace proposal

**Step 8.1.1 · Shell and sidebar.** The desktop preview keeps the Redstein title bar and navigation rail. [Search chats](../setup.md#ask-redstein) filters recent titles locally. The selected chat has a burgundy highlight. Collapse and reopen the sidebar with a draft in progress to check that the text stays in place.

## Step 8.1.2 · New chat layout and branding

Choose **New chat** to see the **Ask Redstein** heading above a wide multiline input near the top of the chat area. The prompt reads “What would you like to work on?” The model and intelligence controls sit at the lower left when available. Sending the first message replaces the heading with the conversation title and moves the composer below the conversation.

Review at both narrow and wide window sizes. Send a multiline message, switch to Finance while the reply streams, then return. Check that the response, draft, keyboard focus and saved conversation still work. Keep the [current chat controls](../setup.md#ask-redstein) available throughout.

## Step 8.1.3 · Composer toolbar

New and active chats share the same toolbar. Use the dropdowns on the left to choose a model and, when available, an [intelligence level](../setup.md#how-redstein-chooses-intelligence-levels). The arrow on the right brightens when the message is ready to send. It changes to a stop square while Redstein replies.

## Step 8.1.3.1 · Reply formatting

Assistant replies display Markdown tables with a shaded header and bordered cells. Scroll a wide table sideways or focus it and use the arrow keys. Reopen a saved conversation to see the same formatting. Task lists show read-only checkboxes, and double tildes mark strikethrough text. Fenced code keeps its original punctuation.

## Step 8.1.4 · Model and intelligence dropdowns

Open the model menu and search by name or model ID. Search filters the loaded list locally. **Refresh** requests an updated list. Press **Enter** to choose a single match, or use the up and down arrows to focus an option and **Enter** to select it. The chat draft stays in place.

Both menus mark the current selection with a checkmark. The intelligence menu shows the levels available for the selected model with a short description of each.

## Step 8.1.5 · Active conversations

Send a first message with **Enter**. The composer keeps keyboard focus as it moves below the conversation. A brief animation plays on the first send. Reopening a saved chat or enabling reduced motion skips the animation.

Your messages appear on the right. Assistant replies stream on the left without a badge or name above them. The Redstein logo and name stay in the title bar.

For a saved chat, use the menu beside the title to open the delete confirmation. In narrow windows, use the same menu in **Recents**.

## Step 8.1.6 · Reply activity

Send a message and expand **Working…** to see elapsed time and the steps reported for this request. The dots stay still when reduced motion is enabled. Web search and conversation compaction appear only when reported. **Writing reply…** appears when text starts streaming.

**Worked for** measures the time from sending the message until the full response arrives. The text can finish appearing afterward. Expand the row to see when each step started. Stopping a reply or encountering a request error clears its activity. The timeline is temporary and stays out of saved messages. Reopening a chat from disk shows the replies without activity rows.

## Step 8.1.6.1 · Animation preferences

Open **JR → Settings → Appearance → Animations**. **System default** follows Windows, including changes while Redstein is open. Choose **Enabled** to see the diagonal wave across the nine dots even when Windows animation effects are off. The preview updates immediately. Redstein remembers the choice locally without changing Windows settings.

The setting applies throughout the desktop app. **Disabled** keeps the dots and Recents spinner still, skips the first-send transition and transcript fade, and shows model loading status immediately. Replies still stream. Each chunk appears as it arrives without the letter-by-letter effect. Elapsed time and progress updates continue in every mode.

**Live previews** shows all six effects using local examples. Choose **Replay all** to restart the short animations. With motion off, the examples stay still and replay is disabled. Previewing does not send a message, load models or save a conversation.

## Step 8.1.7 · Message actions

Hover over a message or use **Tab** to see its saved date and time alongside the actions. Touchscreens show both directly. Times use your device’s local time zone. In **Recents**, hover over a chat title to see when it was last updated. **Copy message** copies your question. **Copy reply** preserves Markdown, including tables and code. Neither includes the timestamp.

**Edit message** opens the question in the composer. **Cancel edit** or **Escape** restores your draft. **Send in new chat** submits the edited question. **Regenerate reply** immediately asks the same question again in a new chat using the selected model and intelligence level.

Both actions create a separate local conversation labeled **Branch ·** in Recents. It contains only the history before the selected question and the new exchange. The original conversation remains available. Each chat can be deleted independently.

**Retry** appears on the latest unanswered question after a failure or stop. It reuses that turn with the same model. Choosing a different model starts a separate chat. For a partial reply, use **Regenerate reply** to keep the partial answer in the original chat.

## Step 8.1.8 · Conversation management

Open **More** (…) next to a saved chat or its heading to rename, pin, archive or delete it. A name you choose takes priority over an automatic title. The menu becomes available when the reply finishes saving.

**Recents** lists pinned chats first and groups the remaining chats by the local date of the last message. Renaming, pinning and archiving leave that date unchanged. Use the dropdown to switch to **Pinned**, **Archived** or **All chats**. **Search chats** matches every word entered against the title in any order, ignoring case.

Archiving keeps the conversation available in **Archived**. The open chat and draft stay in place. Choose **Restore chat** to return it to Recents with its pin preserved. In narrow windows, the conversation dropdown includes an Archived group and the menu acts on the selected chat.

## Step 8.1.9 · Chat attachments

Choose **+** beside the model picker, drop files into the composer or paste a screenshot. Select a file to preview images or UTF-8 text. PDF and DOCX cards show the name and size only. Use **×** to remove a file before sending.

A message can include up to four files totaling 10 MiB. Supported formats are PNG, JPEG, WebP, PDF, DOCX, TXT, Markdown (.md), CSV and JSON. Text attachments share a limit of 100,000 characters.

Drafts stay in memory while you switch chats. Sending saves a copy of each file with the question in local SQLite and shares those files with the selected OpenAI model. Images appear above the message, including when you reopen the chat. Select an image for a larger local preview. Documents and unavailable images show their file names and sizes.

The model can automatically search the web when answering a question with attachments. Search providers may receive terms drawn from file contents. Remove sensitive details before sending.

Retrying, regenerating or sending an edit of that question shares the original files again. Follow-up questions include conversation text, which may quote earlier files, without automatically sending the earlier files themselves. Editing or regenerating copies files into the new chat. Deleting one chat leaves copies in other chats intact.

## Step 8.1.10 · Projects and sidebar

Choose **+** beside **Projects** to create a project. Give it a unique name of up to 80 characters. Select a folder to see its conversations and start a chat there. **New chat** uses the selected project. When you switch projects, Redstein keeps unsent drafts in memory for the current session. **All projects** clears the filter. Narrow windows use a dropdown.

Open **More** beside a saved chat and use **Move to project** to change its folder. Choose **No project** to remove the assignment. Edits and regenerated replies inherit the original chat’s project. Use the project’s **…** menu to rename or delete it. Deleting a project preserves its conversations and attachments.

Project names and chat assignments are stored in local SQLite. Grouping chats does not give the model access to other threads. The [desktop plan](../plan.md#build-order) tracks conversation isolation and the Finance panel separately.

## Step 8.1.11 · Project context

Select **Project context** below the composer in a project chat. Write up to 4,000 characters of instructions and choose **Save instructions**. Use **Add files** to store up to four files locally. The same formats, size and text limits as [chat attachments](#step-819--chat-attachments) apply to the whole project library. Select a file for a local preview. The library is available in every conversation assigned to that project.

Select the **+** beside the instructions or file count to choose items for one draft. **Add to message** appends instructions as editable text and copies selected files into the attachment strip. Project files and regular attachments share the message limits. Review, edit or remove these copies before sending. Nothing from the library is added automatically.

Sending uses the usual OpenAI chat and web search settings. Instructions become part of the conversation history. Editing the library, moving a chat or deleting a project leaves copies already in drafts and messages intact. Deleting a project removes its local instructions and project files.

## Step 8.1.12 · Workspace and project selectors

Below the composer, open **Ask Redstein** to switch to **Finance**. Return through the **Ask Redstein** icon on the navigation rail. Your chat, draft text and attachments stay in place during the session. Switching screens does not send a message or give the assistant access to Finance records.

The folder selector shows **No project** or the current project name. Select an existing project or **+ New project…** to keep the current draft and choose where the first message will be saved. The sidebar still lets you browse projects and resume other drafts.

In a saved conversation, the folder selector moves the entire chat immediately. Choose **No project** to remove its assignment. The available project context changes with the folder. Review any text and attachments already copied into the draft before sending. These selectors also work with the sidebar collapsed.

## Step 8.1.13 · Project Canvas

Select a project and open **Canvas** below the composer. The panel opens beside chat or fills the chat area in narrow windows. Choose **New document** or use **Open reply in canvas** on an assistant reply to edit a copy. The original conversation stays intact.

Edit the title and Markdown, then use **Preview** to check formatting. Choose **Save document** or press **Ctrl+S** to save locally. Hiding Canvas or switching projects keeps edits in memory during the session. Save before restarting. If another editor saved a newer version, Redstein blocks the stale save or deletion.

All chats in a project share its documents. **Insert into message** appends the current Markdown to your draft for review. Sending the message shares that copy with OpenAI. Deleting a project removes its documents but keeps its chats, including text already sent.

## Step 8.1.13.1 · Chat and reply export

Open **… → Export chat** beside a saved chat title or in Recents. Choose **Word (.docx)** for an editable transcript, **PDF (.pdf)** for printing or **Markdown (.md)** for the original reply formatting. To save just one answer, hover over it or use Tab and choose **Export reply**.

Redstein generates the file locally. A chat export reads the saved messages in order, including available local timestamps and attachment names. It excludes attachment contents, unsent drafts, Canvas documents and temporary activity. Reply exports omit the chat title, questions and other turns. Neither action calls OpenAI.

Word and PDF preserve strikethrough in replies, including table cells. Numbered references such as `[1]` point to a **Notes** section at the end of each reply. Repeated references share a number, and numbering restarts with the next reply.

Both formats style headings, tables and code for reading. PDF tables wider than six columns use text rows. Use Markdown to retain the exact reply markup.

## Working on a project

A workspace groups related records and permissions, such as Finance. A project groups conversations, files, instructions and documents around a goal, such as planning a trip.

For example, attach a trip itinerary, ask Redstein for a budget and open the reply in Canvas. Edit the estimates, preview the table and save the budget. Reopen it from another chat in the project to plan the next part of the trip. Tasks and delegation remain proposals.

## Delegating work

A mention such as `@Finance` would select a specialist for one request. Show a removable selection and preview the records or excerpts the specialist would receive. A mention alone grants no access. FastAPI must enforce workspace permissions and keep each assistant’s history separate.

For a request with several parts, Redstein could ask Finance to calculate spending while a research agent compares travel options. Show each assignment, progress, result and a stop action in the main thread. If one task fails, keep the other results visible and identify what is missing.

Keep files local by default. Show what would leave the device before sending project content to a provider. Preview proposed file or record changes and ask for approval before applying them.
