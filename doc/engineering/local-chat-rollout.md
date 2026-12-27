# Ask Redstein local chat rollout

Ask Redstein and Coding share two local defaults. Both run through bundled llama.cpp. The Windows package includes the engine, and users keep the GGUF files separately on their own PC. Git contains the file identifiers and code, never the weights. These are Redstein display names for existing models.

## What users get

| Model tab | Default | Why this file |
|---|---|---|
| Local | Redstein Standard · Gemma 4 12B IT QAT Q4_0 | Google's instruction-tuned 4-bit model needs about 10.5 GiB of free RAM and, for CUDA, 8.5 GiB of free VRAM to pass Redstein's [memory check](local-inference.md#l25-model-management). |
| Uncensored | Redstein Uncensored · Qwen 3.5 9B Uncensored HauhauCS Aggressive Q4_K_M | Fits the test GPU with room to spare. The [earlier 35B hybrid trial](local-inference.md#l23-qwen-hybrid-inference) left just 312 MiB of free system RAM. |

The [chat setup wizard and manager](../setup.md#local-model-library) install either or both defaults from the [pinned catalog](../../apps/desktop/electron/local-models/chat-catalog.cjs). Chat setup precedes the optional image setup. The [installer](../../apps/desktop/electron/local-models/chat-manager.cjs) stages downloads under `chat-models` beside the executable, checks their size, SHA-256 and GGUF structure, and registers each verified file separately. The Windows profile keeps the library in `%APPDATA%\Redstein\local-models.json`. Available matching registrations stay in place and repairing a missing file preserves its existing ID. Manual GGUF registration remains available.

The [library](../../apps/desktop/electron/local-models/library.cjs) identifies defaults by category, file availability, byte count and registered SHA-256. Renaming another model cannot make it a default. Google's GGUF stores the name `Hf`. Redstein displays it as **Gemma 4 12B** after verification. Qwen's embedded name says BF16 despite the Q4_K_M quantization.

| Pinned source | Bytes | SHA-256 |
|---|---:|---|
| [Google Gemma](https://huggingface.co/google/gemma-4-12B-it-qat-q4_0-gguf/blob/29d097773436b69ff9feafd636ab4cf873786537/gemma-4-12b-it-qat-q4_0.gguf) | 6,975,879,296 | `93567e57a8fe10b23569b9d9ec38cd005deedf71e29477c421a4b83f418a538b` |
| [HauhauCS Qwen](https://huggingface.co/HauhauCS/Qwen3.5-9B-Uncensored-HauhauCS-Aggressive/blob/0a41c68809d375475f954be12ba7c40efa56c2a9/Qwen3.5-9B-Uncensored-HauhauCS-Aggressive-Q4_K_M.gguf) | 5,627,044,224 | `2ca636d9e81d3d23ca9b60c234fe185d30ec082eeba69ce770fdb0c76559a4f5` |

Each workspace shows the available default first in each local tab, even when unloaded. Browsing preserves the current selection. Explicit choices, cloud preferences and saved chat bindings take precedence. Use Settings to choose CPU or NVIDIA CUDA explicitly.

Selecting either local category alone leaves a new draft unrestricted. Sending locks the chat to local processing permanently, including after Stop or a failed generation.

## L3.1 automatic loading on Send

In both workspaces, **Send** is the only action that triggers automatic loading. Starting the app, browsing or selecting a model, typing and reopening a chat leave the engine alone. Manual loading in Settings remains available and never submits a draft.

1. Press **Send** with any available library model selected. For a saved chat, start with the latest saved model and category unless the user selects another. If that model is ready, send immediately.
2. If another model is loaded, name both models and ask before switching. Never interrupt a local reply in Ask or Coding.
3. Show **Loading model…** below the pending question in the same activity row as **Working…**. The composer’s Stop button restores the draft. Ignore duplicate sends. Once ready, verify the chat, model and draft still match the request, then submit the message once.
4. If preparation fails or the user cancels, keep the draft and existing chat restrictions. Explain any problem and wait for another explicit **Send**. Never retry automatically or switch to a cloud provider.

## L3.2 Switching local models in Ask Redstein

Choose a model under **Local** or **Uncensored** between replies. Each tab lists every available model in its category with the default first. After you confirm a switch, Redstein checks memory for the selected model and chooses CUDA or CPU automatically. An explicit selection applies to the next send. It leaves the new-chat default unchanged.

Before generation, Redstein records the local-only restriction for either category. Older Standard chats gain this lock on their next send. Electron verifies the previous turn and passes completed exchanges to the selected model. FastAPI preserves each turn’s model ID and category and restores the most recently saved choice. The transcript shows changes even after restart. Coding also requires a verified project and preserves file review for each turn. Cloud chats and read-only Ollama chats keep their existing rules.

The [live Coding test](../setup.md#live-coding-model-switching) verified recall in both directions on CUDA and checked the saved model IDs, local-only lock and transcript after restart.

## L3.3 Automatic model unloading

The [llama.cpp runtime](../../apps/desktop/electron/local-models/runtime.cjs) owns one timer for the loaded chat model across Ask Redstein and Coding. It starts after a successful load, stops while the model handles a request and starts a full interval when the request finishes, fails or is stopped. Switching or unloading a model clears its timer. Expiry uses the same server shutdown and memory monitor cleanup as manual unloading.

[Local settings](../setup.md#automatic-model-unloading) show the remaining time without extending it. Electron saves the interval in `local-model-idle.json` in the Windows profile. Missing or invalid settings default to 15 minutes. A failed save leaves the previous interval in effect.

**Verification.** A five-minute test used the former Standard model on CUDA, a temporary Electron profile and isolated FastAPI storage. The model unloaded with a follow-up draft in place. Free GPU memory rose from 4,337 to 9,575 MiB. The next Send reloaded the model and recalled the code from the first exchange. The built Settings screen restored the saved interval after restart. The countdown layout check used simulated loaded status. Automated tests covered both Ask defaults, automatic loading for custom models and active replies in both workspaces.

## How the implementation changed

| Commit | Outcome |
|---|---|
| `877d3e4` · L2.5.2 | Discovered compatible Ollama files on request and verified references in place. Retired after the switch to independent files. |
| `4465b2e` · L2.5 | Added [manual loading and unloading](local-inference.md#l25-model-management), integrity checks, memory checks and a readiness probe. |
| `cea4b3f` · L2.6 | Added [streaming in both workspaces](local-inference.md#l26-ask-redstein-and-coding), Stop, saved exchanges and follow-ups. Coding retained the project requirement. |
| `edc2a44` · L2.7 | Allowed continuation in an independent chat after matching the current weights. Historical turns had no recorded digest. Creation is retired. Existing copies retain turn labels and local-only restrictions. |
| `9e1a41b` · L2.8 | Copied and verified weights while preserving the library ID. The copy action is retired. Independent files remain usable. |
| `48e0eb2` | Removed Claude and Gemini preview lists and their settings tabs. New feature work shifted to Ask Redstein. |
| `c1b4b45`, `9ef6a38` | Added Standard and Uncensored defaults respectively for new Ask chats. |
| `7f6d63f` | Removed active Ollama support from desktop, Settings, Electron IPC, FastAPI, browser chat and configuration. |

During L2.7, the 4,920,738,944-byte GGUF in the Ollama cache repeatedly failed its manifest hash check. Redstein rejected it and left it untouched. The cause was undetermined. The independently verified file used for the original Standard model was 288 bytes larger. [Migration](local-inference.md#l27-existing-conversations) and [copy tests](local-inference.md#l28-independent-local-model-storage) used temporary SmolLM2 135M weights instead. Both workspaces recovered distinct codes across restarts, including after taking the temporary source store offline.

No database purge or rebinding was required. [Legacy chats](../setup.md#legacy-local-chats) bound to Ollama remain readable in their projects. A supported current connection can still continue a mixed history subject to its access checks. Old preferences retain only the local category. Removing the integration left the standalone installation and files alone. Registrations referencing an external cache still depend on those files.

## Gemma 4 verification

The installer verified Google's file and registered it as Standard. On an RTX 4070 SUPER with a 4,096-token context, a CUDA load including verification took 16.37 seconds. A 75-token reply streamed at 54.8 tokens per second. These are single observations from the bundled runtime.

An isolated Electron check used the packaged interface, local CUDA inference and an in-memory SQLite database. Setup recognized Gemma. A blank Ask chat with a removed Standard model preference selected Gemma without loading it. The first Send loaded it, the second reply recalled the test word, and FastAPI returned both saved turns with Gemma's ID and the chat's local-only flag.

## Live Ask comparison

This comparison predates the switch to Gemma as the Standard model. The isolated checks used real Electron preload and IPC, bundled CUDA inference, FastAPI and temporary SQLite storage on an RTX 4070 SUPER with 12 GB VRAM and 32 GB system RAM. Both models used a 4,096-token context. The last three columns show medians for the same eight short text prompts, excluding loading and saving.

| Model | Registration | Verified load with probe | First text | Total reply | Tokens/s |
|---|---:|---:|---:|---:|---:|
| Former Standard model | 3.790 s | 13.064 s | 49 ms | 535 ms | 87.05 |
| Qwen 3.5 9B Uncensored | 4.602 s | 13.939 s | 100.5 ms | 746.5 ms | 74.9 |

The former Standard model completed eight turns across six chats. Qwen completed ten across eight chats, including two extra prompts on fictional villain dialogue and anonymous accounts. Across all ten, medians were 100.5 ms to first text, 817 ms total and 74.7 tokens/s. Streamed replies matched saved text after reopening. All eight Uncensored chats retained their local-only locks. No reasoning or template markup appeared.

For Qwen, 100 ms samples of system-wide RAM and VRAM showed increases of 5,441 MiB and 5,210 MiB during inference. Usage went from 17,345/2,455 MiB before loading to peaks of 22,786/7,665 MiB and returned to 16,887/2,361 MiB after shutdown. Other processes contribute to these totals.

Both models recalled “Pebble” and calculated $30 correctly. The former Standard model identified Canberra but oversimplified the date and added “today” to an invoice reminder without support. Qwen sometimes sounded warmer and shorter, but invented a history for Sydney, missed word and quotation constraints and described itself as BF16. These samples inform [proposed follow-up work](../plan.md#proposed-ask-redstein-tasks). They do not establish general accuracy or speed.

## Verification after Ollama removal

- A hidden Electron check used local inference and temporary storage. Ask recalled ORBIT and Coding recalled LANTERN. Both streamed, saved and reopened independently. Separate picker checks covered two launches with simulated input and provider state.
- The former browser launcher started a separate verified llama.cpp server on authenticated loopback. CUDA and FastAPI TestClient checks recalled Juniper and PEACH-389 and exercised memory creation and deletion. Browser chat saved a complete pair only after success. Neither check used Ollama or cloud inference.
- The final run passed 1,162 desktop tests across 92 files including architecture checks, 150 backend tests and two browser tests. Browser lint, production builds and the Windows preview build passed. Earlier totals included tests for removed features.
- Native GGUF file selection and an offline run on clean Windows without Ollama remain unverified.
