# Local inference without a separate Ollama installation

**L2.1 and L2.2 complete on Windows x64.** Llama 3.1 ran directly with llama.cpp on CPU and GPU. Desktop Local and Uncensored chats still require [Ollama](../setup.md#installed-ollama-models). L2.3–L2.7 remain proposals and leave the [current build order](../plan.md#build-order) unchanged.

## What could be reused

Model weights need an inference engine to generate replies. Redstein could ship the engine and let users select compatible models separately. A read-only check of the installed Ollama manifests and the first eight bytes of each model file found the following.

| Installed model | Weight file | Other layers to consider |
|---|---|---|
| Llama 3.1 8B · `llama3.1:latest` | GGUF v3, 4.58 GiB | Separate chat template, parameters and license. Check the rendered conversation and stop tokens. |
| [HauhauCS Qwen3.6 35B A3B Uncensored Aggressive](https://huggingface.co/HauhauCS/Qwen3.6-35B-A3B-Uncensored-HauhauCS-Aggressive) · Q4_K_M | GGUF v3, 19.71 GiB | Separate projector. Limit the first comparison to text. |

These sizes cover only the weights. Llama loaded directly. Qwen remains untested with llama.cpp. Leave Ollama’s files untouched. A reference to its cache can break if the model is removed, so offer a verified copy into Redstein’s model library before users uninstall Ollama.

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

The same verified Llama 3.1 GGUF ran on the Ryzen 7 5700X3D and RTX 4070 SUPER (12 GB, driver 621.01). Ollama 0.40.22 started with an empty model list in memory. The temporary [llama.cpp b13638](https://github.com/ggml-org/llama.cpp/releases/tag/b13638) CPU, CUDA 13.5 and matching runtime archives passed SHA-256 verification. The standalone server ran offline on authenticated loopback with one slot and the UI disabled. No personal history was used.

Each engine ran twice in each mode. The engines ran one at a time, reversing order on the second pass. Each load used eight threads, a 4,096-token context, batch size 512, temperature zero, seed 42, the same Ask instructions and a request for zero or 99 GPU layers. Ollama reported zero or full GPU placement. The llama.cpp CUDA build detected the RTX card and consumed about 5.1 GiB of additional VRAM. Each engine used its own chat formatting.

- **Cold** means model unloaded, with the Windows file cache left intact. Timing started at process launch for llama.cpp and at the request to the running Ollama service. This includes the standalone server’s startup and readiness checks. The prompt was “What is the difference between RAM and storage? Answer in two sentences and explain what happens when the power is off.”
- **Warm** used the loaded model with identical synthetic history in each run. The user said “My code word is ORCHID-729.” The assistant replied “Understood.” The measured question was “Start with my code word, then explain in two short sentences why yeast makes bread rise.”
- **Recovery** measured time from closing a long stream after eight text chunks to the first text of a new request for `READY`. This includes processing the new prompt. It does not measure cancellation latency alone.

### Answer quality and cleanup

All eight cold answers correctly distinguished volatile RAM from persistent storage in two sentences, using 61–64 words. All eight warm replies recalled `ORCHID-729` and explained how fermentation produces trapped carbon dioxide. These two tasks provide a limited quality check. They do not establish general equivalence.

All eight interrupted streams were followed by an exact `READY` reply. llama.cpp logged cancellation. For Ollama the client verified recovery only. The tests exercised HTTP disconnection outside the desktop UI. Each llama.cpp process exited with its port closed. The existing Ollama service returned to its original unloaded state. The model files were unchanged.

For a future desktop trial, prioritize CUDA on this hardware and test keeping the selected model loaded between turns. Investigate startup and memory costs before switching engines. Qwen needs its own L2.3 evaluation.

## Proposed engine

Follow the [Windows packaging pattern](../../apps/desktop/scripts/package-windows.mjs) for the bundled Codex CLI. Pin and verify a [llama.cpp Windows release](https://github.com/ggml-org/llama.cpp/releases) and its required DLLs. Keep model weights out of the installer.

Electron would launch [llama-server](https://github.com/ggml-org/llama.cpp/blob/master/tools/server/README.md) on demand for a selected local file. Bind only to loopback, require a fresh per-run credential, enable offline mode and disable the web UI and tools. Keep credentials and engine access in Electron. Stream replies through validated IPC and wait for cleanup on quit. A separate process isolates native engine failures. [node-llama-cpp](https://node-llama-cpp.withcat.ai/guide/electron) could avoid a local HTTP listener but would require native module packaging and a separate isolation strategy.

## Evaluation and proposed rollout

| Step | Scope | Evidence before proceeding |
|---|---|---|
| L2.1 · Complete | [Isolated Llama 3.1 trial](#l21-isolated-trial) | Verified direct loading, streaming, follow-up recall, cancellation, reuse and process exit. |
| L2.2 · Complete | [Compare with Ollama](#l22-cpu-and-gpu-comparison) | Repeated cold and warm CPU and GPU trials with the same weights, prompts and history. Measured latency, generation, memory and recovery after cancellation. |
| L2.3 | Qwen compatibility | Check the template and thinking controls. Start from the [existing Windows workaround](../setup.md#installed-ollama-models) with memory mapping, 12 GPU layers, batch size 128, 4,096 tokens and thinking off. Verify actual memory use and recovery after load failure. |
| L2.4 | Windows package | Check the binary and DLLs on a clean machine without Ollama. Test CPU and supported GPU configurations, offline operation and shutdown. |
| L2.5 | Model library | Import selected GGUF files or compatible Ollama weights. Verify identity and chat support, record Standard or Uncensored explicitly and test load, unload and removal without deleting source files. |
| L2.6 | Ask Redstein and Coding | Preserve workspace instructions, streaming, reply statistics, Stop behavior and Coding project checks. Keep repository permissions in Electron. |
| L2.7 | Existing conversations | Preserve saved provider tags and model choices. Verify mappings to local files before reuse. Reopen after restart and test missing models, substitutions and local-only locks. Keep Ollama available during migration. |

FastAPI must continue enforcing workspace ownership and local-only restrictions independently of the UI. Imported filenames alone cannot reliably identify Uncensored variants. Preserve the lock even after cancellation, a failed send or a later switch to Standard. If a model is missing, preserve the draft and ask the user to resolve it. Never fall back to a cloud provider or resend automatically.

The [browser app](../guides/web.md) keeps its existing Ollama integration. This proposal does not change the [Codex execution paths](architecture.md#redstein-agent-harness).
