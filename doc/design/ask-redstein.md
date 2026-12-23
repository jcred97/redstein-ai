# Ask Redstein workspace

For cloud conversations, [sign in with ChatGPT](../setup.md#sign-in-with-chatgpt) and grant plan access or [connect an OpenAI API key](../setup.md#configure-openai). Sending through either connection shares the request with OpenAI. For local processing, choose a [loaded llama.cpp model](../setup.md#chat-with-llamacpp) or an [installed Ollama model](../setup.md#installed-ollama-models) under **Local** or **Uncensored**.

**Reply length.** Ask Redstein requests 2–4 sentences and at most one example for simple questions. Actual length varies by model. Ask for a step-by-step walkthrough or a specific format when you need more detail. You can keep your current intelligence level. [See the live comparisons](../engineering/ask-verbosity.md).

| I want to… | Go to |
|---|---|
| Start a conversation | [New chat](#step-812--new-chat-layout-and-branding) · [Choose a model](#step-814--model-and-intelligence-dropdowns) · [Attach files](#step-819--chat-attachments) |
| Review an answer | [Reply activity](#step-816--reply-activity) · [Edit, regenerate or retry](#step-817--message-actions) · [Animation settings](#step-8161--animation-preferences) |
| Organize my work | [Chat history](#step-818--conversation-management) · [Projects](#step-8110--projects-and-sidebar) · [Reusable instructions and files](#step-8111--project-context) |
| Keep a copy | [Save or export](#which-action-saves-my-work) · [Canvas](#step-8113--project-canvas) · [Word, PDF and Markdown](#step-81131--chat-and-reply-export) |

## ChatGPT sign-in and chat access

Open **JR → Settings → AI connections → OpenAI**. The **API key** row controls access to OpenAI API models. Select **Sign in** in the **ChatGPT** row to open your browser.

With plan access, **Available models** shows the number of ChatGPT models the account can choose from. Discovery uses the ChatGPT sign-in and sends no chat message. Use [Manage usage](../setup.md#chatgpt-model-availability-and-usage) to review plan or app limits in your browser. Disconnecting removes the count. Signing in with another account loads its own catalog.

After verification, **Signed in** appears with your name and email when available. **ChatGPT plan access** shows **Granted** if you authorized plan use or **Not granted** if you signed in without that permission. Both states leave your API key unchanged.

Redstein restores your encrypted sign-in when you reopen the app. Redstein automatically tries to renew expired sessions. If you see a sign-in prompt, follow the [session recovery steps](../setup.md#sign-in-with-chatgpt).

To switch accounts or remove your sign-in from this PC, [disconnect ChatGPT](../setup.md#disconnect-chatgpt). Your saved chats and projects remain available. Redstein never switches a ChatGPT request to your API key.

## Step 8.1.1 · Shell and sidebar

Use the navigation rail to open **Ask Redstein**. The sidebar highlights the selected chat in burgundy. You can collapse the sidebar and reopen it without losing your draft.

## Step 8.1.2 · New chat layout and branding

Choose **New chat** and type in the multiline message box, called the composer. The heading shows **Ask Redstein** or the selected project. The prompt reads “What would you like to work on?”

Ask Redstein uses the same compact composer as [Coding](coding.md). In new and ongoing conversations, the box grows to 864 px wide. The message and model name use 14 px text, and the send and stop buttons are 34 px across. The input grows as you type and scrolls when it reaches the available height.

## Step 8.1.2.1 · Model intelligence levels

Available [intelligence levels](../setup.md#how-redstein-chooses-intelligence-levels) depend on the connection and model. For ChatGPT, choosing a level saves it immediately for that account and model. The control stays hidden when the catalog lists no recognized levels. For OpenAI API, Redstein remembers the level you last used to send a message with that model.

## Step 8.1.3 · Composer toolbar

Choose the model and, when available, the intelligence level at the lower left. The arrow on the right brightens when the message is ready to send. Select the square that replaces it to stop the reply.

## Step 8.1.3.1 · Reply formatting

Assistant replies display Markdown tables with a shaded header and bordered cells. Scroll a wide table sideways or focus it and use the arrow keys. Reopen a saved conversation to see the same formatting. Task lists show read-only checkboxes, and double tildes mark strikethrough text. Fenced code keeps its original punctuation.

## Step 8.1.4 · Model and intelligence dropdowns

With [ChatGPT plan access](../setup.md#default-chatgpt-selection), new chats start on **ChatGPT** unless you already chose a connection or have a saved API model. Redstein uses the model saved for your account. If you have no saved ChatGPT model, automatic selection uses the first model in the list. If a saved model becomes unavailable, refresh the list or choose another model.

New and existing chats share the **Select model** heading and provider tabs. Under **ChatGPT** (OpenAI logo), choose **ChatGPT** for plan access or **API** for your OpenAI API key. The API list follows Codex order for shared models, then shows API-only models. If the Codex catalog is unavailable, the API list keeps its own order.

**Local** and **Uncensored** show the Standard and Uncensored groups from [installed Ollama models](../setup.md#installed-ollama-models). New chats also show the loaded [local library](../setup.md#local-model-library) model in its assigned category with a **llama.cpp** label. In a new chat, [Redstein Standard and Redstein Uncensored](../setup.md#chat-with-llamacpp) appear first under **Local** and **Uncensored** respectively when registered and available. The picker marks each **Default** and shows **Not loaded** until ready. A saved llama.cpp chat stays with that library entry and connection. To keep an existing Ollama conversation and start a separate copy with matching weights, use [Continue in llama.cpp](../setup.md#continue-an-ollama-chat-in-llamacpp). Choose a chat model in a new chat to remember that connection and model. To check the connection, reopen the model picker. Browsing leaves your draft and selection intact. Embedding models cannot answer chat messages.

In a conversation with completed text exchanges, you can move from either cloud connection to either local group. Standard Local can also switch to cloud. Sending to a cloud model shares the saved text context with that provider. Chats with attachments require the OpenAI API.

Selecting an **Uncensored** or **Abliterated** model displays a warning. You can still change your selection. Sending permanently limits this conversation to both local groups, even if you stop the reply, inference fails or you reopen Redstein. Stopped partial replies stay in memory until exit. If a request fails, the draft remains available for you to retry.

The picker shortens model names but keeps **Uncensored** or **Abliterated** visible when the tag contains that word. Hover over a model or open **Settings → AI connections → Local** to see its full tag. You can search by the short name or the full tag.

To switch connections in a text conversation, open the model picker, choose **ChatGPT** or **API**, then select a model. Browsing a tab leaves the current selection and draft intact. ChatGPT receives the saved exchanges that have replies. Unanswered API questions stay visible in the chat and are left out of ChatGPT requests. Chats with attachments still require the API.

Selecting a ChatGPT model in an API chat leaves the chat unlinked until you save your first ChatGPT exchange. If you disconnect or change accounts before then, you can select an API model again and keep your draft.

In a linked ChatGPT chat, select the model name to check the connection or choose another model for this conversation. Your draft and new-chat default stay unchanged. When you send, the new model receives the completed exchanges from this chat. A notice above your message shows which model changed. The notice remains when you reopen the saved conversation.

Search by name or model ID. Search filters the loaded list locally. **Refresh** updates only the displayed list. Switching lists clears the search and keeps your draft.

In a new chat, choose a model under **ChatGPT** to remember it for your [signed-in account](../setup.md#sign-in-with-chatgpt). Switching tabs alone keeps your current choice. Reopening the menu starts on the selected connection. If you explicitly chose ChatGPT and then switch to an account without a saved model, select a model for that account before sending.

**ChatGPT** supports text follow-ups. Continue in the same chat or reopen it from **Recents**. Each message includes that chat’s saved questions and completed replies. Choose **New chat** for a fresh conversation. Attachments, branching and regeneration are unavailable for ChatGPT.

You can switch chats while a reply streams. If the stream fails, Redstein restores your draft and keeps earlier messages. Redstein saves the question and completed reply together. If saving fails, choose **Retry saving reply** before continuing. This retries the local save without sending another prompt.

You can read saved chats offline. To continue, sign in with the linked ChatGPT account and plan access. For older chats that have no account link, check the account shown before choosing **Continue with this account**. Linking saves the association locally. Your next message shares the saved history with that account.

**API** uses your API key and may incur charges. In a chat linked to ChatGPT, the composer shows **API** beside the model when you choose API billing. The chat stays linked to the same account. Reopening restores the last saved connection and model. Redstein saves an API question before requesting the reply and saves a ChatGPT exchange when the reply completes.

Press **Enter** to choose a single available match, or use the up and down arrows to focus an option and **Enter** to select it.

Both menus mark the current selection with a checkmark. The intelligence menu shows the levels available for the selected model with a short description of each.

### ChatGPT mode picker

In a new Ask Redstein chat, choose **ChatGPT → ChatGPT** for direct plan replies. Start new text-only Codex conversations in [Coding](coding.md#sending-a-message). Both workspaces share your ChatGPT sign-in and remember separate model choices.

Older Codex chats remain in Ask Redstein. Reopen one from **Recents** to continue with its original model and saved exchanges. The composer omits the **ChatGPT · Codex** label in both workspaces. Use **… → Move to Coding** to [move a chat to a Coding project](coding.md#moving-an-existing-codex-chat).

## Step 8.1.5 · Active conversations

Press **Enter** to send. The conversation title replaces the heading and the composer moves below the conversation, keeping keyboard focus. The brief transition plays only on the first send when motion is enabled.

Your messages appear on the right and replies stream on the left. You can [switch to Finance](#step-8112--workspace-and-project-selectors) while Redstein replies and return to the same chat.

### Warnings and recovery

In both ChatGPT and OpenAI API chats, warnings appear directly below the message box, above the workspace and project controls. On narrow screens the action can wrap onto the next line. Redstein saves completed replies locally without showing a success message.

- If a reply is visible but failed to save, choose **Retry saving reply**. This retries the local write without sending the question again.
- If a ChatGPT model is unavailable, choose **Refresh models**. If the list failed to load, choose **Retry**. Neither action sends your draft.
- If ChatGPT reports a usage limit, choose **Manage usage** to open [ChatGPT usage settings](https://chatgpt.com/settings/usage) in your browser.

## Step 8.1.6 · Reply activity

Send a message and expand **Working…** to see elapsed time and the steps reported for this request. The dots stay still when reduced motion is enabled. Web search and conversation compaction appear only when reported. **Writing reply…** appears when text starts streaming.

**Worked for** measures the time from sending the message until the full response arrives. Redstein displays any remaining text immediately when the response completes. Expand the row to see when each step started.

For ChatGPT, select **Stop response** before any text appears to restore your draft. Once text appears, stopping keeps the visible portion marked **Stopped** until you exit Redstein. Later messages skip the stopped question and partial reply. Other chats continue streaming.

### Reply statistics

**[P3.11.9 · Complete](../setup.md#p3119-reply-statistics-verification).** Ask Redstein and [Coding](coding.md) show a compact summary beneath each completed reply. Statistics stay in memory for the current session. They follow each reply when you switch chats and disappear after a restart. Stopped or failed replies have no summary.

An API reply might show **≈24 tokens/s · 120 output tokens · 2.0 s to first token · 5.0 s total · Fast requested · Standard used**. **Unreported** means the provider omitted the applied speed.

Both timers start when you send. The first stops at the first nonempty reply text and the second when the response finishes. Display animation adds no time to either measurement. Redstein omits missing measurements and skips the rate when its duration is zero or unreliable.

- **Ollama Local and Uncensored** · Redstein calculates generation tokens per second from the [final Ollama record](https://docs.ollama.com/api/chat) using `eval_count × 1,000,000,000 / eval_duration`. This excludes loading and prompt evaluation. Ollama replies omit cloud speed labels.
- **llama.cpp** · Redstein uses the server’s generation time and output token count when both measurements cover the same tokens.
- **Direct ChatGPT, OpenAI API and Codex** · Redstein estimates average tokens per second using the turn’s reported output tokens divided by total elapsed seconds. It uses [Codex turn usage](https://github.com/openai/symphony/blob/main/elixir/docs/token_accounting.md) without double-counting cumulative updates. [Reported output](https://developers.openai.com/api/docs/guides/token-counting) can include hidden reasoning, and elapsed time includes network delays. This average cannot be compared directly with Ollama’s generation rate.

## Step 8.1.6.1 · Animation preferences

Open **JR → Settings → Appearance → Animations**. **System default** follows Windows, including changes while Redstein is open. Choose **Enabled** to see the diagonal wave across the nine dots even when Windows animation effects are off. The preview updates immediately. Redstein remembers the choice locally without changing Windows settings.

The setting applies throughout the desktop app. **Disabled** keeps the dots and Recents spinner still, skips the first-send transition and transcript fade, and shows model loading status immediately. Replies still stream. Each chunk appears as it arrives without the letter-by-letter effect. Elapsed time and progress updates continue in every mode.

**Live previews** shows all six effects using local examples. Choose **Replay all** to restart the short animations. With motion off, the examples stay still and replay is disabled. Previewing does not send a message, load models or save a conversation.

## Step 8.1.7 · Message actions

Hover over a message or use **Tab** to see its saved date and time alongside the actions. Touchscreens show both directly. Times use your device’s local time zone. In **Recents**, hover over a chat title to see when it was last updated. **Copy message** copies your question. **Copy reply** preserves Markdown, including tables and code. Neither includes the timestamp.

In API chats without a linked ChatGPT account, **Edit message** opens the question in the composer. While editing, you can select another API model. Select **Cancel edit** below the message box or press **Escape** to restore your draft. **Send in new chat** submits the edited question. **Regenerate reply** immediately asks the same question again in a new chat using the selected model and intelligence level.

Both actions create a separate local conversation labeled **Branch ·** in Recents. It contains only the history before the selected question and the new exchange. The original conversation remains available. Each chat can be deleted independently.

If you switch chats or workspaces while Redstein creates a branch, the reply starts in the background. Open the branch in **Recents** to follow the reply or retry a failed request.

For OpenAI API chats, **Retry** appears on the latest unanswered question after a failure or stop, even after reopening. It reuses that turn with the original model. If the chat is linked to ChatGPT, select the original API model to retry. Linked chats do not support branching. In unlinked chats, retrying with a different model starts a separate chat.

If Redstein restores a saved question to the composer after a failed reply, pressing **Enter** or choosing **Send message** with the text unchanged works like **Retry**. Changing the text in the composer or adding a file sends a new message in the original chat.

## Step 8.1.8 · Conversation management

For ChatGPT, the heading and **Recents** preview the first question on one line. Redstein shortens long titles to 60 characters or fewer, keeping whole words where possible and ending with an ellipsis. It saves the title locally with the first completed reply. A stopped first attempt stays temporary. Follow-ups keep the saved title.

Once the reply finishes saving, open **More** (…) beside the chat heading or in **Recents** to rename, pin, archive or delete the conversation. A name you choose takes priority over an automatic title. Deletion requires confirmation.

**Recents** lists pinned chats first and groups the rest by the local date of the last message. Renaming, pinning and archiving leave that date unchanged. Use the dropdown to switch to **Pinned**, **Archived** or **All chats**. **Search chats** filters titles locally, matching every word in any order and ignoring case.

Archiving keeps the conversation available in **Archived**. The open chat and draft stay in place. Choose **Restore chat** to return it to Recents with its pin preserved. In narrow windows, the conversation dropdown includes an Archived group and the menu acts on the selected chat.

## Step 8.1.9 · Chat attachments

The **+** to the left of the model picker accepts files only in OpenAI API chats in Ask Redstein. It stays disabled for ChatGPT, Ollama, llama.cpp and all Coding chats.

Choose **+** beside the model picker, drop files into the composer or paste a screenshot. Select a file to preview images or UTF-8 text. PDF and DOCX cards show the name and size only. Use **×** to remove a file before sending.

A message can include up to four files totaling 10 MiB. Supported formats are PNG, JPEG, WebP, PDF, DOCX, TXT, Markdown (.md), CSV and JSON. Text attachments share a limit of 100,000 characters.

Drafts stay in memory while you switch chats. Sending saves a copy of each file with the question in local SQLite and shares those files with the selected OpenAI model. Images appear above the message, including when you reopen the chat. Select an image for a larger local preview. Documents and unavailable images show their file names and sizes.

The model can automatically search the web when answering a question with attachments. Search providers may receive terms drawn from file contents. Remove sensitive details before sending.

Retrying, regenerating or sending an edit of that question shares the original files again. Follow-up questions include conversation text, which may quote earlier files, without automatically sending the earlier files themselves. Editing or regenerating copies files into the new chat. Deleting one chat leaves copies in other chats intact.

## Step 8.1.10 · Projects and sidebar

Drag the right edge of chat history or the left edge of Canvas to resize the panel. Redstein remembers both widths locally, separately from Coding. Double-click a divider to restore its default width. With a divider focused, use **Left** or **Right** to adjust it and **Home** or **End** for the narrowest or widest setting. In narrow windows, Canvas takes the full workspace and hides both dividers.

Choose **+** beside **Projects** to create a project. Give it a unique name of up to 80 characters. Select a folder to see its conversations and start a chat there. **New chat** uses the selected project. When you switch projects, Redstein keeps unsent drafts in memory for the current session. **All projects** clears the filter. Narrow windows use a dropdown.

Open **…** beside a saved chat or its title. Hover over **Move to project**, click it or press the right arrow to see the project list. Choose a project to move the chat, or choose **New project** to create one and move the chat there. A checkmark identifies the current project. Choose **No project** to remove the assignment. Edits and regenerated replies inherit the original chat’s project. Redstein stores names and assignments in local SQLite. Grouping chats gives the model no access to other threads.

Use the project’s **…** menu to rename or delete it. **Deleting a project removes its instructions, library files and Canvas documents.** Redstein keeps the conversations, their attachments and any project content already copied into drafts and messages.

## Step 8.1.11 · Project context

Select **Project context** below the composer in a project chat. Write up to 4,000 characters of instructions and choose **Save instructions**. Use **Add files** to store up to four files locally. The same formats, size and text limits as [chat attachments](#step-819--chat-attachments) apply to the whole project library. Select a file for a local preview. The library is available in every conversation assigned to that project.

Select the **+** beside the instructions or file count to choose items for one draft. **Add to message** appends instructions as editable text and copies selected files into the attachment strip. Project files and regular attachments share the message limits. Review, edit or remove these copies before sending. Nothing from the library is added automatically.

Sending uses the usual OpenAI chat and web search settings. Instructions become part of the conversation history. Changes to the library leave existing copies in drafts and messages intact.

## Step 8.1.12 · Workspace and project selectors

Below the composer, open **Ask Redstein** to switch to **Coding** or **Finance**. The navigation rail also opens Coding. Return through the **Ask Redstein** icon on the rail. Ask Redstein and Coding remember their sidebar visibility independently. Your draft, attachments, background replies and unsaved Canvas edits stay in place during the session. Switching screens sends no message and grants no access to Finance records or repositories.

The folder selector shows **No project** or the current project name. Select an existing project or **+ New project…** to keep the current draft and choose where the first message will be saved. The sidebar still lets you browse projects and resume other drafts.

In a saved conversation, the folder selector moves the entire chat immediately. Choose **No project** to remove its assignment. The available project context changes with the folder. Review any text and attachments already copied into the draft before sending. These selectors also work with the sidebar collapsed.

## Step 8.1.13 · Project Canvas

Select a project and open **Canvas** below the composer. The panel opens beside chat or fills the chat area in narrow windows. Choose **New document** or use **Open reply in canvas** on an assistant reply to edit a copy. The original conversation stays intact.

Edit the title and Markdown, then use **Preview** to check formatting. Choose **Save document** or press **Ctrl+S** to save locally. Hiding Canvas or switching projects keeps edits in memory during the session. Save before restarting. If another editor saved a newer version, Redstein blocks the stale save or deletion.

All chats in a project share its documents. **Insert into message** appends the current Markdown to your draft for review. Sending the message shares that copy with OpenAI.

## Step 8.1.13.1 · Chat and reply export

Open **… → Export chat** beside a saved chat title or in Recents. Choose **Word (.docx)** for an editable transcript, **PDF (.pdf)** for printing or **Markdown (.md)** for the original reply formatting. To save just one answer, hover over it or use Tab and choose **Export reply**.

Redstein generates the file locally. A chat export reads the saved messages in order, including available local timestamps and attachment names. It excludes attachment contents, unsent drafts, Canvas documents and temporary activity. Reply exports omit the chat title, questions and other turns. Neither action calls OpenAI.

If two replies use the same Markdown label for different links or footnotes, **Export chat** gives them separate labels in the downloaded file. Each reference still points to its own source. **Export reply** keeps the original Markdown labels.

Word and PDF preserve strikethrough in replies, including table cells. Numbered references such as `[1]` point to a **Notes** section at the end of each reply. Repeated references share a number, and numbering restarts with the next reply.

Both formats style headings, tables and code for reading. Tables in block quotes keep their rows and columns and follow the quote’s indentation. PDF tables wider than six columns use text rows.

## Step 8.1.13.2 · Canvas export

**Complete.** See the [verification results and limitations](../setup.md#canvas-export-verification).

Open a project document or choose **Open reply in canvas**. Give the document a title and enter some text. In **Edit** or **Preview**, choose **Export document** and select **Word**, **PDF** or **Markdown**.

The download includes the current title and text, including unsaved edits. It leaves the saved version and original conversation unchanged. It excludes chat labels, questions and other turns. Export runs locally without an AI request.

Markdown keeps the document source beneath the title. Word and PDF format strikethrough and collect numbered footnotes under **Notes**. PDF includes a Redstein page footer.

## Step 8.1.13.3 · AI-generated documents

In an Ask Redstein project chat, type a request such as “Write a project brief with goals, milestones and open questions.” Choose **Draft in Canvas** beside **Canvas**. Enter still sends a regular message.

Redstein adds Markdown instructions to your request and sends it through the selected model using the chat’s usual history and attachment rules. The request and reply appear in the conversation. Once the reply is saved, Canvas opens an unsaved copy. A leading `# Title` becomes the document title when followed by a body.

Compare the draft with the discussion, revise it and choose **Save document** or **Export document**. Edits affect only the copy. Save or discard existing Canvas edits before drafting. If you start editing another document while waiting, your edits stay in place. Use **Open reply in canvas** on the generated answer after saving your work.

## Which action saves my work?

| Goal | Action | Result |
|---|---|---|
| Keep an editable draft in Redstein | Open a project, use **Canvas** and press **Ctrl+S**. | A local project document shared across its chats. |
| Download an edited copy | Choose **Export document** in Canvas. | A Word, PDF or Markdown file with your latest edits. |
| Keep the full discussion as a file | Choose **Export chat**. | A transcript of saved messages in order. |
| Keep just the answer | Choose **Export reply**. | One reply without the question or chat title. |

Canvas currently edits internal Markdown documents. Attaching a Word file or PDF to a chat does not open it in Canvas.

## Working on a project

A workspace groups related records and permissions, such as Finance. A project groups conversations, files, instructions and documents around a goal, such as planning a trip.

For example, attach a trip itinerary, ask Redstein for a budget and open the reply in Canvas. Edit the estimates, preview the table and save the budget. Reopen it from another chat in the project to plan the next part of the trip.

## Proposed specialist delegation

Specialist delegation is a design proposal. See the [build order](../plan.md#build-order) and [desktop architecture](../engineering/architecture.md) for current priorities.

Under this proposal, a removable `@Finance` mention would select a specialist for one request. FastAPI would enforce workspace permissions and separate histories. You could preview what each specialist would receive, see what would leave the device and approve proposed file or record changes.

The main thread would show each assignment, its progress, a stop action and its result. If one task failed, the other results would stay visible.
