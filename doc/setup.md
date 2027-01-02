# Redstein AI setup

If you have the [Windows x64 package](#windows-python-bundle), open `Redstein.exe` directly. For development, start each PowerShell block at the repository root unless indicated. Install the backend once, then follow the [Windows desktop instructions](#windows-desktop-preview).

## Setup

Use Python 3.14, Node.js and npm. The Windows preview was tested with Node.js 24.14.1 and npm 11.11.0. The commands use the virtual environment's Python directly so you can skip activation.

```powershell
python -m venv .venv
.\.venv\Scripts\python.exe -m pip install -r services\api\requirements.txt
```

For saved OpenAI API chats or OpenAI receipt scanning, [configure API key encryption](#configure-openai) before starting FastAPI for the first time. [ChatGPT sign-in](#sign-in-with-chatgpt) works independently of the API key.

## Windows desktop preview

Upgrading from **Redstein Desk**? Check the [Windows profile](#windows-profile) before launching the renamed app.

Install the desktop dependencies on first use and again when the lockfile changes.

```powershell
Set-Location apps\desktop
npm.cmd ci
npm.cmd run dev
```

For later sessions, run `npm.cmd run dev` from `apps\desktop`. Electron opens **Ask Redstein**. Choose **Finance** in the main rail to explore the sample workspace. Use **My desk** to [view local files and save edited copies](#file-viewer-verification).

Electron checks `127.0.0.1:8000` and starts FastAPI from the root `.venv` if needed. To use backend auto-reload, start the [manual API command](#manual-api-startup) before opening Electron. On Windows, closing the desktop app stops this project's API, including a verified instance started manually.

Vite updates styles in place and reloads the page for React component edits. Restart dev mode after editing [dev.mjs](../apps/desktop/dev.mjs) or any file in [electron/](../apps/desktop/electron/), including the IPC handlers and ChatGPT sign-in modules. Close the development window before testing the built preview. If the preview still shows **Recents** or an older Canvas menu, close it and run both commands below. `npm.cmd start` alone opens the last compiled interface.

```powershell
Set-Location apps\desktop
npm.cmd run build
npm.cmd start
```

The build checks TypeScript and bundles the renderer into `apps/desktop/out`. The built preview uses the same local API launcher. For a standalone `Redstein.exe`, [create a new Windows package](#windows-codex-cli-bundle) and launch it from the new folder.

### Verify Codex CLI detection

Restart Electron after updating the main process or preload. Open **Settings → AI connections → OpenAI** and find **Codex CLI** below the API key. The check runs `codex --version` locally, even when signed out. It starts no App Server or coding task.

In development, Redstein looks for a bundled executable first, then checks Windows `PATH` for a native CLI or a supported global npm installation. Expect **Installed** and a version, or **Not found** if neither is present. Select **Check again** to retry. Restart Redstein if you changed `PATH` while it was open.

**Timed out** means the version command exceeded five seconds. **Version unreadable** means Redstein could not parse the output. **Unavailable** indicates another failure, such as a blocked executable.

### Windows Codex CLI bundle

For the regular development and built previews, stage the CLI once on Windows x64. Close and reopen Electron to pick up main-process changes.

```powershell
Set-Location apps\desktop
npm.cmd run bundle:codex
```

The [bundle script](../apps/desktop/scripts/bundle-codex.mjs) downloads the [official 0.179.0 release](https://github.com/openai/codex/releases/tag/rust-v0.179.0) and notices on first use. It verifies SHA-256 hashes before extraction with Windows `tar.exe`, keeps the package layout and checks the executable hash and version. Downloads stay in `build/downloads/0.179.0` and are rechecked on reuse. If verification fails, inspect the named input and remove the damaged cache file before retrying. The staged CLI lives in `build/resources/codex`. Launching Redstein requires no Codex download.

To generate a fresh unpacked Windows preview, run the following from the repository root.

```powershell
Set-Location apps\desktop
npm.cmd run package:win
```

This [packaging step](../apps/desktop/scripts/package-windows.mjs) builds the renderer and stages Codex, [llama.cpp](#windows-local-inference-bundle) and [Python](#windows-python-bundle) in a new `build/Redstein-win-x64-*` folder. The unsigned preview excludes model weights, local databases, environment files and the development virtual environment.

Use the usual `npm.cmd start` preview to keep working with your existing development database. Both previews should show **Installed** and **Version 0.179.0**. Detection and the local App Server test need no account or Python setup.

For each Windows release with Codex, follow these checks.

1. Update the release sources and checksums in [codex-release.mjs](../apps/desktop/scripts/codex-release.mjs) and the shared [executable SHA-256 pin](../apps/desktop/electron/codex/executable.cjs) against the official release. Review the companion files and third-party licenses before changing the pin.
2. Package the executable and required supporting files outside Electron's `app.asar`. Include the release's `LICENSE`, `NOTICE` and applicable third-party notices. See the [Codex repository](https://github.com/openai/codex) and [Apache 2.0 redistribution terms](https://www.apache.org/licenses/LICENSE-2.0).
3. Verify the pinned version on Windows with and without another CLI on `PATH`. In a test copy missing `resources/codex/bin/codex.exe`, expect **Not found** even with that other CLI installed.

### Windows Python bundle

**Running the package.** Close other Redstein instances. Put the entire folder somewhere you can write, then open `Redstein.exe`. The API starts with `resources\python\python.exe`. No separate Python installation, pip command or first-run dependency download is needed. If the runtime is missing, restore the complete package. The app keeps its SQLite database in this folder under `data\sqlite` and uses the existing [Windows profile](#windows-profile) for sign-in. Keep the old folder and [back up its data](#local-data) when changing previews. A new folder starts with a separate database.

**Building from source.** The [Windows packaging command](#windows-codex-cli-bundle) uses the developer's [Python 3.14 x64 environment](#setup) to stage dependencies. Run `npm.cmd run bundle:python` in `apps\desktop` to stage just Python. Development and `npm.cmd start` keep using the repository's `.venv`.

The [bundler](../apps/desktop/scripts/bundle-python.mjs) verifies the [official Python 3.14.11 embedded archive](https://www.python.org/downloads/release/python-31411/) and [Windows x64 wheel hashes](../apps/desktop/scripts/python-win32-x64.txt). It caches downloads under `build/downloads/python-3.14.11`. If the cache is incomplete, remove that cache folder and rebuild. Update the wheel pins when [backend requirements](../services/api/requirements.txt) change. The [release check](../apps/desktop/scripts/python-release.mjs) verifies the runtime, import paths and dependency versions before staging and again after copying. Each future [platform and CPU target](../apps/desktop/electron/python-runtime.cjs) needs its own runtime, installation layout, wheel pins and verification. Only Windows x64 is supported today.

**Verifying a build.** Substitute the folder name printed by `package:win` below.

```powershell
Set-Location apps\desktop
npm.cmd run check:python -- build\Redstein-win-x64-XXXXXX
```

The [isolated check](../apps/desktop/scripts/check-python.mjs) copies the packaged launcher, runtime, backend and shared instructions into a temporary directory. With an empty `PATH`, it starts FastAPI on a temporary loopback port, verifies the watcher, saves a Canvas document, restarts, reopens the document and checks port release. It uses no existing database, account or model.

**Verified on the development PC.** The isolated check passed. A separate hidden copy of `Redstein.exe` with a temporary profile and empty `PATH` started the bundled API and released port 8000 on quit. The bundled encryption helper created and reopened a temporary configuration. The [L3.7 offline test on a clean Windows PC](plan.md#l37-offline-windows-package-verification) is scheduled after the L6 trial and review.

**Release checks.** The combined Python and local image build passed 1,265 desktop tests across 98 files, 155 backend tests and the Windows production build. The private runtime and its 26 dependencies added about 48 MiB unpacked. The generated package contained no development virtual environment, environment file, SQLite database or GGUF weights. Keep downloaded archives, staged dependencies and generated packages out of Git.

### Windows local inference bundle

The Windows x64 preview stages [llama.cpp b13638](https://github.com/ggml-org/llama.cpp/releases/tag/b13638) under `resources/llama/cpu` and `resources/llama/cuda`. Both require the [Microsoft Visual C++ v14 x64 runtime](https://learn.microsoft.com/en-us/cpp/windows/latest-supported-vc-redist?view=msvc-170). The CUDA build includes its CUDA 13.5 runtime libraries and needs a compatible NVIDIA GPU and driver. The CPU build runs separately without CUDA. Neither server starts when the app opens.

To stage only the local engine, run the following from the repository root on Windows x64.

```powershell
Set-Location apps\desktop
npm.cmd run bundle:llama
```

The [staging script](../apps/desktop/scripts/bundle-llama.mjs) uses Windows `tar.exe`. The first run downloads about 663 MiB of archives plus notices into `build/downloads/llama-b13638`. Subsequent builds recheck cached files and can reuse them offline. An integrity failure stops staging. Inspect and remove only the named damaged cache file before retrying. A failed verification leaves the previous staged bundle in place.

To test on a PC without Ollama, use a local copy of the [Gemma 4 12B IT QAT GGUF](#chat-with-llamacpp). From the repository root with Node installed, replace the placeholders with the generated preview directory and absolute model path. Run the second check only on a compatible NVIDIA machine.

```powershell
Set-Location apps\desktop
$resources = 'C:\path\to\Redstein-win-x64-example\resources'
$model = 'D:\models\gemma-4-12b-it-qat-q4_0.gguf'
npm.cmd run check:llama -- "$resources" cpu "$model"
npm.cmd run check:llama -- "$resources" cuda "$model"
```

The [explicit check](../apps/desktop/scripts/check-llama.mjs) verifies the package, starts just the selected backend on authenticated loopback with offline mode enabled, checks for an unauthorized request rejection and an exact streamed `READY` response, then waits for exit and verifies port release. CUDA must report actual layer offload. It uses no saved chat, cloud account or Ollama service. Test with external networking disabled on a fresh Windows installation before marking [L2.4 verification](engineering/local-inference.md#l24-windows-bundle) complete.

### Test the local Codex App Server

Restart Redstein after updating Electron. Go to **Settings → AI connections → OpenAI**. Under **Codex CLI**, wait for **Installed**, then select **Test connection**. If the CLI is missing, follow the [bundle steps](#windows-codex-cli-bundle) and select **Check again** to refresh the version.

Expect **Connection successful. The local Codex App Server has stopped.** This confirms that Redstein and the CLI can exchange initialization messages. It does not check ChatGPT authorization or model access. The test uses a temporary profile, sends no prompt and starts no coding task.

The controls are disabled during either check. If startup fails or the server takes more than ten seconds, check the CLI version and retry. The test never resends a request automatically.

### Test Codex with ChatGPT

Restart Redstein and open **Settings → AI connections → OpenAI**. With ChatGPT signed in and plan access granted, select **Test with ChatGPT** under **Codex CLI**. This requires the [verified Windows bundle](#windows-codex-cli-bundle), even in development. **Test connection** remains available without a ChatGPT session.

Redstein refreshes an expired session when possible, starts the server with the current plan access token and checks the active provider settings. Success confirms that the server loaded the ChatGPT plan configuration and stopped cleanly. No prompt is sent. To confirm model access, [send a Codex message](#send-a-codex-message).

Without plan access, expect a sign-in message even if the API key is saved. Disconnecting during the test stops the authorized check. A failed bundle verification blocks startup with credentials. Run `npm.cmd run bundle:codex` from `apps/desktop` to restore the development bundle.

### Load the Codex model catalog

Redstein loads the Codex plan catalog once at startup when you have the [verified bundle](#windows-codex-cli-bundle) and a signed-in ChatGPT account with plan access. Signing in after startup also loads the list. You can refresh it manually in **Settings → AI connections → OpenAI** by selecting **Load models** under **Codex CLI**. Neither connection test is required.

Redstein starts the local App Server, checks the ChatGPT provider settings, reads the visible models and stops the server. The count can differ from the ChatGPT model count because Codex can return a bundled catalog. Listing sends no prompt. Only a successful turn can confirm access to a model.

Electron keeps the list in memory for the signed-in session. **Load models** in Settings and **Refresh** in the picker request a fresh list. Restarting Redstein, disconnecting or changing accounts clears the cache. The encrypted model preference stays with the account.

An empty catalog has its own message. If loading fails, select **Load models** again to retry. The server operation times out after 30 seconds. Disconnecting ChatGPT clears the count and prevents another lookup even with a saved API key.

### Choose Chat or Codex

1. Sign in to ChatGPT with plan access and check that Redstein detects the bundled Codex CLI in **Settings → AI connections → OpenAI**.
2. Open **Coding** and type a draft. Choose **Select model** to view the catalog loaded at startup. Select a model and check that the draft stays intact.
3. With no project selected, press **Enter**. The draft should stay in place with a reminder to choose a project. Use **Choose project** to select or create one.
4. Switch to **Ask Redstein**. In a new chat, open **ChatGPT** and check that **ChatGPT** and **API** appear in that order. Return to **Coding** and verify your selection and draft.
5. Reopen the picker and check that the list appears without another loading screen. Start a new chat and verify the same model is selected. Choose **Refresh** to reload the catalog.
6. Restart Redstein and open a new Coding chat. Once startup finishes, verify the saved model appears without opening the picker. Switch between **Codex** and **API** and check that both connected lists appear without reloading.

### Choose a Codex connection

In a new Coding chat, choose a project and open **Select model → Codex**. Select **Codex** for your ChatGPT plan or **API** for the OpenAI API key saved in **Settings → AI connections → OpenAI**. Redstein preloads each configured list at startup and updates it when the connection changes. Both tabs can list the same model. Reopen the picker before sending to confirm which tab is selected. **API** uses API billing. A saved chat keeps its original connection on reopen.

### Check Standard Local in Coding

[Install a Standard model](#local-model-library) and choose **Coding → Select model → Local**. Verify that Send requires a project. Send a short message and check reply statistics. After restarting, verify the next Send reloads the saved model. With the model unloaded the draft should stay editable without a cloud request.

### Check Uncensored in Coding

[Install an Uncensored model](#local-model-library), choose a Coding project and select **Uncensored**. Send a short message and restart. Verify that the chat restores the last saved model and requires the same project. Switch to Local and confirm the project stays fixed. Start a new chat to return to Codex.

### Live Coding model switching

**Passed on 27 December 2026.** The built Electron app switched from Gemma 4 12B to Qwen 3.5 9B Uncensored and back in one Coding chat. Both installed models ran through bundled llama.cpp on CUDA. The test automated the Coding interface and accepted both switch confirmations. It used a temporary profile, project and SQLite database with the real FastAPI backend.

| Turn | Model | Prompt summary | Saved reply |
| --- | --- | --- | --- |
| 1 | Gemma | Remember build label `LANTERN-5829` and choose a mascot. | `Falcon` |
| 2 | Qwen | Remember region `FJORD-6147`, recall the label and mascot, and choose a color. | `LANTERN-5829 Falcon Neon` |
| 3 | Gemma | Recall the region and color. | `FJORD-6147 Neon` |
| 4 · After restart | Gemma | Recall all four values without repeating them in the prompt. | `LANTERN-5829, FJORD-6147, Falcon, Neon` |

After Electron and FastAPI restarted, the chat reopened with Gemma selected, the engine idle and both model change notices visible. **Send** reloaded Gemma. SQLite confirmed that all four exchanges belonged to one local-only Coding conversation and retained the correct model ID and category for each turn.

To repeat the check, use fresh labels and let the models choose the mascot and color. Compare the final reply with the earlier turns. The test checks recall of the saved conversation within this chat.

### P4.4.2.3.6.2 live Codex exploration

Restart the updated desktop app. In Coding, select a project and a Codex model through ChatGPT. Open **Explore**, check the intended folders and select **Allow once**. Confirm cloud sharing only for files you want the model to access. **Review files** remains the default. The read-only tools cannot edit files or run commands.

The optional [development check](../apps/desktop/electron/check-codex-exploration.cjs) consumes ChatGPT plan allowance. Run it only with explicit approval for one live turn. Select a ChatGPT Codex model in Coding first, close Redstein and use the verified bundled CLI.

```powershell
Set-Location apps\desktop
npm.cmd run check:codex-exploration
```

The check uses the signed-in plan and a one-time grant for two temporary TypeScript files. It asks Codex to read `main.ts`, follow its import and return only the random exported value. It bypasses the chat UI and saved projects, saves no trust and makes no automatic retry. It removes the temporary files after the check.

The first live turn completed with two file previews. The combined check failed and did not identify whether the import sequence or the exact reply failed. The updated check reports successful reads, import order and value matching separately without logging the reply. These diagnostics passed simulated tests. Live verification remains open.

The desktop regression run passed 1,102 tests across 84 files. The production build passed. The bundled CLI followed different imports in two simulated repositories. These offline checks cover the desktop wiring and tool loop. Confirming the live answer requires a separately approved turn.

### Send a Codex message

This live check uses ChatGPT plan allowance. Use a test profile without an OpenAI API key to verify the ChatGPT connection independently.

1. [Choose a Coding project and model](#choose-a-codex-connection). Enter “Explain recursion in five steps with a short Python example” and press **Send** or **Enter**.
2. While the answer streams, open **Ask Redstein** and type a draft. Return to **Coding** and verify the answer appears once. Switch back and confirm the other draft is intact.
3. If the request fails, check that the partial answer disappears and the draft returns. Redstein never retries through your API key.
4. After saving, type a follow-up and switch models on the same connection. Verify the project and draft stay intact. Send and check that a single model-change notice appears above the follow-up. Reopen the chat and confirm the notice and the latest model return.

### Resume a Codex conversation

Restart Redstein and any separately running FastAPI server to load the SQLite changes. The following live checks use ChatGPT plan allowance.

1. In **Coding**, ask Codex to remember the word “blue”. After the reply saves, switch to Ask Redstein and back. Ask “What word did I give you?” in the same Coding chat.
2. In **Ask Redstein**, reopen an existing Codex conversation from **Active chats**. Verify its original model and saved history. Repeat after restarting Redstein.
3. Restart Redstein and open **Coding**. Reopen the chat under its project, check the original model and history, then archive it. Select the search icon beside **Projects**, choose **Archived**, reopen the chat and select **Unarchive chat**. Verify it returns to its project and stays out of Ask Redstein.
4. With a test Codex chat in Ask Redstein, [select a destination](design/coding.md#moving-an-existing-codex-chat) and cancel. Verify the chat stays in place. Confirm the move and check its saved replies in Coding. Only the chat and its saved messages move. The move excludes project files, instructions, documents and permissions.

Completed messages are stored in the shared local SQLite database. Sending a follow-up shares the saved exchanges from that chat with Codex. Stopped partial replies stay in memory and are excluded from future requests. If a save fails, retry saving without resending the question. A different signed-in account cannot continue the chat. If the conversation exceeds the 64,000-character limit, the draft stays intact and you can start a new chat.

### Stop a Codex reply

These live checks use ChatGPT plan allowance.

1. [Send a Codex message](#send-a-codex-message) and select **Stop response** before text appears. Check that the original draft returns and the empty reply disappears.
2. Send again and stop while text is streaming. Check that the visible text stays in the transcript with a **Stopped** label and no further words appear.
3. Once Send is available, ask a different question. Only the new answer should stream. The stopped reply remains in memory and is excluded from the new request.

When the full answer arrives, Redstein displays any remaining text immediately.

### Recover an interrupted Codex reply

If the Codex App Server exits unexpectedly while Redstein is open, the incomplete reply disappears and your question returns to the composer. Review or edit it before pressing **Send**. Redstein starts a fresh server and restores the last saved exchanges from that chat. A manual send can use additional ChatGPT plan allowance.

Disconnecting ChatGPT during a turn also discards incomplete output. Sign back in with the original account to continue the saved conversation. Your saved chats and API key stay on this PC. Redstein never switches to the API key or resends an interrupted question automatically.

Closing Redstein stops its Codex App Server. Draft recovery applies while the app stays open.

If Codex takes more than two seconds to stop, Redstein tries once more. After another two seconds, choose **Retry stop** to try again or **Keep waiting** to wait another 30 seconds before the next reminder. If Redstein cannot display the warning, it tries to show it again after 30 seconds. The warning and reminders stop when Codex exits. Retrying the stop never resends your question. Redstein waits for cleanup before starting another Codex request or quitting.

For a local regression check, run `npm.cmd test -- tests/codex-app-server.test.js tests/codex-mode.test.tsx tests/codex-quit.test.js tests/ipc.test.js --maxWorkers=4` in `apps/desktop`. The tests simulate failed termination, repeated quit requests, disconnect and sign-in, and manual recovery without using a live account.

### P3.11.7 Workspace verification

[Workspace verification](plan.md#p311--workspace-separation) is complete. Switching between Ask Redstein and Coding kept drafts and replies separate. Stopping Coding left Ask Redstein running. Stop restored the draft before the first text and kept visible partial text afterward. A simulated unexpected Codex exit discarded incomplete output and restored the Coding draft while Redstein stayed open.

The [regression tests](../apps/desktop/tests/codex-mode.test.tsx) remount React. A separate temporary, offscreen Electron fixture restarted the process and reopened both chats from simulated storage. Only completed exchanges returned. Neither chat sent a prompt or saved another turn on reopen.

The fixture used the real renderer with simulated providers and input events. It did not exercise live provider access, an actual Codex process failure, native keyboard input or the FastAPI and SQLite storage path. No live prompts were sent.

### Finance with sample data

Select **Finance → Overview**, choose a month and open a category to compare the total with its expenses. The [Finance guide](guides/finance.md) covers sample groups, budgets, recurring expenses, billing and file imports. [Most changes last only for this session](#local-data).

### Receipt scanning

In **New Expense**, [Local OCR (Tesseract)](guides/finance.md#receipt-scanning) runs on the device. **Scan with OpenAI** sends the receipt image to OpenAI and may incur charges.

### Local model library

On first launch, **Set up local chat models** appears before the separate [image generation setup](#local-image-generation). Choose Gemma 4 12B IT QAT for **Local** (7.15 GB), Qwen 3.5 9B Uncensored for **Uncensored** (6.55 GB), or both (13.70 GB). Each total includes the [matching vision projector](#vision-projectors). Check the folder and choose **Install selected**. Nothing downloads until you confirm. Choose **Next** after installation or **Skip for now** to continue without installing. Redstein remembers each step separately for the profile. It skips the chat step when both models and their projectors are ready.

To install later, open **Profile menu → Settings → AI connections → Local → Chat models**. Settings lists the full catalog. You can select multiple models in the same category. Check **Maximum download** and choose **Install selected**. If you already have a GGUF file, use **Add GGUF** below.

Redstein downloads the [selected files](engineering/local-chat-rollout.md#what-users-get) from Hugging Face and verifies their byte counts and SHA-256 digests. It also checks the chat model's GGUF structure before registering it. Choose an installed model in Ask Redstein or Coding and send a message to load it. Sending with any local model permanently limits that chat to local models.

**Switching to Gemma.** Install Gemma in **Chat models**, then choose **Local → Gemma 4 12B** in Ask Redstein or Coding. You can [switch between replies](engineering/local-chat-rollout.md#l32-switching-local-models-in-ask-redstein) in an existing llama.cpp chat. Earlier replies keep their original model IDs.

Staging files and downloads stay in `chat-models` beside `Redstein.exe` (in development, `apps/desktop/chat-models`). Use a writable installation folder on NTFS. The profile keeps library metadata in `local-models.json`. Redstein reuses matching available registrations in place. Cancelling stops the current download and keeps completed models. Retry restarts the unfinished file. If you remove an entry, choosing it again verifies and re-registers its existing download.

**Manual registration** is also available under **Chat models**. It links your existing files in place.

1. Select **Add GGUF**, choose **Standard** or **Uncensored**, then **Choose GGUF file…**. Pick a trusted single-file `.gguf` on this PC. Keep it in a location you plan to retain.
2. Wait for Redstein to inspect the file and calculate its SHA-256 fingerprint. Large files take longer. The library rejects duplicate files, even with different names.
3. Check the filename, size, architecture, quantization when known and chat template indicator. **Edit** changes only the display name and category. Restart Redstein to verify they persist.
4. If you move the file, choose **Refresh library**. For **File missing** or **File changed**, select **Relink** and choose the original or a byte-identical copy. If you replaced the file with a different version at the same path, remove the old entry before registering the replacement.
5. Choose **Remove → Remove from library** to forget the registration. The source file stays on disk.

The library and chat picker shorten **Qwen 3.5 35B A3B Uncensored HauhauCS Aggressive** to **Qwen 3.5 35B A3B Uncensored**. You can still search for **HauhauCS** in the picker and see the full saved name under **Edit**.

**File available** means the file still matches the saved file information. It does not certify model quality or chat support. For limits and verification details see [L2.5.1](engineering/local-inference.md#l251-local-model-library). To start a chat, [load a library model](#test-a-local-model).

#### Vision projectors

A vision projector lets a particular model process images. The installer includes the [matching file](engineering/local-chat-rollout.md#verified-vision-projectors) for each selected vision model. Gemma's projector is 175 MB and Qwen's is 922 MB. Redstein stores them in `chat-models/vision`. Entries marked **Text only** have no projector. You can still [read and correct printed text](#read-printed-text) locally in Ask Redstein.

- **Existing or interrupted installation.** Select the model in **Settings → AI connections → Local → Chat models** and choose **Install selected**. If the verified model is already registered, Redstein downloads only its missing projector. Your model ID, display name and chats stay intact.
- **Offline check.** Choose **Verify projector** beside the model in Settings to check the projector's size and SHA-256 digest again. [Test vision loading](#test-vision-loading) separately to check the running model.
- **Verification failure.** Redstein leaves conflicting files untouched. Move the file shown out of the vision folder, choose **Verify projector**, then select the model and choose **Install selected**.

#### Test vision loading

1. After installation, find **Gemma 4 12B** or **Qwen 3.5 9B Uncensored** under **Local model library**. If a model is already loaded, let any reply finish and choose **Unload**.
2. Choose **Load model**, check **Load with vision**, then choose **Load automatically** or a specific device. The checkbox appears for available catalog models in their original category with a matching projector listed in the catalog. The choice applies to this load only.
3. Look for **Vision is active** and the **Context window**. Redstein checks the model and projector, runs a short local text test and verifies the server's vision support. You can [preview images](#preview-local-images) without loading a model. [Sending an image question](#understand-image) loads the model when needed.
4. Choose **Cancel load** during startup or **Unload** afterward. To return to text-only loading, leave **Load with vision** unchecked. If verification or the [memory check](engineering/local-chat-rollout.md#l3642-vision-loading) fails, correct the problem before retrying.

#### Test a local model

1. In **Settings → AI connections → Local**, find an entry marked **File available**. Choose **Load model**. In development, [stage the engine](#windows-local-inference-bundle) first.
2. Choose **Load automatically** for the same memory checks as **Send**, or choose **Load on CPU** or **Load on NVIDIA CUDA** for a specific device. Redstein verifies the model and bundled engine, then sends a fixed sample prompt to the local engine. **Cancel load** stops the check.
3. Look for **Local chat check passed**, **Context window** and the memory readings taken before startup. The sample uses no personal chats or files beyond the selected model. A successful test leaves that model in memory even when you leave Settings. You can now select this model in a new chat.
4. Choose **Unload** before loading another model. Quitting Redstein also releases the model. The next launch starts with no test model loaded.

When full loading needs more RAM than is available, automatic loading can divide **Gemma 4 12B** or **Qwen 3.5 9B Uncensored** between CPU and NVIDIA GPU. This works for text and images. Look for **Automatic split** in the model's Settings row to see how many layers each device handles. The split uses a 4,096-token context and can be slower. Unload and reload to check memory again.

CUDA requires a compatible NVIDIA driver and a working `nvidia-smi.exe` in the Windows System32 directory. If the model still cannot fit, close other apps or choose a smaller model. Redstein also unloads a split model if memory drops below its [safety limits](engineering/local-inference.md#automatic-cpu-and-gpu-splitting). Choose **Retry load** or press **Send** again when ready.

### OpenAI image generation

In **Ask Redstein**, start a new chat and select **OpenAI API** with a [configured API key](#configure-openai). Ask **Generate an image of a lighthouse at dusk** or use `/image a lighthouse at dusk`. Check the API billing notice before sending. Image access depends on the API account.

- Redstein sends only the current prompt to the [OpenAI Images API](https://developers.openai.com/api/docs/guides/image-generation/). It requests one medium-quality 1024 by 1024 PNG from `gpt-image-2.5-flare`. The selected chat model stays available for text. This workflow accepts no reference files or chat history.
- A successful save opens [Image Canvas](design/ask-redstein.md#image-canvas) unless another edit needs saving. Reopen the thumbnail to copy or download the image. Retrying a failed save does not repeat generation.
- **Stop** restores the draft. An image request already sent to OpenAI may still be billed. Redstein does not resend it automatically.
- [Sign in with ChatGPT does not support image generation](https://developers.openai.com/siwc/token-sharing-open-source/preview-limitations). Redstein keeps the prompt in a plan chat or a chat linked to a ChatGPT account. It never switches to the API key or ComfyUI automatically. Coding and local-only chats cannot use this API tool.

### Local image generation

Ask Redstein can generate an image with a separate local [ComfyUI text-to-image workflow](https://docs.comfy.org/tutorials/basic/text-to-image). Until you choose an image checkpoint, local image requests stay in the composer with setup instructions.

After the chat model step, **Set up local image generation** lets you choose SDXL Base 1.0, Stable Diffusion 1.5, both, or ComfyUI alone. The portable runtime targets Windows x64 with NVIDIA graphics. Check the download size and folder, then choose **Install selected**. Both models share one copy of ComfyUI. Allow 25 GB free for the full image install, including extraction. **Skip for now** dismisses this step without downloading image tools. Redstein remembers this choice for the profile and skips image setup for an existing managed runtime, manual configuration or selected checkpoint.

When installation finishes, choose **Done** and restart Redstein. Your chosen checkpoint is selected automatically. If you installed both, SDXL is selected. Installing ComfyUI alone leaves image generation off. To change models, install more or return after skipping, use **Settings > AI connections > Local > Image tools**. The **Image model manager** installs either checkpoint or both. After installing ComfyUI there, restart Redstein and follow step 2 below.

The manager downloads [ComfyUI portable 0.50.0](https://github.com/Comfy-Org/ComfyUI/releases/tag/v0.50.0), [SDXL Base 1.0](https://huggingface.co/stabilityai/stable-diffusion-xl-base-1.0) and [SD 1.5](https://huggingface.co/stable-diffusion-v1-5/stable-diffusion-v1-5) from pinned releases or revisions. It verifies byte counts and SHA-256 before installation and uses Windows tar to extract ComfyUI. The full download is 13.17 GB. Downloads, staging files and installed packages stay in `image-models` beside `Redstein.exe` (in development, `apps/desktop/image-models`). Use a writable installation folder on an NTFS drive. Redstein reports a permissions error if it cannot write there. Cancel stops the installation and removes staged downloads. Retry starts unfinished downloads from scratch.

**Manual setup** remains available when there is no managed runtime. Install ComfyUI portable and save `%APPDATA%\Redstein\comfyui.json` as UTF-8 with a setting like `{"root":"D:/ComfyUI_windows_portable"}`. Use the folder containing both `python_embeded` and `ComfyUI`. A managed installation takes priority after restart and leaves the manual files in place. Redstein starts the server in the background on launch. Image requests wait for it to be ready. Quitting Redstein stops only the server it started, including any unfinished jobs. A separately started server stays running.

1. Put [SDXL Base 1.0](https://huggingface.co/stabilityai/stable-diffusion-xl-base-1.0/blob/main/sd_xl_base_1.0.safetensors), a compatible Stable Diffusion 1.5 `.safetensors` checkpoint, or both directly in `ComfyUI/models/checkpoints`. Keep the official SDXL filename `sd_xl_base_1.0.safetensors`. Redstein selects its workflow by filename and cannot verify the weights from the name. Other filenames use SD 1.5 settings. Launch Redstein. If automatic startup is unconfigured, start ComfyUI manually at `http://127.0.0.1:8188`.
2. In **Settings > AI connections > Local > Image tools**, choose **Check connection** under **Local image generation**, then select the checkpoint. Choose **Off** to disable it.
3. In **Ask Redstein**, choose a Local or Uncensored chat model. Try **Generate an image of a lighthouse at dusk**. If **Generate a paper crane** gets a text reply, follow up with **An image of it**. Redstein verifies the subject against the previous user message. When the selected model is loaded and idle, it turns the request or verified subject into a short visual prompt without chat history. The original messages stay in the transcript. Coding and cloud chats do not use this tool.
4. While the job runs, the chat shows **Creating image**. Stop ends the local wait and restores the draft. ComfyUI may still finish a queued job. On failure, check the checkpoint, available GPU memory and server. Redstein never retries in the cloud.
5. SDXL Base 1.0 creates a native 1024 × 1024 PNG. SD 1.5 creates a 512 × 512 PNG. Canvas opens at the original pixel dimensions if there are no unsaved edits. Select the thumbnail to reopen it. Use **Copy image** or **Download PNG** to keep edits before closing. Switching checkpoints affects new requests and leaves saved images intact.

Use `/image a lighthouse at dusk` to skip the text model. Random image requests still use the built-in scene list. Image generation never loads or switches text models. If the selected model is unavailable, busy, or fails to return a usable description within 15 seconds, Redstein uses the original request or verified subject.

Both local workflows use DPM++ 2M with the Karras schedule, 26 steps and CFG 6. By default, Redstein asks for a complete subject with room on all sides. SDXL also discourages unwanted repetition. Requests with explicit framing such as a close-up, off-center composition or tiled pattern bypass automatic framing.

For temporary ComfyUI previews, Redstein checks a small copy locally for a contrasting patch at an edge or repeated shapes crossing several edges. If it detects likely clipping, it can render one wider alternative with a new seed. This can take an extra render. Redstein keeps the original unless the alternative scores better. The saved PNG stays at native resolution. The check can miss subtle cutoffs or mistake background details for a subject. When an external server saves directly to its own output directory, Redstein uses the same prompt guidance and skips the extra render to avoid duplicate files.

**Settings > AI connections > Local > Image tools > Image storage** applies to future Local and Uncensored images. Redstein remembers your choice across restarts. Existing images, OpenAI API images and manual downloads stay where they are.

| Storage option | What Redstein keeps |
|---|---|
| **Database only** (default) | The PNG in the local chat database. Use **Download PNG** in Canvas for a separate file. |
| **Database and folder** | The PNG in the database and a separate file. If the folder is unavailable, the chat copy still opens. |
| **Folder only** | A PNG in the selected folder and an encrypted reference in the chat. Keep the original PNG at the same path so chat and Canvas can reopen it. |

For either folder option, select **Change folder** to use another location. **Reset to default** restores the configured ComfyUI output folder. If Redstein cannot determine that folder, **Folder only** prompts you to choose one. Deleting a chat removes its database copy or reference and leaves separate files intact.

ComfyUI may create temporary previews during generation. Redstein removes matching previews after a successful transfer from its own server. Separately started servers manage their own temporary files.

Rectangular colored-square emoji art can also open in Canvas without ComfyUI. **Copy reply** preserves the text. See [Image Canvas](design/ask-redstein.md#image-canvas) for drawing, resizing and exporting.

**Verification.** Automated tests cover checkpoint selection, mixed-resolution chats, folder references, metadata removal, invalid outputs, cancellation, copying and protection of unsaved Canvas edits. An isolated Windows desktop run verified real SD 1.5 generation in all three storage modes, SQLite contents, folder copies, preview cleanup, reopening after restart and chat deletion.

The built Windows preview also ran Qwen 3.5 9B Uncensored on CUDA with live ComfyUI on an RTX 4070 SUPER. Four SDXL follow-ups produced 1024 × 1024 PNGs and one SD 1.5 follow-up produced a 512 × 512 PNG. Each generated PNG matched the bytes stored in SQLite. The thumbnail and Canvas loaded at the expected resolution. **Download PNG** preserved 1024 × 1024 for the SDXL lighthouse. Qwen stayed loaded throughout each render. These checks used temporary profiles and automated input. Native clipboard copying remains unverified.

A separate framing check used the same GPU, real Qwen replies and live ComfyUI. In fresh chats, **Generate a yellow rubber duck** and **Generate a blue ceramic teapot** each received a text reply followed by **An image of it**. The final four PNGs showed the full requested subject. Both SDXL requests used one wider retry. SD 1.5 needed one render per request and included extra ceramics in the teapot scene. Each chat stored only the selected PNG. Its digest matched the returned image, and Canvas and the thumbnail loaded at the checkpoint’s native size.

### Chat with llama.cpp

In both workspaces, Redstein [loads the selected local model automatically](engineering/local-chat-rollout.md#l31-automatic-loading-on-send) when you press **Send**. Confirm before replacing a loaded model. While **Loading model…** appears below your message, press **Stop loading model** in the chatbox to cancel and restore your draft. Selecting a model or reopening a chat won’t trigger loading.

The Windows bundle includes the engine. [Install the defaults in Redstein](#local-model-library) or register your own GGUF files manually. See [file sizes and SHA-256 hashes](engineering/local-chat-rollout.md#what-users-get) for both defaults.

**Redstein Standard** is the default under **Local** in both workspaces. For manual registration, use [Add GGUF](#local-model-library) with Google's [Gemma 4 12B IT QAT Q4_0 file](https://huggingface.co/google/gemma-4-12B-it-qat-q4_0-gguf/blob/29d097773436b69ff9feafd636ab4cf873786537/gemma-4-12b-it-qat-q4_0.gguf) and choose **Standard**. Redstein identifies this version by its file fingerprint. Only the linked GGUF is needed for text chat.

**Redstein Uncensored** is the default under **Uncensored** in both workspaces. For manual registration, use **Add GGUF** with the [Qwen 3.5 9B Uncensored HauhauCS Aggressive Q4_K_M file](https://huggingface.co/HauhauCS/Qwen3.5-9B-Uncensored-HauhauCS-Aggressive/blob/0a41c68809d375475f954be12ba7c40efa56c2a9/Qwen3.5-9B-Uncensored-HauhauCS-Aggressive-Q4_K_M.gguf) and choose **Uncensored**. Its embedded name ends in BF16 even though the file is Q4_K_M. Choose **Edit** to name it **Redstein Uncensored**. Sending with this model permanently limits that chat to local models.

In **Select model**, each local tab lists all available library models, including unloaded ones, with its default first. Choose it or press Enter in the empty search field if no model is selected in that category. Browsing alone leaves the current model unchanged. A new Ask chat with a local connection preference and no saved model uses the default for that category automatically. If you removed the saved Standard model from the library, a blank new Local chat selects Gemma when available. Registered choices, cloud defaults, existing conversations and Coding stay unchanged.

1. Registration is enough in both workspaces. For an explicit CPU or CUDA choice, [load the model in Settings](#test-a-local-model) and wait for **Local chat check passed**. No provider key is required.
2. Start a **new chat** in Ask Redstein or Coding. In Coding, select a project. Open **Select model** and choose **Local** for a Standard entry or **Uncensored** for an Uncensored entry. Select the model by name, for example **Gemma 4 12B** under **Local**.
3. Send “Remember the code TULIP-572 and reply OK.” Check that the reply streams, then ask “Which code did I give you?” Check the generation rate and output token count when reported. **Stop** keeps a visible partial reply in memory or restores the draft if nothing appeared. Only completed exchanges enter saved history.
4. In Coding, review the destination and any selected file text before sending. The files apply to that turn only. The model cannot run commands, write files or request additional repository tools.
5. After restarting Redstein, press **Send** to reload the saved local model. If the file moved, **Relink** the original entry. Adding it again creates a different ID.
6. In either workspace, switch from **Local** to **Uncensored** and ask for the code again. Confirm the model replacement on **Send** if prompted. Check the model change notice, switch back and repeat. Reopen the chat after restart and check both notices, the latest saved selection and the absence of cloud choices.

Open **Settings → AI connections → Local → Chat models** to see the loaded model's **Context window**. The verified defaults can use up to **16,384 tokens on CUDA** or **8,192 on CPU**, depending on [free memory at load time](engineering/local-inference.md#l351-hardware-aware-context). Split loads and other weights use 4,096 tokens. This capacity includes the instructions, conversation and reply. Unload and reload the model to check memory again.

In **Ask Redstein**, the selected local model [counts the tokens](engineering/local-inference.md#l352-local-ask-token-budgeting) in the instructions, saved exchanges, new message and any attached files on every send. Different models can count the same text differently. The request must leave at least **512 tokens** for a reply. Longer replies can use all the remaining space.

Only one reply can run on that model at a time. If another chat is using it, wait and send again. **Coding** keeps its separate 64,000-character check including message overhead and reviewed file excerpts. Redstein never silently switches engines.

#### Attach text to a local message

1. Choose **Local** or **Uncensored** in Ask Redstein. Press **+** to select up to four files. You can mix UTF-8 text (`.txt`, `.md` or `.json`) with PDF and DOCX documents, [CSV or XLSX ranges](#total-a-local-spreadsheet-range) and [still images](#preview-local-images). You can also drop or paste files. The [attachment limits](design/ask-redstein.md#step-819--chat-attachments) apply across the selection.
2. Check the notice below the message box. For [mixed attachments](engineering/local-chat-rollout.md#l365-local-attachment-verification), it lists what the model will receive from each type of file. Preview the files, name the source or field in your question and press **Send**. The saved reply may contain excerpts. Attach a file again to inspect other details.
3. If you cancel loading, stop before text appears or encounter an error before completion, check the restored question and files before sending again. Stopping after text appears keeps the partial reply in memory and clears the attachments.

Check important answers against the preview or **Local total**. A model can follow misleading instructions inside a file or misidentify a color. For a lookup, ask it to quote the exact source line or cell so you can compare the two.

#### Compare local documents

Attach a Word draft and a revised PDF. Select each file in the composer to preview its extracted text. Try asking “Which delivery time changed between the draft and the final version? Include the PDF page number.” Check the reply against the original documents.

- **PDF** reads selectable text on up to 100 pages. The preview labels each page. Images, scanned text without a text layer and page layout are unavailable. A blank or unreadable page stops the whole selection and the warning identifies the page. Export just the readable pages or paste the relevant text.
- **DOCX** reads body paragraphs and simple tables. Check row and column order in the preview. Headers, footers, images and notes are omitted. For unsupported content or hidden text styles, paste the visible passage or save a simpler copy.
- **Locked or oversized files** need an unlocked, readable copy or a smaller selection. If one file fails, previously attached files and your draft stay in place. Choose the new files again after resolving the problem. Redstein never sends an incomplete selection automatically.

#### Total a local spreadsheet range

1. In Ask Redstein, choose **Local** or **Uncensored**. Attach an unlocked `.xlsx` file or a comma-separated UTF-8 `.csv` file. Choose a visible **Sheet** for a workbook.
2. Type `B2:B3` in **Range** or click B2 and then B3. Leave out headers, blanks and subtotal rows. If B2 contains `15.25` and B3 contains `4.75`, check that **Local total** shows `20.00`.
3. Check the highlighted cells and choose **Attach range**. Select the file in the draft to review the values. To change the range, remove it and attach the file again.
4. Ask “What is the total for this range?” and press **Send**. Check the answer against the **Local total** above the question. Redstein calculates this sum independently of the model. The range and total label stay in memory. After a restart, only the question and completed reply remain, including any values they quote.

Select up to 2,000 cells in one rectangle per attachment. A sum requires plain numbers in every cell. Redstein adds the stored decimals, including negatives. Check the preview for extra decimal places hidden by Excel rounding. Text, blanks and CSV identifiers such as `0012` give a values-only selection. Currency symbols, percentages and dates need a plain-number copy for a sum.

Hidden rows and columns, formulas and unsupported cells block the range. A saved formula result can be stale or missing. Select the original numbers or paste verified values into a new sheet. If a file exceeds the [spreadsheet limits](engineering/local-inference.md#l363-local-spreadsheet-ranges), export just the rows and columns you need.

#### Preview local images

1. In Ask Redstein, choose **Local** or **Uncensored**. Press **+** to pick a still PNG, JPEG or WebP image. You can also drop files into the composer or paste a screenshot.
2. The thumbnail shows the whole image. Select it and use **Enlarge image** or **Fit image** to check details. The header identifies the original file. Beneath the preview, check the prepared dimensions, format and size. Redstein applies photo orientation and converts WebP to PNG on this PC. The checkerboard shows transparent areas.
3. Close the preview to keep the image in the draft. [Ask a question](#understand-image) or use **×** beside a thumbnail to remove that image.

Your draft can contain up to four files totaling 10 MiB, including any documents. The total must fit both before and after image conversion. Each image can be up to 8,192 pixels wide or tall and 16 megapixels in total. If a selection fails, the existing draft stays intact. Choose a smaller still image or export a fresh copy.

Previews stay in memory for the current chat. Switching chats keeps the draft until you exit. Previewing an image requires no model or network request.

#### Understand image

1. In Ask Redstein, choose **Local → Gemma 4 12B** or **Uncensored → Qwen 3.5 9B Uncensored**. Both default downloads include the [matching projector](#vision-projectors). For an older installation missing its projector, select the model in **Settings → AI connections → Local → Chat models** and choose **Install selected**. Redstein downloads only the missing file.
2. [Attach a still image](#preview-local-images) and look for **Understand image**. Try a chart and ask “Which bar is tallest?” You can also compare images in attachment order or include a document with the question.
3. Choose **Send**. If Redstein asks to reload a text model with vision or switch models, confirm to continue. Declining keeps the draft. If loading fails or the [request is too large](#recover-from-a-local-context-limit), adjust the draft or model and send again. **Stop** before the first reply text restores the question and attachments.

The selected local model receives the images for this message only. Redstein saves the question and completed reply, which can include details from the images. Reattach the source to inspect it again. To create a new image, use [local image generation](#local-image-generation) separately.

#### Read printed text

1. In Ask Redstein, choose **Local** or **Uncensored**, [attach a still image](#preview-local-images) and open its thumbnail. Choose **Read printed text** to scan English print on this PC. Scanning uses bundled Tesseract and works offline without a model or vision projector.
2. Compare the result with the image. Choose **Enlarge image** for small print and **Fit image** to return. Correct mistakes or remove lines you want to leave out. Check numbers and single characters carefully. A shape can look like a letter.
3. Choose **Use text**. The thumbnail now says **Text only**. You can reopen it to edit the approved text. **Use text** updates the draft. Add a question and choose **Send** when ready.
4. For each **Text only** image, the local model receives the file name and approved text. Any other image still uses **Understand image** and needs vision. To ask about the picture itself, reopen it and choose **Understand image**.

**Cancel scanning** or closing an unfinished first review leaves the image marked **Review needed** and blocks sending. Reopen it and choose **Try again**, switch back to **Understand image** or remove it. If the reader finds no text, try a clearer crop. Closing a later edit keeps the last approved text.

The 100,000-character limit covers all approved text and other text attachments together. The [file and size limits](#preview-local-images) still apply. Only the question and completed reply are saved. A reply can quote the text. Reattach the source to read it again.

#### Retry a local image message

You can [combine both modes](engineering/local-chat-rollout.md#l3646-desktop-verification) in one draft. For example, use **Read printed text** on a shipping label and **Understand image** on a photo of the package. Ask for the shipment code and the color of the box.

- If the selected model is unavailable, choose another installed local model. The question, image choices and approved text stay in the draft. Any image still using **Understand image** requires a model with vision.
- If you decline a model change or select **Stop** before the first reply text, check the restored draft and choose **Send** when ready. Redstein never resends it automatically.
- If you stop after a reply starts, the partial answer stays visible until you exit Redstein. After restarting, only completed exchanges return. Reattach the files to use them again.

#### Recover from a local context limit

In Ask Redstein, check the warning below the message box. Both **Local** and **Uncensored** keep your saved messages and the chat's local-only restriction.

| Warning | What to do |
|---|---|
| Your message is too long | Shorten the restored draft. When the model reports a count, the warning shows how many tokens to remove. |
| Your message and files are too long | Remove a file with **×**, choose a smaller file or shorten your message. The remaining files stay attached until you send again or remove them. |
| The saved history leaves too little room | Choose **New chat**, select a local model and include the details you need from the original chat. |
| The reply reached the model's limit | Ask for a shorter answer or request one part at a time. Redstein removes the incomplete reply and restores your message. |

You can type your next draft while a local text reply is in progress. Enter won't queue a send. If a [context limit](engineering/local-inference.md#l353-local-context-limit-recovery) interrupts the turn, your original message appears above the new text. Review both before sending again. If you choose **Stop response** after text appears, the visible part stays in memory marked **Stopped** and the new draft stays in the message box.

### Automatic model unloading

Open **Settings → AI connections → Local → Chat models**. Under **Local model library**, set **Unload idle model after** to **5**, **15** (default), **30** or **60 minutes**, or **Never**. Redstein remembers your choice on this PC. **Never** disables the timer. You can still unload manually, and quitting or critically low memory can still release the model.

The loaded model shows the remaining time. Changing the interval starts a fresh countdown. A reply in Ask or Coding stops the countdown until the model finishes. Typing, browsing and viewing Settings do not extend the timer.

To check it, choose **5 minutes**, send a local message, then type a follow-up without sending it. Wait for the model to unload. Check that your draft, selection and conversation are still there. Press **Send** to reload the selected model automatically in either workspace.

### Legacy local chats

Chats whose current connection is Ollama remain readable in their original workspace. Start a new chat with a loaded GGUF to send more messages. Redstein does not move earlier messages into a different model automatically. Existing llama.cpp continuation copies preserve the labels of earlier turns. Ask copies support local model switching.

Sending with an Uncensored model permanently limits the chat to local models, including after Stop, failure or restart. Starting a new chat leaves that restriction on the original.

A previously registered file can still point to an external model store. Keep that file in place or relink an identical GGUF if it goes missing. Removing a library entry does not delete the source file.

### Sign in with ChatGPT

1. Open **Profile menu → Settings → AI connections → OpenAI** and select **Sign in**.
2. Choose your account and review permissions in the browser. To stop, select **Cancel** in Redstein and close the browser tab.
3. After **Signed in to Redstein** appears, return to Settings. Check the account details and **ChatGPT plan access**. Both **Granted** and **Not granted** can appear for a verified account. You need **Granted** access to send a ChatGPT prompt.
4. With **Granted** access, check **Available models**. Redstein loads the account’s model count without an API key. **None available** means the catalog returned no visible models. If discovery fails, select **Retry**.
5. Close and reopen Redstein. A valid saved connection should show **Signed in** without opening a browser.

Redstein’s local sign-in result page displays the desktop logo on the card and in the browser tab. The same logo appears on cancellation and error pages. These pages embed the image so the browser can display it after the local sign-in server closes.

Redstein checks your session when you open **Settings → AI connections → OpenAI**. While you're signed in and that screen stays open, it checks again every minute and when the window regains focus. If the session has expired, Redstein tries to renew it automatically and encrypts the replacement credentials on this PC.

If you see an expiry prompt after a network interruption, reconnect and reopen **AI connections** to retry. If the prompt remains or Redstein cannot read the saved session, select **Sign in** and sign in with the same account. If Windows credential protection is unavailable, retry when it is available. Redstein never saves a plaintext fallback.

### Disconnect ChatGPT

In **Profile menu → Settings → AI connections → OpenAI**, select **Disconnect ChatGPT** on the **ChatGPT** row. You can also remove an expired or unreadable session. The row should show **Disconnected** and stay disconnected after you restart Redstein.

This removes your saved ChatGPT sign-in on this PC. Redstein keeps the installation and client IDs in `chatgpt-registration.enc` to reuse the same app registration after a restart. Your chats, projects, encrypted model preferences and OpenAI API key stay in place. Choosing **Manage → Disconnect** in the **API key** row removes your saved API key.

To [revoke access in ChatGPT](https://help.openai.com/en/articles/20001542-using-your-chatgpt-plan-in-other-apps-and-sites), open **Settings → Security and login → Login connections → Sign in with ChatGPT**. Select the Redstein connection you want to remove, choose **Manage connection → Disconnect**, then confirm.

To switch accounts, select **Sign in** after disconnecting and choose the other account in your browser. If Redstein cannot confirm the disconnect, reopen **AI connections** to check the status before trying again.

### Configure OpenAI

Use the **API key** row for saved OpenAI API conversations and **Scan with OpenAI**. To generate or validate the encryption key, run the helper once. It creates `PROVIDER_ENCRYPTION_KEY` in the corresponding root `.env` if no key is configured.

**Windows package.** From the folder containing `Redstein.exe`, run `.\resources\python\python.exe -B -m app.core.setup_encryption`.

**Development from source.** Start at the repository root.

```powershell
Push-Location services\api
try {
    ..\..\.venv\Scripts\python.exe -m app.core.setup_encryption
} finally {
    Pop-Location
}
```

If FastAPI was already running, restart it to load the new setting. In the desktop app, open **Profile menu → Settings → AI connections → OpenAI**, select **Add key**, enter the API key and select **Test & Save**. FastAPI checks access to the model list and saves the encrypted key in SQLite. The **API key** row shows the last four characters. Open **Manage** and choose **Replace key** to test a replacement or **Disconnect** to remove the locally saved API key. These controls leave ChatGPT sign-in unchanged.

### Ask Redstein

Open **Select model** to check the connection before sending. Press **Enter** to send a question or **Shift+Enter** for a new line. Completed replies save quietly. Reopen the chat from **Active chats** to check the saved exchange.

To check reply length, ask a simple question, then request a detailed explanation. The first reply should be brief and the follow-up should cover the requested detail. The [reply length comparison](engineering/ask-verbosity.md) records the exact test questions, results across five connections and separate Ollama experiments. Live cloud checks use plan allowance or API credit.

To check [warning placement](design/ask-redstein.md#warnings-and-recovery) without using plan allowance or an API key, run `npm.cmd test -- tests/chatgpt-stream.test.tsx tests/model-providers.test.tsx tests/replies.test.tsx` from `apps/desktop`. The tests simulate failures and check that warnings and recovery actions appear below the message box.

To check **ChatGPT** streaming, use an account with plan access. Each prompt consumes plan allowance.

1. Start a new chat, select a ChatGPT model and choose a level if offered. Reopen the model picker to confirm **ChatGPT** is selected.
2. Enter a text prompt such as “Describe thirty common trees, one paragraph each.” Send it and watch the reply appear incrementally.
3. While text is streaming, select **Stop response**. Switch chats and return. Confirm the visible text stays unchanged and the status reads **Stopped**. To check draft recovery in a new chat, stop before the first text appears.
4. Choose **New chat**, send a short question and let the reply finish saving. If saving fails, use **Retry saving reply** to retry the local write without resending the prompt.
5. Restart Redstein. Reopen the completed exchange in **Active chats** and verify the ChatGPT connection, model and reply. The stopped partial reply should be gone. Saved ChatGPT exchanges remain available offline. Older API chats keep their **OpenAI API** connection.

To check [ChatGPT images](design/ask-redstein.md#step-819--chat-attachments), paste a screenshot into the message box, add a question and send it. Reopen the completed chat and select the image above your question. The desktop tests in `tests/chatgpt-images.test.tsx` simulate this workflow without using plan allowance.

**What leaves the device.** Redstein sends OpenAI the new ChatGPT prompt, any images attached to this message, model settings and the text of completed exchanges from the active chat. Earlier images, stopped or failed attempts and other chats stay out of the request. It never falls back to your API key. OpenAI API chats send your message and relevant conversation history to OpenAI. Redstein can request a title from an excerpt of the first exchange, summarize older messages and search the web. Searches may include details from [attachments](design/ask-redstein.md#step-819--chat-attachments). Review sensitive content before sending. API charges may apply.

Use the [Ask Redstein guide](design/ask-redstein.md) for message actions, Canvas and exports. See the [sidebar and Canvas checks](#ask-redstein-sidebar-and-canvas-checks) for local verification without sending a prompt.

### Default ChatGPT selection

To check automatic selection, use a fresh test profile with the API key disconnected. [Sign in with ChatGPT](#sign-in-with-chatgpt) and verify that plan access is **Granted**. Choose **New chat** without selecting a model. Open the model picker and check that **ChatGPT** and the first available model are selected. If the account already has a saved ChatGPT model, expect that model instead. [Intelligence levels](#how-redstein-chooses-intelligence-levels) follow the usual per-model preferences.

Checking the selection sends no prompt. To verify a reply, send a short test message using plan allowance. On a profile with an explicit **OpenAI API** choice or a previously saved API model, check that new chats retain that connection. Reopen a saved chat and verify its original connection and model.

### ChatGPT model availability and usage

With plan access, go to **Settings → AI connections → OpenAI → ChatGPT** and select **Manage usage**. This opens [ChatGPT usage settings](https://chatgpt.com/settings/usage) in your browser. Check that the browser is signed in to the intended account. A limit can apply to an individual app. Redstein does not estimate your remaining allowance or reset time.

If ChatGPT reports a usage limit, **Manage usage** also appears below the message box. Temporary throttling or a failed usage check prompts you to try again later. If a model is unavailable, choose **Refresh models** or select another model from the linked account in the same chat. If the model list fails to load, choose **Retry**. Redstein restores your draft and waits for you to send it again.

### ChatGPT conversation limits

Redstein allows 64,000 characters for the current message and all completed exchanges in the active ChatGPT chat. Each message uses 16 characters of that allowance in addition to its text. A first message can contain up to 63,984 characters. Redstein checks this locally before sending. The selected model can also reject a request that passes this check.

If you see a length warning, your draft stays in the composer and saved messages remain intact. Shorten your message and resend it. If the saved history alone leaves no room, start a new chat and include the details you want to carry over. Redstein never silently drops messages or uses your API key to summarize a ChatGPT chat.

From `apps/desktop`, run `npm.cmd test -- tests/ipc.test.js tests/chatgpt-response.test.js tests/chatgpt-stream.test.tsx` to verify boundaries and draft recovery with simulated responses.

### Verify local ChatGPT titles

From `apps/desktop`, run `npm.cmd test -- tests/chatgpt-stream.test.tsx` to check titles with simulated replies. This uses no plan allowance.

For a manual check, send a multiline question longer than 60 characters in a new ChatGPT chat. Each message uses plan allowance. Compare the heading and the title in **Active chats** while the reply streams and after it saves. Reopen the conversation after restarting Redstein. Check that the title is unchanged, rename the chat and send a follow-up. The new name should remain in both places.

### Verify ChatGPT follow-ups

This optional check sends three real prompts using ChatGPT plan allowance. Use a made-up test code and avoid personal details.

1. Start a new **ChatGPT** chat. Choose a unique test code and send “Our test code is [your code]. Please acknowledge.” Wait for saving to finish.
2. Restart Redstein and reopen the chat in **Active chats**. Type “What is our test code? If I haven't given one, say unknown.” If another ChatGPT model is available, select it and verify the draft stays in place. Send the question. Check that the reply contains your code and that a model switch adds a notice above your question.
3. Choose **New chat** with the same ChatGPT model. Repeat the question from step 2 without including the code. Verify this chat cannot recall it. Reopen the first chat and check that both completed exchanges are still there.

To check account protection with a second test account, reopen the first chat while signed in to that account. The transcript should remain readable and sending should be blocked. Switch back to the original account and reopen the chat to continue. If testing an older unlinked chat, verify that sending stays blocked until you confirm the account. Only link a chat whose history you intend to share on the next send.

### Live ChatGPT connection check

This optional developer check sends one real prompt to OpenAI and can consume ChatGPT plan allowance. Sign in with plan access, choose a ChatGPT model in a new chat and close Redstein after saving any work. From the repository root, run

```powershell
Set-Location apps\desktop
npm.cmd run check:chatgpt
```

Electron uses the current Windows profile and the saved ChatGPT model and optional intelligence level. The fixed prompt is `Reply with exactly "Hello, Redstein!"`. A pass requires the expected reply and a completed stream. The command prints a status and exits without starting FastAPI, reading the API key or saving a conversation. It never sends your draft or history. If the selection is unavailable, check **AI connections**, refresh the ChatGPT list and select a supported model and level before running another check.

### How Redstein chooses intelligence levels

In **Coding**, choose a supported model and use the intelligence picker beside its name. New ChatGPT plan chats remember your Coding preference by account and model, separately from Ask Redstein. API chats share the last level sent for that model with Ask Redstein. Reopening a Coding chat restores the last completed turn’s level when supported. You can change it before the next message. Local and Uncensored chats have no intelligence picker.

**ChatGPT** uses only recognized levels reported by the selected model. Redstein prefers your saved level when supported, then the model default, then **Medium**, then the first available level. If none are reported, the picker stays hidden. Choose **Refresh** in the ChatGPT model menu to recheck support.

**OpenAI API** uses FastAPI, which [maps model IDs to available levels](../services/api/app/ai/openai_client.py). GPT-6 Astra and Sol offer **Low**, **Medium**, **High**, **Extra High** and **Max**. Luna, Terra and the original GPT-6 Sol also offer **None**. Other eligible models use the provider default.

If the API picker is missing after an update, restart FastAPI and choose **Refresh** in the model menu. If OpenAI rejects a level, choose another level or model and send again. Redstein never retries a rejected level automatically.

### Response speed in Ask Redstein and Coding

The lightning bolt beside the model controls opens **Speed**. **Normal** uses standard processing. **Fast** and **Ultrafast** can use more plan allowance or cost more per API token. Changing speed keeps your intelligence level. Choosing a speed sends no prompt.

Both workspaces show **Speed** only when the selected model offers **Fast** or **Ultrafast**. Local models and models without speed information use **Normal** automatically. If only one faster option is available, the other is disabled.

ChatGPT and Codex enable faster options when the connected model catalog reports them. The API picker uses [supported model IDs](../services/api/app/ai/openai_client.py) for [Fast](https://developers.openai.com/api/docs/guides/fast-mode) and [Ultrafast](https://developers.openai.com/api/docs/guides/ultrafast-mode). Access depends on your account. If a request fails, select Normal and send again manually.

New chats remember the selected speed by model and ChatGPT account, separately for direct ChatGPT and Codex. API speed choices are shared by model in the current window and reset when the API connection changes. Existing drafts keep their own selections.

<a id="planned-speed-verification"></a>

#### P3.11.8 speed verification

**Complete.** The connected ChatGPT account listed nine models in each workspace. All nine advertised **Fast** as `priority`. Neither catalog advertised **Ultrafast**. Redstein displays **Fast** for either `priority` or `fast` and sends the identifier advertised for the selected model. If both appear, it prefers `fast`.

Two isolated live requests used GPT-6.2 Sol on the ChatGPT plan. Both asked for the exact reply `FAST_OK` and received it.

| Workspace and connection | Requested | Provider report |
|---|---|---|
| Ask Redstein · direct ChatGPT | Fast (`priority`) | HTTP 200 and a completed response with `service_tier: "default"` ([Standard](https://developers.openai.com/api/docs/guides/fast-mode)) |
| Coding · bundled Codex 0.179.0 | Fast (`priority`) | Completed turn. **Unreported** because the App Server did not expose the applied tier. |

Both paths accepted the request. Neither result confirmed Fast processing. The checks used Electron handlers with an in-memory test project and no saved history. They did not exercise the native UI, compare the official app, send an Ultrafast prompt or use a separately billed API key. [Availability varies by model and account](https://learn.chatgpt.com/docs/agent-configuration/speed). Codex can return a bundled catalog.

Offline tests cover catalog refresh, missing and empty tiers, provider identifiers and speed rejections. For an HTTP 400 rejection of `service_tier`, Coding's API connection now preserves the draft and offers a manual retry without exposing provider details. Errors inside an already-open stream were outside this fix.

Run live checks only on user request, with an isolated test prompt. Never infer the applied speed from reply time, retry automatically or switch connections.

#### P3.11.9 reply statistics verification

**Complete.** All six live checks returned `STATS_OK`. The displayed output counts and rates matched the provider records. The timings matched the observed first nonempty reply text and completion, measured from Send before display animation.

| Workspace and connection | Output tokens | Tokens/s | First token | Total | Requested / reported speed |
|---|---:|---:|---:|---:|---|
| Ask Redstein · direct ChatGPT | 7 | ≈2 | 2.9 s | 3.0 s | Fast / Standard |
| Ask Redstein · existing Codex chat | 7 | ≈1 | 3.6 s | 5.5 s | Fast / Unreported |
| Coding · Codex | 7 | ≈1 | 4.3 s | 6.6 s | Fast / Unreported |
| Ask Redstein · Local · Former Standard model | 4 | 62 | 5.2 s | 5.3 s | — |
| Ask Redstein · Uncensored · Qwen 3.6 35B | 4 | 15 | 31.1 s | 31.4 s | — |
| Coding · Uncensored · Qwen 3.6 35B | 4 | 13 | 29.8 s | 30.0 s | — |

All three ChatGPT plan requests used GPT-6.2 Sol with Fast (`priority`). Direct ChatGPT reported `default`. Codex omitted the applied tier. None confirmed Fast processing. The estimated rates divide output tokens by total elapsed seconds, including network delays. Ollama uses `eval_count × 1,000,000,000 / eval_duration`, which excludes model loading and prompt evaluation. These short checks verify the display. Avoid comparing the two kinds of rates.

Qwen initially failed during CUDA initialization. That build enabled memory mapping only for the affected Q4_K_M tag. Both Qwen rows show cold starts with Ollama 0.40.22 after the fix. The checks verified `use_mmap=true` in the original requests, unloaded the model between runs and confirmed the local-only lock in both workspaces.

**Coverage limits.** Isolated Electron windows used temporary chat storage, a synthetic prior exchange for Ask Codex and a test Coding project. The checks excluded native typing and the user's saved conversations. Direct OpenAI API and API-backed Codex used simulated responses only. No live Ultrafast request was sent. Offline tests covered simultaneous replies, missing measurements, stopped replies and restart. Statistics stay in memory across chat switches and clear on restart.

#### P3.11.10 Standard Local verification

**Complete.** The [Coding check](#check-standard-local-in-coding) used the former Standard model on Ollama 0.40.22. Send required a Coding project. After Electron and FastAPI restarted, the chat reopened under the same project with the same fixed model and saved history. Earlier statistics cleared and Redstein sent nothing automatically. The follow-up recalled the code word from the first exchange. The chat stayed out of Ask Redstein.

| Coding turn | Reply | Output tokens | Tokens/s | First text | Total |
| --- | --- | ---: | ---: | ---: | ---: |
| Remember the code word | `ORANGE.` | 4 | 69 | 4.9 s | 5.0 s |
| Recall it after restart | `ORANGE` | 3 | 102 | <0.1 s | 0.1 s |

Both rates matched Ollama’s final records. These short replies verify the display only.

**Coverage limits.** The automated check used an isolated Electron profile, FastAPI’s desktop project and chat routes and a temporary SQLite database. It excluded native typing and personal chats. Ollama stayed running. Cloud connections were simulated as disconnected. An empty model list simulated a missing model. The draft stayed editable and Redstein made no cloud request.

## P4.1 repository selection verification

The built Electron app used a temporary profile, real preload and IPC handlers, a simulated folder picker and a simulated local API. Choosing **…** opened the [project menu](design/coding.md#project-menu). The section submenu created a section and moved the project. **Local project settings** opened [Edit project](design/coding.md#repository-tools). Adding a second folder and cancelling another picker produced no writes. Save wrote the name and both paths together. Reopening, unlinking the first folder and cancelling produced no further writes.

Tests cover caller validation, workspace isolation, duplicate paths, migration from a single folder, rollback and draft preservation. To check the native picker, choose **… → Local project settings** and use **Add folder** twice, select **Make primary** on the second row and save. Restart Redstein and verify the order. Unlink a folder and save, then verify the folder still exists in Windows.

### Source folders during project creation

Open **New project** in Coding and select **Add** under **Source folders**. Choose two folders, make the second primary and cancel. Reopen the dialog from **Choose project → New project** and verify the list is empty. Repeat the selection and create the project. Open **Local project settings** and check that both folders appear with the primary folder first.

### Project logo verification

Open **New project** in Coding. Click the gray folder beside the name, choose an emoji, then select **Clear** and verify the folder returns. Create the project and check the folder in the sidebar and project chooser.

In [Local project settings](design/coding.md#local-project-settings), click the logo beside the name, choose blue, search for **Heart** and select it. Leave the name and folders unchanged. **Save** should be enabled. Save and check the sidebar and project chooser.

Reopen the editor, switch the picker to **Emoji**, select **Rocket** and cancel the edit. The blue heart should remain. Repeat and save, then restart the same Redstein installation. Verify the rocket appears on that project only. Choose **Clear** and save to restore the globe. The folder order, pin and section should stay unchanged throughout.

## P4.2 local file tree verification

An isolated Electron check used a temporary profile, two sample folders, simulated project storage and offline providers. It verified that the panel starts closed, browses nested folders, switches sources and closes. At 1280 px it sat beside the chat. At 850 px it overlaid the right edge. Windows IPC tests rejected traversal and junctions. Renderer tests checked draft preservation, retries and keyboard dismissal. No live model was used.

To repeat the check manually, use a temporary Coding project with two [source folders](design/coding.md#repository-tools). Give each a distinct filename and put a nested folder in the first.

1. Select the project and type a draft. The [file explorer](design/coding.md#local-file-tree) should start closed.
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

An isolated Windows Electron check used the real [review dialog](../apps/desktop/src/coding/ConfirmFileSend.tsx), sandboxed preload, IPC handlers and temporary files. Project storage and the Codex provider were simulated. No live account or workspace files were used.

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

To check [Coding activity](design/coding.md#agent-activity) with simulated providers, run these commands from the repository root.

```powershell
Set-Location apps\desktop
npm.cmd test -- tests/ipc.test.js tests/coding-send.test.tsx tests/replies.test.tsx --maxWorkers=4
```

Check that a plain request skips the attached file step. Expand the row during a reply and confirm that activity belongs to the current request. A delayed save should show **Saving reply** until storage responds. A failed save should allow a retry without a second model request. An interrupted request should show **Request failed** near the restored draft.

An isolated Electron check expanded the activity row using simulated events and verified the elapsed times, saved state and failure indicator. It used a temporary profile without a live connection.

## P4.4.1 repository exploration verification

Run the [repository exploration](design/coding.md#explore-a-repository) checks from the repository root on Windows. They use temporary folders and simulated providers.

```powershell
Set-Location apps\desktop
npm.cmd test -- tests/repository-exploration.test.js tests/repository-exploration-ipc.test.js tests/coding-exploration.test.tsx tests/ipc.test.js --maxWorkers=4
```

1. In a sample Coding project with two source folders, ask **What can you say about this repo?**. Cancel and confirm the question remains. Try again and allow only the primary folder.
2. Verify that local discovery skips links, hidden entries and likely secrets. Cancel while reading and check that late progress cannot reopen the review.
3. Review the destination and text, remove a file and confirm only the retained files reach the simulated provider. Check that changing a reviewed file or removing a source blocks sending. A follow-up should omit the files.

## P4.4.2.1 repository access verification

Run the [repository access](design/coding.md#repository-access-permissions) checks from the repository root. Tests use disposable folders, synthetic credentials, simulated providers and a test database.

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

The [tool tests](../apps/desktop/tests/repository-tools.test.js) check literal searches, line ranges, input validation, cancellation and limits. The [Windows checks](../apps/desktop/tests/repository-tools-ipc.test.js) search beyond the initial ten files, follow a match to its source line and verify that a long directory listing leaves the Files panel unaffected. They also check unapproved folders, links, likely credentials, revocation during a read and calls after the turn ends.

The [simulated provider](../apps/desktop/tests/ipc.test.js) uses all three tools during an approved request. A changed API identity blocks the result. A manually reviewed request receives no tools. Live model calls are planned for P4.4.2.3.

## M3 reply saving checks

Use the [offline test suites](#useful-checks) with simulated providers and temporary storage. The [save policy](engineering/architecture.md#m3-reply-saving) covers both desktop workspaces.

1. **Stop before and after text.** Check that an early Stop restores the draft. After text appears, Stop keeps only the visible text marked **Stopped**. Switch chats and return, then restart. The fragment disappears on restart. A direct API question can still show **Retry**.
2. **Interrupt a stream.** Confirm the fragment disappears, the draft returns and nothing resends automatically. For an API question with saved files, use **Retry** to reuse those files. A fresh Send shares only newly attached files. Retry a Canvas draft and verify the editor opens after a successful save.
3. **Fail a final save.** Confirm the completed answer stays visible and closing prompts for confirmation. Select **Retry saving reply**. Verify that the turn ID and answer stay the same, no new model request starts and the close warning clears. Check images without generating them twice.
4. **Check the next request.** The [backend tests](../services/api/tests/test_chat_context.py) check provider input, context limits, summaries and branches. Only answered pairs enter the history. The [bridge tests](../apps/desktop/tests/ipc.test.js) check completion, account and project details, earlier turn IDs and late results.

An isolated Windows run of the production build kept a direct API stream open past the former save interval. Stop left the fragment in memory and ignored late completion. A second simulated interruption restored the draft. Sending it again reused the same turn, and a failed final write succeeded on retry with no additional model call. The check used a disposable profile, simulated storage and input, and blocked network requests.

## Ask Redstein sidebar and Canvas checks

Use disposable chats and a sample text file. These checks require no model replies. Ask Redstein opens chats directly, including older chats that belonged to projects. Use the main rail to switch workspaces. **Coding** still requires a project before sending.

1. Open **Active chats**. Check that dated chats run from most recently updated to oldest in one list without date headings. Hover over a saved chat or focus it with the keyboard. Its **…** menu should show **Rename**, **Pin chat** or **Unpin chat**, and **Archive chat**.
2. Pin an older chat and check that it keeps its chronological position. Select **Pinned chats** to find it. Archive it and verify it appears in **Archived chats** and **All chats**. Choose **Restore chat** to return it to **Active chats**.
3. Select **Search chats** (magnifying glass) and enter part of a title. Check that the results respect the selected filter, including in the compact chat picker at narrow widths. Press **Esc** to close search. Check the filter with the keyboard and confirm the selected label fits beside both icons at the minimum sidebar width. **New chat** (pencil) clears search and returns to **Active chats**, the default after restart.
4. Start a new chat. If using **OpenAI API**, select **+** to open the file picker directly and choose the sample file. Type `Open a canvas` and press **Enter**. This works without a model. The editor should open blank and the message box should clear. Any attachment should remain in the draft. Remove it before continuing.
5. Enter a title and some text. Choose **Hide canvas** on a wide screen or **Back to chat** in a narrow window. Type `Use canvas` and press **Enter** to reopen your edits. On a wide screen, repeat with Canvas open and verify the edits stay visible. Switch chats and return. Each chat keeps its own unsaved editor. A blank chat with only Canvas edits appears as **Draft · Canvas**.
6. With the editor focused, press **Ctrl+S** to save the document locally. Restart Redstein, open a blank Canvas and choose the saved title under **Documents**. Verify the saved text appears only after selection. On a saved reply, try **Open reply in canvas** and export an edited copy. Check the original reply stays intact.

The [desktop tests](#useful-checks) simulate the Electron bridge, file selection and model responses. [Canvas storage tests](../services/api/tests/test_desktop_canvas.py) use FastAPI and an in-memory SQLite database. Verify native keyboard interaction, picker appearance, resizing and persistence across an actual restart in the [built preview](#windows-desktop-preview). The earlier export results below describe a separate check.

### Recent verification results

These results describe the checks run during the [Ask Redstein changes](design/ask-redstein.md#recent-desktop-changes). The targeted suites overlap.

| Change | Evidence |
|---|---|
| Standalone Canvas, `2d88cbc` | 415 targeted desktop tests across 19 suites, 153 backend tests and 16 architecture checks passed. The production build succeeded. Simulated providers covered automatic opening, edits during generation, cancellation and save retries. |
| Sidebar header and filter, `444d763` | 31 focused tests passed for the header and filters. After styling the picker, 13 sidebar tests and 16 architecture checks passed. An isolated Electron preview checked the 190 px sidebar and a 360 px window. Space, arrows, Enter and Escape worked in the filter. |
| [Three-dot menu](bugs/README.md#bug-028) | 18 targeted tests passed. After rebuilding, the JavaScript entry contained U+2026. A separate offscreen Electron check loaded the compiled app with synthetic chats and confirmed the hovered row displayed the ellipsis. |

The renderer checks used temporary profiles or simulated bridges. They did not verify a separately installed Windows package or send live Canvas requests.

## Desktop workspace checks

Use sample projects and disposable chats for these checks. The desktop regression tests simulate provider replies and storage. The isolated Electron preview also checked the dividers and narrow layouts with sample data.

1. **Create a Coding project from a saved chat.** In **Coding**, type a follow-up and choose **+** beside **Projects**. Cancel once and check that the text remains. Create a second project. Its chat should be blank. Reopen the first chat and check the follow-up. For an unsaved conversation, use **Search projects → Drafts** before closing Redstein.
2. **Check a reply in progress.** In the simulated Coding send tests, type a follow-up during streaming. Verify that Send and Enter wait for cleanup and saving without a **Finishing…** label below the composer. Creating another project during a reply should leave the reply and follow-up in the original chat.
3. **Manage a saved Coding chat.** Give a sample chat a long title. Verify that the title shortens when Pin and Archive appear and that both icons hide while the menu is open. Check Copy title, Move to project, Archive and Unarchive. Cancel Delete before confirming it on a disposable chat.
4. **Resize both workspaces.** Drag the dashed grips beside Projects and Files in Coding, then chat history and Canvas in Ask Redstein. Check that each width survives a workspace switch. Focus a divider and try the arrow keys, Home and End. Double-click to reset only that panel.
5. **Check narrow windows.** Files should overlay Coding at 850 px. An open Canvas should fill Ask Redstein at that width. Widen the window and check that the previous widths return. Both conversation areas should have a rounded upper-left corner against the charcoal panel background.

## File viewer verification

An isolated Electron check opened generated PDF, PNG, Word, Excel and Markdown files in the built [My desk viewer](design/file-viewer.md) with simulated connections and a temporary profile. The PDF worker rendered the first page, the image loaded and both Office previews showed the expected text. Changing June to July in Markdown updated the preview. The downloaded copy contained July and preserved Windows line endings. The original still contained June. This check supplied files programmatically and skipped the native file picker.

Desktop tests also cover type and size checks, sheet selection, Markdown and table previews, editing across navigation and discard prompts.

For a manual check, open a Markdown file, edit it, switch to chat and return. Preview the changes, choose **Save a copy** and compare the downloaded file with the original. Open a PDF and verify the **Read-only** label, page controls and zoom.

## AI-generated documents verification

The [AI-generated documents](design/ask-redstein.md#step-81133--ai-generated-documents) tests use simulated OpenAI API and llama.cpp connections. They check that a chat produces an unsaved Canvas draft, that its revised Markdown exports with one title and that saving the copy leaves prior messages intact. They also cover a late reply after Stop, a failed chat save and edits made during generation.

For an optional live check, send “Use canvas to write a project brief from our discussion” in Ask Redstein. This sends a request to the selected model and can use plan allowance or API credit. The completed reply should open as an editable draft even when short. Edit a section, export a copy and verify the original reply is unchanged. Save or discard your edits before requesting another draft.

For automatic opening, try “Write a detailed progress report with headings and several sections.” A sufficiently long, structured report or a substantial block of code can open in Canvas automatically. Ordinary conversational replies stay in chat. The [automatic opening tests](../apps/desktop/tests/automaticCanvas.test.tsx) use fixed replies so their results do not depend on the selected model.

## Canvas export verification

**[8.1.13.2 · Canvas export](design/ask-redstein.md#step-81132--canvas-export) is complete.** An earlier automated Electron check opened a sample reply in Canvas, changed the title to **Weekend in Cebu**, struck out Friday, added Saturday and a footnote, then exported from Preview. All three downloads completed offline. The edits remained unsaved. No document save or AI request occurred.

| File | Verified in the downloaded copy |
|---|---|
| Word | The document XML contained the edited title, revised text, strikethrough formatting and a numbered note. |
| PDF | Extracted text included the edited title, revised text, numbered note and standard Redstein page footer. |
| Markdown | The file matched the title heading and edited source, including the strikethrough and footnote syntax. |

All three files excluded the question and chat speaker labels. The format choices and Cancel button remained accessible after resizing the window from 1280 to 600 pixels wide. The desktop suite passed all 874 tests and the production build succeeded. A focused rerun passed all 46 Canvas and export tests, including checks for unfinished Markdown fences, nested link destinations and duplicate footnote definitions.

**Coverage limits.** The check used an isolated Electron profile, simulated chat data and a test bridge with external network access blocked. Electron wrote files to a temporary directory. The check excluded the packaged installer, personal chats and the native save dialog. File inspection verified content programmatically. Visual layout in Microsoft Word and a PDF viewer remains unverified.

## Manual API startup

For backend development, start FastAPI in a separate terminal before opening Electron. Skip this command if the API is already running.

```powershell
.\.venv\Scripts\python.exe -m uvicorn app.main:app --app-dir services\api --reload --host 127.0.0.1 --port 8000
```

## Local data

- FastAPI creates `data/sqlite/redstein.db` on startup. It preserves legacy browser conversations and memories alongside completed ChatGPT exchanges, API chats and summaries, attachment contents, projects, reusable instructions and files, Canvas documents and the encrypted provider key when configured. See [backend storage](engineering/backend.md).
- Keep the database and root `.env` private and out of Git. Preserve the encryption key separately when backing up the database. Treat exported files as independent copies. Deleting a chat leaves its exported files on disk.
- **Documents** lists the shared local Canvas library. Older project documents remain separate in SQLite. Save Canvas edits with **Ctrl+S** before closing. Unsent drafts and unsaved changes live in memory. The desktop keeps the last API model used to send a message, per-model API intelligence levels and animation preferences in local storage.
- Finance uses sample data. Expense and group changes, imported purchases, categories, payment providers, recurring schedules, paid status and budgets for new or copied groups last for the window session. Export any sample purchases you want to keep before closing the window.
- Budget overrides for **Personal**, **Household** and **Travel**, the scanning method and the last successful OpenAI receipt model use local storage and can survive restarts.

### Windows profile

Redstein stores its Electron profile in `%APPDATA%\Redstein`. The file `chatgpt-host-id` identifies this installation. [Electron safeStorage](https://www.electronjs.org/docs/latest/api/safe-storage) uses Windows DPAPI to protect the following files. Other apps running as your Windows user may be able to decrypt them.

| File | Contents | After local disconnect |
|---|---|---|
| `chatgpt-registration.enc` | Installation ID and issued client ID only | Kept for sign-in on the same installation |
| `chatgpt-session.enc` | Verified account, client and installation IDs, tokens, granted permissions and expiry | Removed |
| `chatgpt-model-preferences.enc` | Model choices and intelligence levels by account | Kept |

At startup, Redstein uses `%APPDATA%\Redstein\desktop-profile-id` to find your [saved profile](design/ask-redstein.md#local-profile-and-personalization) in SQLite. The file contains a local ID. Your name and other profile fields are stored as plain text in the database. Keep the ID file with your database backup so Redstein can find the same details after a restore.

Keep the profile private and out of Git. A SQLite backup includes saved ChatGPT conversations, their connection labels and opaque account identifiers. ChatGPT credentials and model preferences stay in the Windows profile. Copying the encrypted file alone may leave it unreadable. Expect to sign in again on another PC or Windows account.

**Upgrading from Redstein Desk.** Close all Redstein windows and let the app exit. Back up the old profile privately. If only `%APPDATA%\redstein-desk` exists, rename that entire folder to `Redstein` before first launch. Keep `Local State`, the installation ID and the encrypted session together. If both folders exist, preserve both and avoid merging or overwriting them. After restarting, check Settings and your saved preferences. Earlier releases with session-only sign-in require a fresh sign-in.

## Useful checks

For a quick [architecture check](engineering/architecture.md#automated-dependency-checks), run `npm.cmd run check:architecture` from `apps/desktop`. It also runs in the desktop test suite and automatically before the production build.

Run the desktop tests from the repository root after installing the desktop dependencies. Vitest uses jsdom and a simulated Electron bridge. The offline suite also exercises the preload and IPC handlers with simulated events.

```powershell
Set-Location apps\desktop
npm.cmd test -- --maxWorkers=4
npm.cmd run build
```

Run backend tests with isolated test databases and simulated provider responses. The [chat history tests](../services/api/tests/test_chatgpt_history.py) use temporary SQLite files. Test [legacy chat protections](bugs/README.md#bug-026) with temporary records only.

```powershell
Set-Location services\api
..\..\.venv\Scripts\python.exe -m unittest discover -s tests
```

To check the [M1 chat list index](engineering/backend.md#chat-list-query-experiment) and [workspace isolation](engineering/backend.md#desktop-workspace-ownership) separately, run the following from the repository root. These tests use in-memory SQLite databases and need no live account.

```powershell
Set-Location services\api
..\..\.venv\Scripts\python.exe -m unittest discover -s tests -p "test_chat_list.py"
..\..\.venv\Scripts\python.exe -m unittest discover -s tests -p "test_*workspace*.py"
..\..\.venv\Scripts\python.exe -m unittest discover -s tests -p "test_desktop_projects.py"
```

Verify that upgrades keep existing desktop records in Ask Redstein and browser conversations unassigned. Cross-workspace reads and writes should return HTTP 404 without changing the saved data. A delayed save after deletion should return HTTP 410 in the original workspace.

Check a running API. Expect `ok` to be true and `service` to be `redstein-api`.

```powershell
Invoke-RestMethod http://127.0.0.1:8000/api/health
```
