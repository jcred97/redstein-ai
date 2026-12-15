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

The project and delegation features below are proposals. The [desktop plan](../plan.md#build-order) tracks conversation isolation and the Finance panel separately.

## Working on a project

A workspace groups related records and permissions, such as Finance. A project groups work toward a goal, such as planning a trip. A project could hold threads, files, instructions, pages and tasks. Selecting a project would show its name below the composer.

For example, attach a trip itinerary, ask Redstein for a budget and open the resulting page beside the conversation. Edit the estimate, review the changes and save it locally. Reopen the project later to continue from the same page. Add file, canvas and task controls as each capability becomes available.

## Delegating work

A mention such as `@Finance` would select a specialist for one request. Show a removable selection and preview the records or excerpts the specialist would receive. A mention alone grants no access. FastAPI must enforce workspace permissions and keep each assistant’s history separate.

For a request with several parts, Redstein could ask Finance to calculate spending while a research agent compares travel options. Show each assignment, progress, result and a stop action in the main thread. If one task fails, keep the other results visible and identify what is missing.

Keep files local by default. Show what would leave the device before sending project content to a provider. Preview proposed file or record changes and ask for approval before applying them.
