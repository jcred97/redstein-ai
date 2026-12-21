# My desk · File viewer and editor

Choose **My desk → Open file** or drop one file onto My desk. Redstein reads the selected file locally. It does not attach the file to chat, send it to a model or grant access to its folder.

| File | What you can do | Maximum file size |
|---|---|---|
| UTF-8 text (.txt, .log) and code | Edit plain text and save a copy. Code never runs. | 2 MiB |
| Markdown (.md, .markdown) | Edit the source or preview up to 100,000 characters. Links and images display as text. | 2 MiB |
| CSV and TSV | Edit the source and preview the first 200 rows and 50 columns as a table. | 2 MiB |
| Word (.docx) | Read document text without page layout or images. | 10 MiB |
| Excel (.xlsx) | Select a sheet and read saved values within the first 200 rows and 50 columns. Dates can appear as numbers. Formulas are never recalculated. | 10 MiB |
| PDF | Read unlocked pages, change pages and zoom. | 25 MiB |
| PNG, JPEG, GIF and WebP | View and zoom. | 25 MiB |

The [file type list](../../apps/desktop/src/documents/viewer/fileTypes.ts) includes supported code extensions such as Python, TypeScript and Apex. Office previews also limit decompressed data to 32 MiB across up to 2,000 entries, with at most 4 MiB per required XML part and one million displayed cell characters per sheet.

## Keep your changes

**Save a copy** starts a download with a new name. For scripts and some web formats, Redstein adds a `.txt` suffix, for example `example - copy.js.txt`. Check the downloaded file before closing. The app cannot confirm that the download finished, so it still asks before discarding edits.

Switching workspaces keeps the open file and edits in memory. **Close file** or opening another file lets you keep editing or discard your changes. Files and edits do not reopen after a restart.
