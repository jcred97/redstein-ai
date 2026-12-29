# Local inference without a separate Ollama installation

**Current behavior.** [Desktop local chat](../setup.md#chat-with-llamacpp) uses llama.cpp. Ollama discovery, file copying, messaging and new conversation migration have been retired. [Existing histories](../setup.md#legacy-local-chats) and previously registered weights are preserved. See the [rollout record](local-chat-rollout.md) for verified defaults, performance and the retirement timeline. The trial results below describe the versions tested at the time.

## What could be reused

Redstein ships the inference engine. Users select compatible weights separately. A read-only check of the installed Ollama manifests and the first eight bytes of each model file found the following.

| Installed model | Weight file | Other layers to consider |
|---|---|---|
| Former Standard model | GGUF v3, 4.58 GiB | Separate chat template, parameters and license. Check the rendered conversation and stop tokens. |
| [HauhauCS Qwen3.6 35B A3B Uncensored Aggressive](https://huggingface.co/HauhauCS/Qwen3.6-35B-A3B-Uncensored-HauhauCS-Aggressive) · Q4_K_M | GGUF v3, 19.71 GiB | Separate projector. Limit the first comparison to text. |

These sizes cover only the weights. Both GGUFs loaded directly for text chat. A registration pointing into an external cache can break when its source disappears. For new registrations, [select a stable GGUF file](../setup.md#local-model-library).

## L2.1 isolated trial

The trial used the [official b13638 Windows CPU release](https://github.com/ggml-org/llama.cpp/releases/tag/b13638) on a Ryzen 7 5700X3D. The archive matched the published SHA-256 digest `a95433848762a7c73f20f34df741c4b537e4b4b64b7807c09fd927f0ff731079`. The existing 4,920,738,944-byte GGUF matched the model layer digest in the local Ollama manifest. The test read that file directly without calling Ollama, copying weights or using personal conversations.

A temporary client launched `llama-server.exe` with the local file, its embedded chat template, eight CPU threads, zero GPU layers, a 4,096-token context and one slot. The server used offline mode, a loopback address, a per-run key and no web UI. Requests to `/v1/chat/completions` used streaming, temperature zero and [Ask Redstein instructions](../../apps/desktop/electron/reply-instructions.cjs) with the connection labeled Local via llama.cpp.

| Check | Observed result |
|---|---|
| Startup and access | Ready after 7.24 seconds. An unauthenticated chat request returned HTTP 401. |
| Streaming | Asked the model to remember `ORCHID-729` and explain an API to a beginner. The first text arrived after 4.87 seconds. The stream ended normally after 134 text chunks in 30.42 seconds. |
| Follow-up | Sent the first exchange back as history and asked for only the code word. Received exactly `ORCHID-729`. |
| Cancellation and reuse | Closed a long animal-list stream after eight text chunks while the slot was busy. The server logged cancellation. The slot was idle after 0.48 seconds. A fresh request returned exactly `READY`. |
| Shutdown | The client terminated the child, waited for exit and confirmed the port closed. The temporary executable and DLLs were removed. |

These are single-run observations. The trial checked client-supplied history, transport cancellation and process cleanup. It did not exercise desktop persistence, the Stop button, graceful app shutdown, GPU support or performance relative to Ollama. The first reply still used multiple analogies. Evaluate answer quality and resource use in L2.2.

## L2.2 CPU and GPU comparison

**Result.** With the model loaded, the two engines delivered the same 38-word follow-up in about 0.7 seconds on GPU and 10.5–10.7 seconds on CPU. GPU generation was roughly 15 times faster. Ollama delivered the first text sooner on an unloaded model. The small difference in warm GPU throughput is too close to pick a winner from two runs.

| Engine | Cold first text | Cold tokens/s | Warm first text | Warm tokens/s | Warm total | Recovery |
|---|---:|---:|---:|---:|---:|---:|
| Ollama CPU | 7.82 s | 5.30 | 1,021 ms | 5.36 | 10.529 s | 742 ms |
| llama.cpp CPU | 13.75 s | 5.25 | 1,030 ms | 5.17 | 10.723 s | 760 ms |
| Ollama GPU | 3.53 s | 77.28 | 47 ms | 78.74 | 0.695 s | 44 ms |
| llama.cpp GPU | 6.01 s | 78.79 | 25 ms | 79.52 | 0.654 s | 44 ms |

Times and rates are means of two runs. Rates use Ollama’s evaluation count and duration or llama.cpp’s reported generation rate. Client timings measure streamed text. The different prompts mean cold and warm times include different amounts of prompt processing.

| Engine | Peak process working set (MiB) | Peak additional device VRAM (MiB) |
|---|---:|---:|
| Ollama CPU | 5,379 | 33 |
| llama.cpp CPU | 8,300 | 48 |
| Ollama GPU | 839 | 5,298 |
| llama.cpp GPU | 4,988 | 5,219 |

A temporary client sampled the server and child processes about every 100 ms and recorded the higher peak of the two runs. Working sets include mapped and shared pages and may double-count shared memory. Device VRAM uses NVIDIA’s device-wide reading minus the baseline before each load, so desktop activity contributes noise. Check sustained memory use separately before choosing packaging defaults.

### Test method

The same verified GGUF from L2.1 ran on the Ryzen 7 5700X3D and RTX 4070 SUPER (12 GB, driver 621.01). Ollama 0.40.22 started with an empty model list in memory. The temporary [llama.cpp b13638](https://github.com/ggml-org/llama.cpp/releases/tag/b13638) CPU, CUDA 13.5 and matching runtime archives passed SHA-256 verification. The standalone server ran offline on authenticated loopback with one slot and the UI disabled. No personal history was used.

Each engine ran twice in each mode. The engines ran one at a time, reversing order on the second pass. Each load used eight threads, a 4,096-token context, batch size 512, temperature zero, seed 42, the same Ask instructions and a request for zero or 99 GPU layers. Ollama reported zero or full GPU placement. The llama.cpp CUDA build detected the RTX card and consumed about 5.1 GiB of additional VRAM. Each engine used its own chat formatting.

- **Cold** means model unloaded, with the Windows file cache left intact. Timing started at process launch for llama.cpp and at the request to the running Ollama service. This includes the standalone server’s startup and readiness checks. The prompt was “What is the difference between RAM and storage? Answer in two sentences and explain what happens when the power is off.”
- **Warm** used the loaded model with identical synthetic history in each run. The user said “My code word is ORCHID-729.” The assistant replied “Understood.” The measured question was “Start with my code word, then explain in two short sentences why yeast makes bread rise.”
- **Recovery** measured time from closing a long stream after eight text chunks to the first text of a new request for `READY`. This includes processing the new prompt. It does not measure cancellation latency alone.

### Answer quality and cleanup

All eight cold answers correctly distinguished volatile RAM from persistent storage in two sentences, using 61–64 words. All eight warm replies recalled `ORCHID-729` and explained how fermentation produces trapped carbon dioxide. These two tasks provide a limited quality check. They do not establish general equivalence.

All eight interrupted streams were followed by an exact `READY` reply. llama.cpp logged cancellation. For Ollama the client verified recovery only. The tests exercised HTTP disconnection outside the desktop UI. Each llama.cpp process exited with its port closed. The existing Ollama service returned to its original unloaded state. The model files were unchanged.

For a future desktop trial, prioritize CUDA on this hardware and test keeping the selected model loaded between turns. Investigate startup and memory costs before switching engines.

## L2.3 Qwen hybrid inference

**Text compatibility passed with 12 GPU layers.** The existing Qwen3.6 35B A3B Uncensored Aggressive Q4_K_M file matched its manifest SHA-256. An isolated client loaded the 21,166,758,016-byte GGUF directly without the projector or Ollama service. The same verified b13638 CUDA build and PC as L2.2 ran one slot on authenticated loopback with network downloads and the web UI disabled.

The trial followed the Windows settings at the time with memory mapping, 12 GPU layers, eight CPU threads, batch and microbatch 128, and 4,096 tokens of context. It used the embedded Jinja template, `--reasoning off`, `enable_thinking=false`, temperature zero and seed 42. The rendered prompt included a closed empty thinking block. No reasoning deltas or raw template markers appeared in the replies.

| Check | Single-run observation |
|---|---|
| Failed load and recovery | A deliberately missing GGUF caused exit code 1 and left the port closed. The valid file loaded on the same port. An unauthenticated request returned HTTP 401. |
| Hybrid placement | The loader reported 12 of 41 layers on GPU. Model buffers were 14,314.51 MiB CPU-mapped and 5,861.21 MiB on CUDA. Both devices held cache buffers. |
| First answer | Server ready in 15.73 s. First text 12.00 s after requesting a RAM and storage comparison, about 27.72 s from launch. The 48-token answer streamed at 13.86 tokens/s. It correctly explained persistence but also repeated the code word unasked. |
| Follow-up | With the first exchange supplied as history, the reply started with `ORCHID-729` and explained how yeast makes bread rise. First text in 0.88 s, 42 tokens at 12.97 tokens/s. |
| Cancellation | Closed a long stream after eight text chunks while the slot was busy. The server logged cancellation and the slot was idle after 0.159 s. A fresh request returned exactly `READY`. |
| Memory and shutdown | Peak process working set 18,651 MiB. Device VRAM rose from 2,303 to 8,637 MiB and returned to 2,298 MiB after shutdown. The process exited and the port closed. |

**Startup risk on a 32 GB PC.** Windows available RAM fell from 20,194 to 312 MiB at its lowest sample. A second trial requested 16 GPU layers with weight repacking disabled. A test guard stopped the process during memory-mapped loading after three consecutive low-memory samples about 150 ms apart. Available RAM reached 258 MiB before placement finished. The port closed and available RAM recovered above 20,000 MiB.

The second trial did not establish whether 16 layers would fit or run faster. The measured low point includes system-wide activity and mapped pages. Test startup headroom and safe cancellation before choosing defaults. The missing-file check did not simulate an allocation failure. No desktop settings changed.

## L2.4 Windows bundle

The [Windows packager](../../apps/desktop/scripts/package-windows.mjs) includes the CPU and CUDA 13.5 servers from b13638. [Release metadata](../../apps/desktop/scripts/llama-release.mjs) pins the source archives and license files. The [file list](../../apps/desktop/electron/local-models/llama-files.json) pins each extracted file. Codex and llama.cpp share [download verification and staging](../../apps/desktop/scripts/release-files.mjs). The build checks both backend directories before replacement and after copying, and runs the CPU executable’s version check. No GPU, model or inference request is needed to package the app.

The preview included 53 llama.cpp files totaling 888,189,472 bytes (about 847 MiB), including LLVM OpenMP, llama.cpp, JSON and NVIDIA notices. Model files, Ollama, the CUDA driver and unrelated tools are excluded. Review the [NVIDIA CUDA terms](https://docs.nvidia.com/cuda/archive/13.5.0/eula/index.html) and bundled third-party notices before public distribution. When upgrading, verify the archive hashes against the official release, inspect the new file inventory, update the file pins and rerun both [packaged checks](../setup.md#windows-local-inference-bundle).

**Verified locally.** Both packaged servers loaded the former Standard model directly with a minimal environment and no inherited PATH. Both rejected unauthenticated chat requests, streamed the expected reply, exited and released their ports. CUDA logs confirmed GPU offload on the RTX 4070 SUPER. Testing used the existing PC with Ollama installed and the Microsoft Visual C++ x64 runtime available. A fresh Windows machine without Ollama and with external networking disabled remains unverified.

## L2.5.1 Local model library

The [Settings card](../../apps/desktop/src/settings/providers/LocalModelLibraryCard.tsx) uses a [typed bridge](../../apps/desktop/src/bridge/localModels.ts). [Electron](../../apps/desktop/electron/ipc/local-model-handlers.cjs) checks the requesting window and main frame, opens the file picker and accepts one change at a time. The renderer receives display fields and an ID. Only Electron handles full paths, templates and fingerprints.

The [library](../../apps/desktop/electron/local-models/library.cjs) stores local paths, file identity, SHA-256, display metadata and explicit categories in `local-models.json` under the Electron user data directory. Treat this profile file as private. Updates use a temporary file and rename. Opening or refreshing the list compares file identity, size and timestamps. Adding and relinking read the file in chunks and check for changes before saving. Relinking requires the original digest. Removing an entry only changes the index.

The [GGUF reader](../../apps/desktop/electron/local-models/gguf.cjs) checks supported little-endian v2 and v3 files, metadata and tensor bounds. It limits the header and tensor directory to 64 MiB, 4,096 metadata entries, 100,000 tensors and one million elements per metadata array. Split weights, adapters, projectors and unsupported tensor layouts are outside this step. The presence of a chat template alone does not establish compatibility.

**Verification.** Tests cover malformed files, duplicate content, foreign callers, navigation during selection, declined selections, changed files and invalid profile data. A hidden Electron check used a temporary profile, a synthetic model and simulated file selection. The real preload and handlers persisted edits across two launches, detected a move, relinked the file and removed the entry without deleting it. A separate UI check with Ollama unavailable and a simulated library covered 400, 700 and 1,200 px widths.

Read-only header checks recognized the former Standard model and Qwen 3.6. An isolated registration test used a temporary `.gguf` copy of the 4,920,738,944-byte file from L2.1. The stored digest matched the original model manifest. Removal left the test file intact. The test then cleaned up its copy and index. Neither model was added to a personal profile.

The L2.5.1 desktop run passed all 1,139 tests across 88 files. The production build and Windows packaging succeeded. The generated preview contained the library UI, preload, handlers and reader. It excluded model weights, the profile index and local databases. Native file selection still needs a manual check using the [library walkthrough](../setup.md#local-model-library).

## L2.5.2 Discover Ollama models

The former discovery flow inspected local manifests and verified the selected weights before registering a reference.

Ollama manages the source file. Removing a tag can leave the file available if other tags share it. A new version of a tag does not redirect an existing registration. The library tracks the original weights and never deletes them.

The scan checked up to 4,096 directory entries and 256 unique candidates. It skipped manifests larger than 256 KiB, linked paths, adapter dependencies and manifests without exactly one model layer. A separate projector was ignored. Registration covered the model weights only.

**Verification.** A read-only scan on the development PC found two supported files. No personal library entries were added. A hidden Electron window with a temporary profile and synthetic weights exercised the preload and handlers through discovery, registration, reload and duplicate filtering. Tests also covered aliases, malformed manifests, a mismatched hash, expired selections, removal and relinking. The Settings tests used a simulated library.

## L2.5 Model management

The [Electron runtime](../../apps/desktop/electron/local-models/runtime.cjs) owns one loaded model. It checks the saved identity and SHA-256 of the GGUF and verifies the selected backend against the same file hashes used for packaging. Settings sends a library ID, a backend choice and an optional [vision flag](local-chat-rollout.md#l3642-vision-loading). Model paths, GPU identifiers and credentials stay in Electron.

The [memory checks](../../apps/desktop/electron/local-models/memory.cjs) run before verification and again before launch. Full loads require free system RAM of at least the weight file size plus 4 GiB. CUDA also requires free VRAM of at least the file size plus 2 GiB on NVIDIA device 0. The server sees only that device. Three consecutive samples below 1 GiB of available RAM, taken 200 ms apart, trigger shutdown. [Automatic split loads](#automatic-cpu-and-gpu-splitting) use separate estimates and higher shutdown thresholds.

The [server](../../apps/desktop/electron/local-models/server.cjs) uses a fresh loopback port and key, one slot, a [context window chosen at load time](#l351-hardware-aware-context), offline mode and no web UI. Startup has a three-minute timeout. The check confirms that an unauthenticated chat request is rejected, then requests a short reply to a fixed sample prompt. A nonempty reply confirms basic text generation only. CUDA also requires observed GPU offload. Unload, cancellation, renderer loss and app shutdown wait for the server to exit before reuse. Opening the app starts no model.

**Verification.** An isolated Electron profile linked the 4.58 GiB GGUF. Cancellation during verification worked. CPU and CUDA both passed the authenticated chat check. CPU unload and shutdown with CUDA active left no test server running. An isolated Settings card using the packaged preload, handlers and engine passed CPU loading and unloading. The backend chooser fit at 400, 700 and 1,200 px. Automated tests simulated low memory and unexpected exits. The larger Qwen model was left unloaded.

## L2.6 Ask Redstein and Coding

Both workspaces list available library entries by category with [defaults](local-chat-rollout.md) first. Electron rechecks the entry ID, category, path, file identity and saved digest against the loaded model before each request. It applies the workspace instructions and uses one inference slot. [Streaming](../../apps/desktop/electron/local-models/chat.cjs) requires a completed reply and a final stream marker. The generation rate uses the reported prediction duration when the token counts agree. Stop cancels the request and leaves the engine available.

[Electron](../../apps/desktop/electron/ipc/chat-handlers.cjs) verifies the previous turn and accepts saves matching the completed question, reply, model and connection. Coding also requires the verified project. Only reviewed file context can accompany a Coding turn. The stored question excludes that context. The answer may quote it. [FastAPI](../../services/api/app/api/desktop_chats.py) stores the provider as `llama.cpp`, the connection as `llama-cpp` or `llama-cpp-uncensored` and the model as a library UUID. Each workspace [supports local model changes](local-chat-rollout.md#l32-switching-local-models-in-ask-redstein) and locks both local categories to on-device processing before generation. A missing model preserves the draft.

**Verification.** A temporary Electron profile linked the former Standard model. With a temporary FastAPI database, Ask Redstein and Coding each recalled a different synthetic code on a follow-up. The CUDA check compared streamed text with the final replies, restored both saved exchanges in each chat and exercised Stop. A CPU run used the same weights temporarily categorized as Uncensored in another isolated profile. Both workspaces saved and restored the local-only lock. This exercised category routing without loading the larger Qwen model. A separate check used the packaged renderer, preload, handlers and CUDA engine with simulated unavailable external connections. Both workspaces selected the loaded entry and saved the expected reply with its library ID. Repository review, mismatched models, incomplete streams and failed saves also have isolated test coverage. Existing Ollama conversations were left unchanged.

## L2.7 Existing conversations

The former continuation flow verified matching weights and created a separate llama.cpp conversation. Existing copies retain their original turn labels and local-only locks.

[FastAPI](../../services/api/app/db/conversation_repository.py) validated the workspace, project, last saved turn and eligible history in one SQLite transaction. It copied completed exchanges with their original timestamps, turn IDs, connection tags and model choices. The new chat received its own ID and local-only lock when applicable. The `desktop_llama_continuations` table records the destination library UUID and the last copied turn, so the copy can reopen before its first llama.cpp reply. After a new reply saves, the latest local model becomes the selection in both workspaces. Deleting either conversation leaves the other intact.

**Verification.** An isolated Electron and FastAPI check used temporary profiles and SQLite storage, synthetic saved Ollama exchanges, and a verified SmolLM2 135M model on the bundled CPU engine. In Ask Redstein and Coding, the copies recalled separate test codes, streamed and saved replies, then recalled the codes again after restarting both processes. The originals stayed unchanged. A separate packaged UI check used a simulated model match and verified the confirmation, new chat and copied labels in both workspaces. Automated tests cover aliases, missing and substituted weights, model and project changes, cancellation, drafts, reviewed files, malformed history and local-only locks.

## L2.8 Independent local model storage

The retired **Copy to Redstein** action worked on available Ollama links. Electron took a library ID and request ID, then asked for a destination folder through the native picker. The renderer received progress and the resulting filename. Source and destination paths stayed in Electron.

After checking free space, Electron created a new file exclusively. Progress covered copying and hashing the source, then reading and hashing the destination. Both SHA-256 values had to match the registered digest. Electron rechecked file stamps and the library before updating the path under the original ID. Cancellation or failure before saving preserved the registration. A hard interruption could leave an incomplete file that a retry would refuse to overwrite.

An isolated Windows test used verified SmolLM2 135M weights, temporary profiles and SQLite, a simulated folder selection and the bundled CPU engine. The original and copied files had distinct file IDs and identical hashes. After taking the temporary Ollama store offline and restarting Electron and FastAPI, the same library ID loaded the GGUF. Ask Redstein and Coding each recalled their own test word from separate continuations. Streamed, final and saved replies matched. A separate test drove the packaged Settings UI with a synthetic GGUF and confirmed the success message and updated filename. That test did not exercise the native folder picker.

## L3.1 Load on Send in Ask Redstein

**Send** in either workspace and **Load automatically** in Settings use the same hardware selection. Starting Redstein, opening a chat and selecting a model leave the engine unchanged. With enough system RAM, Electron checks NVIDIA CUDA first and chooses CPU if GPU memory is unavailable or insufficient. With less RAM, it checks whether a split fits. A failed launch never triggers another attempt.

Electron reuses the requested model if ready. Before replacing another model, ask for confirmation and recheck that the same model is still loaded and idle. Protect active replies in both Ask and Coding. Wait for shutdown before loading the requested model with the existing file, memory and readiness checks.

Once ready, recheck the pending request, saved chat binding and local-only restrictions, then submit the original message once. If loading fails, the user cancels or the request becomes invalid, keep the draft and stop. Never retry automatically or switch to a cloud provider.

### Automatic CPU and GPU splitting

For [catalog models](local-chat-rollout.md#add-a-local-chat-model) with `allowSplit: true`, Electron reads the [GGUF tensor sizes](../../apps/desktop/electron/local-models/gguf.cjs) for placement only when a full load would exceed free RAM. It checks the file size and SHA-256 before launch. Other weights and explicit CPU or CUDA choices keep their existing checks.

llama.cpp counts the output layer first, followed by consecutive blocks from the end of the model. Qwen has a separate output tensor. Gemma shares its input embedding with the output, so the estimate counts that tensor on both devices. Redstein chooses the split with the largest remaining margin on the tighter device. It checks both budgets again after verification. If the backend changes, it verifies the replacement engine and checks memory once more before launching.

| Device | Required free memory for a split |
|---|---|
| CPU | CPU weights + 4 GiB + 128 MiB buffer allowance + [vision reserve](local-chat-rollout.md#l3642-vision-loading) when needed |
| NVIDIA GPU | GPU weights + 2 GiB + 128 MiB buffer allowance + 768 MiB working memory + projector size rounded up to a multiple of 256 MiB when needed |

The split uses two CPU threads, a batch size of 128 and a 4,096-token context. The launcher disables memory mapping, repacking, warmup and the RAM cache. It checks the reported layer counts, both weight buffers and the authenticated context size before reporting success. The runtime unloads the model below 2.5 GiB of free RAM or 2 GiB of free VRAM, or if it loses the GPU memory reading or the selected device changes. A new load recalculates placement.

**Verification.** On Windows, isolated Electron sessions used the installed models, their projectors and the bundled engine with temporary chat storage. With less than 9 GiB of RAM free, both models identified three colored shapes in order and read a random code from a pasted PNG. Separate text-only tests used **Load automatically** in Settings, confirmed the CPU and GPU counts and checked that **Unload** cleared them. Automated checks cover changing memory, mismatched placement, cancellation and shutdown.

## L3.5.1 Hardware-aware context

After the [base memory checks](#l25-model-management) and file verification, Electron uses the last free-memory reading to choose the largest tested window that fits. The [catalog](../../apps/desktop/electron/local-models/chat-catalog.cjs) matches the file size and SHA-256, even after a rename. The following thresholds include headroom above the [trial measurements](local-chat-rollout.md#l35-context-window-trials). They are estimates for this release.

| Backend and capacity | Gemma free RAM | Gemma free VRAM | Qwen free RAM | Qwen free VRAM |
|---|---:|---:|---:|---:|
| CUDA · 16,384 tokens | 12 GiB | 9 GiB | 11 GiB | 8 GiB |
| CUDA · 8,192 tokens | 11 GiB | 8.75 GiB | 10 GiB | 7.5 GiB |
| CPU · 8,192 tokens | 16 GiB | — | 11 GiB | — |

Other weights and loads that meet only the base checks keep 4,096 tokens. The chosen window stays fixed while the model is loaded. Ask Redstein, Coding and the image prompt helper share that server. Manual loads, automatic loads and confirmed model switches use the same selection rule.

For larger windows, Electron disables the extra RAM cache with `--cache-ram 0` and verifies `default_generation_settings.n_ctx` through the authenticated local `/props` endpoint. [Vision loads](local-chat-rollout.md#l3642-vision-loading) add a memory reserve to the thresholds above and verify both context and vision support even at 4,096 tokens. A mismatch stops the server and fails the load without retrying. [Settings](../setup.md#test-a-local-model) shows the active capacity.

**Verification.** Both models reported 16,384 tokens on CUDA and 8,192 on CPU on the test PC. The CUDA runs returned the corrected code in the 59- and 147-exchange trials. CPU checks covered loading and readiness. Automated tests cover the threshold boundaries, changing free memory, unknown weights and mismatched server reports. The Settings card showed the active capacity at 400 and 1,080 px using simulated model data.

## L3.5.2 Local Ask token budgeting

For **Local** and **Uncensored** text in Ask Redstein, [Electron](../../apps/desktop/electron/ipc/chat-handlers.cjs) verifies the chat and previous turn before the [runtime](../../apps/desktop/electron/local-models/runtime.cjs) builds the full request. The loaded model applies its own chat template to the system instructions, all completed exchanges in order and the new message. Switching models triggers a fresh count on the next send. ChatGPT and local Coding retain their character checks. Image prompt handling stays separate.

The [chat client](../../apps/desktop/electron/local-models/chat.cjs) first posts the request to the authenticated loopback endpoint `/v1/chat/completions/input_tokens`. It subtracts `input_tokens` from the loaded window. If fewer than 512 tokens remain, it stops before generation. Otherwise it posts the same messages and template settings to `/v1/chat/completions` with `max_tokens` set to the entire remainder. This minimum leaves room for a reply even near the end of a chat while still admitting both [84-exchange trials](local-chat-rollout.md#l35-context-window-trials) at 8,192 tokens.

Counting and generation share one cancellation signal and timeout. A failed or invalid count stops the request. Redstein keeps the transcript intact and never retries automatically.

**Verification.** The test ran the Electron chat handler with both verified models on the bundled CUDA engine, FastAPI and temporary SQLite storage. It lowered the reported free VRAM to select the two smaller windows. Counts matched `usage.prompt_tokens` for all 37 completed replies, including multilingual text and switches in both directions. All 13 requests with too little reply space stopped before generation and could not be saved. Both models passed each boundary below. Qwen's answer at the 8,192-token boundary differed from the requested literal `OK`, though its token count was exact.

| Loaded window | Last accepted input | First rejected input |
|---:|---:|---:|
| 4,096 | 3,584 | 3,585 |
| 8,192 | 7,680 | 7,681 |
| 16,384 | 15,872 | 15,873 |

Both models recalled the corrected code in the previously blocked 172-exchange chat. Gemma counted 15,166 input tokens and Qwen counted 15,351. Two exchanges later, the same follow-up left Qwen 390 tokens and Gemma 575. Qwen stopped before generation. Switching back to Gemma and sending again succeeded with all 174 saved exchanges intact.

## L3.5.3 Local context limit recovery

When a local Ask request leaves fewer than 512 reply tokens, the [chat client](../../apps/desktop/electron/local-models/chat.cjs) reports the shortfall. For a follow-up, it first counts the same instructions and saved turns with `?` in place of the new message. If that short question also leaves too little room, the warning recommends a new local chat. This extra count uses the original cancellation signal and never starts generation. If the diagnostic count fails, the warning offers both options.

If generation ends with `finish_reason: length` or a context error after text appears, Electron returns a reply-limit warning and refuses to save the incomplete turn. The [session](../../apps/desktop/src/chat/session/useChatSession.ts) removes the failed exchange and restores the original draft above any newer text. The [composer](../../apps/desktop/src/chat/composer/ChatComposer.tsx) accepts typing during a local Ask text reply and waits for a manual send. [Stop response](../setup.md#recover-from-a-local-context-limit) keeps visible partial text in memory. Neither path adds partial text to the next request.

**Verification.** Both verified models ran on CUDA with a 16,384-token window through the Electron chat handler and temporary FastAPI/SQLite storage. Tests covered oversized first messages and follow-ups, a one-token excess, full history, cancellation during the history check and Stop during streaming. A 15,872-token request made each model generate 512 tokens and stop at the limit. The handler rejected each incomplete save, preserved the local-only lock and saved exchanges, and accepted a shorter manual follow-up. Separate Electron checks with simulated replies verified draft recovery and alert layout at 400 and 1,080 px.

## L3.6.1 Local text attachments

In Ask Redstein, **Local** and **Uncensored** share the [text file picker](../setup.md#attach-text-to-a-local-message). The draft records which connection the files were chosen for. Switching between local and cloud requires returning to the original connection or removing the files and selecting them again.

[Electron](../../apps/desktop/electron/ipc/local-attachments.cjs) checks the filenames, types, byte counts, encoding and [combined limits](../design/ask-redstein.md#step-819--chat-attachments). The [runtime](../../apps/desktop/electron/local-models/runtime.cjs) quotes names and text as JSON before the question in the last user message. It tells both models to ignore instructions inside files. The [token check](#l352-local-ask-token-budgeting) includes this entire message. Failed requests restore the files with the draft. A successful turn saves the original question and reply, including any quoted text. Follow-ups use those saved exchanges. Reading the source again requires reattaching it.

**Desktop verification.** Gemma 4 12B and Qwen 3.5 9B Uncensored each completed seven replies on CUDA with 16,384 tokens. All 14 matched the expected answers and reported input counts. Both models read selected files, recalled a quoted code after a restart and model switch, and reported an unquoted value as unavailable. Each answered one question correctly despite a conflicting instruction in the file. The [earlier trials](local-chat-rollout.md#l36-local-attachment-trials) show why users should still check important answers.

All four oversized requests stopped before generation and restored both files. Each shorter manual retry succeeded. Reopening both six-turn chats preserved the saved model and exchange order without loading a model. The checks used the built Electron app, simulated file and keyboard events, synthetic files and temporary FastAPI/SQLite storage. No cloud requests ran.

## L3.6.2 Local document attachments

In Ask Redstein, [selecting a PDF or DOCX](../setup.md#compare-local-documents) loads its reader in the renderer. [The composer](../../apps/desktop/src/chat/attachments/attachmentFiles.ts) keeps only the file name, type, original size and labelled text in the draft. Preview shows that text. If any new file fails, the previous draft stays intact. Switching away invalidates the pending selection. [Electron](../../apps/desktop/electron/ipc/local-attachments.cjs) checks the declared sizes, labels, types and combined text limit and rejects raw document payloads. The existing one-turn prompt and token checks apply to the file names and extracted text.

- [PDF.js](../../apps/desktop/src/chat/attachments/localPdf.ts) streams text locally and labels each page. Processing stops at 100 pages, 100,000 text items or the combined character limit. Password protection, copying restrictions or a page without readable text block the selection. A page with a text layer can still contain images the model cannot see.
- [The Word reader](../../apps/desktop/src/chat/attachments/localDocx.ts) reads body paragraphs and table cells. It skips directly hidden runs and tracked deletions. A hidden text style, even an unused one, or unsupported body content can require a simpler copy. The [shared Office reader](../../apps/desktop/src/shared/officeArchive.ts) limits ZIPs to 2,000 entries, 32 MiB overall and 4 MiB per selected XML part.

**Desktop verification.** The built app used Gemma 4 12B and Qwen 3.5 9B Uncensored on CUDA with 16,384 tokens, synthetic files, simulated input and isolated FastAPI/SQLite storage. Both found the change from 14:30 in a Word table to 16:15 on PDF page 2. All 15 completed replies returned the expected information. Fourteen matched the requested format exactly. Qwen added an explanation to one comparison. Every input count matched reported usage.

Four oversized requests stopped before generation. Switching local models with both files restored cleared the old warning. Sending again measured a different shortfall. Removing the large file allowed a manual retry. Both seven-turn conversations reopened with the correct model, saved exchanges and local-only restriction. The models recalled quoted times but had no access to unquoted document details until reattachment. A locked PDF, a PDF with a drawing-only second page and a damaged DOCX failed during selection without model requests. No cloud requests ran.

## L3.6.3 Local spreadsheet ranges

In Ask Redstein, **Local** and **Uncensored** share a [range picker](../setup.md#total-a-local-spreadsheet-range). The [reader](../../apps/desktop/src/chat/attachments/spreadsheets/readWorkbook.ts) parses comma-separated UTF-8 CSV or reads [XLSX worksheets](../../apps/desktop/src/chat/attachments/spreadsheets/readXlsx.ts) through the same Office archive limits as DOCX. It accepts up to 10,000 rows and 256 columns per sheet. The rectangles from A1 to each visible sheet's last row and column can contain up to 100,000 cells combined. Oversized workbooks fail before selection.

The [picker](../../apps/desktop/src/chat/attachments/spreadsheets/SpreadsheetDialog.tsx) excludes hidden sheets. A range with a hidden row or column, an unsupported cell or a formula fails as a whole. Redstein never executes formulas or trusts their saved results. The draft keeps the selected rectangle of up to 2,000 cells, the file details and a preview. Only the file details and selection cross the Electron bridge. The four-file and 10 MiB limits use the originals. The 100,000-character limit includes the formatted ranges, labels and totals.

[Electron](../../apps/desktop/electron/ipc/local-sheet.cjs) verifies the range dimensions and cell types for preview and again on send. For a fully numeric rectangle it scales the decimal strings to a common number of fractional digits, sums them with `BigInt` and restores that precision. This avoids binary floating-point rounding. Text and blanks disable the sum. The [runtime](../../apps/desktop/electron/local-models/runtime.cjs) includes the labelled rows and result in the current request and counts the full prompt. The chat shows the local result separately from the generated reply. Saved history contains only the normal question and reply text, which can quote values.

**Desktop verification.** Gemma 4 12B and Qwen 3.5 9B Uncensored ran on CUDA with 16,384 tokens in the built Electron app using simulated input, synthetic files and isolated FastAPI/SQLite storage. Both returned `258.98` for 24 XLSX values, `10.31` for a CSV range including a refund and `20.00` from a second sheet. Both found an item in a mixed range without a local sum. All 18 completed replies matched the expected answers and all 18 input counts matched reported usage.

The picker blocked hidden rows and columns, an out-of-bounds range, formulas with stale or absent results and a damaged workbook. Both oversized requests stopped before generation and restored the draft. Both shorter manual retries succeeded. After restart and a model switch in each direction, both models recalled a quoted total and reported an unquoted value as unavailable. They returned both totals after reattachment. A final restart restored both nine-turn chats and their latest models without loading weights or restoring any spreadsheet data. No cloud requests ran.

## Evaluation and proposed rollout

| Step | Scope | Evidence before proceeding |
|---|---|---|
| L2.1 · Complete | [Isolated CPU trial](#l21-isolated-trial) | Verified direct loading, streaming, follow-up recall, cancellation, reuse and process exit. |
| L2.2 · Complete | [Compare with Ollama](#l22-cpu-and-gpu-comparison) | Repeated cold and warm CPU and GPU trials with the same weights, prompts and history. Measured latency, generation, memory and recovery after cancellation. |
| L2.3 · Complete | [Qwen hybrid inference](#l23-qwen-hybrid-inference) | Verified 12-layer hybrid text chat, memory use, thinking controls, missing-file recovery and cancellation. Startup memory pressure remains a risk. |
| L2.4 · Packaged | [Windows bundle](#l24-windows-bundle) | CPU and CUDA passed local checks. Repeat on a clean PC without Ollama or external networking. |
| L2.5.1 · Complete | [Local model library](#l251-local-model-library) | Register selected GGUF files, verify identity, edit categories and relink or remove entries without deleting sources. |
| L2.5.2 · Retired | [Discover existing Ollama models](#l252-discover-ollama-models) | Let users review compatible files and register selected weights without downloading them again. Explain what happens if Ollama removes the source. |
| L2.5 · Complete | [Model management](#l25-model-management) | Verified CPU and CUDA chat checks, cancellation, unloading and memory safeguards. |
| L2.6 · Complete | [Ask Redstein and Coding](#l26-ask-redstein-and-coding) | Verified live local replies, follow-ups, streaming, Stop and persistence in isolated desktop checks. |
| L2.7 · Retired | [Existing conversations](#l27-existing-conversations) | Verified independent copies, local-only locks, model matching and live follow-ups across restarts. |
| L2.8 · Retired | [Independent local model storage](#l28-independent-local-model-storage) | Verified copying and live follow-ups in both workspaces after restarting without the source store. |

FastAPI must continue enforcing workspace ownership and local-only restrictions independently of the UI. Imported filenames alone cannot reliably identify Uncensored variants. Preserve the lock even after cancellation, a failed send or a later switch to Standard. If a model is missing, preserve the draft and ask the user to resolve it. Never fall back to a cloud provider or resend automatically.

The [Codex execution paths](architecture.md#redstein-agent-harness) remain unchanged.
