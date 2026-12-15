# Ask Redstein workspace proposal

**Status · Proposed for review.** The [desktop plan](../plan.md#build-order) still assigns Step 8 to conversation isolation and Step 9 to the Finance panel. This proposal does not change those milestones.

## First visual change

Open a new chat to a compact dark sidebar and a wide, multiline composer near the top of the window. Center the Redstein name above the composer and use a subtle red accent for the active item. Keep **New chat**, **Recents**, **Finance** and **Settings** easy to reach.

Use “What would you like to work on?” as the empty prompt. Keep the existing model, intelligence, send and stop controls. After the first message, move the composer below the conversation. Leave the right panel closed until there is a document or result to display.

Review at both narrow and wide window sizes. Send a multiline message, switch to Finance while the reply streams, then return. Check that the response, draft, keyboard focus and saved conversation still work. Keep the [current chat controls](../setup.md#ask-redstein) available throughout.

## Working on a project

A workspace groups related records and permissions, such as Finance. A project groups work toward a goal, such as planning a trip. A project could hold threads, files, instructions, pages and tasks. Selecting a project would show its name below the composer.

For example, attach a trip itinerary, ask Redstein for a budget and open the resulting page beside the conversation. Edit the estimate, review the changes and save it locally. Reopen the project later to continue from the same page. Add file, canvas and task controls as each capability becomes available.

## Delegating work

A mention such as `@Finance` would select a specialist for one request. Show a removable selection and preview the records or excerpts the specialist would receive. A mention alone grants no access. FastAPI must enforce workspace permissions and keep each assistant’s history separate.

For a request with several parts, Redstein could ask Finance to calculate spending while a research agent compares travel options. Show each assignment, progress, result and a stop action in the main thread. If one task fails, keep the other results visible and identify what is missing.

Keep files local by default. Show what would leave the device before sending project content to a provider. Preview proposed file or record changes and ask for approval before applying them.
