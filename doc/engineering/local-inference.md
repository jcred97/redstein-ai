# Local inference without a separate Ollama installation

**Proposal for Windows x64.** L2.1–L2.7 are investigation and implementation options pending review. They leave the [current build order](../plan.md#build-order) unchanged. Desktop Local and Uncensored chats still require [Ollama](../setup.md#installed-ollama-models). No llama.cpp binary was downloaded or tested.

## What could be reused

Model weights need an inference engine to generate replies. Redstein could ship the engine and let users select compatible models separately. A read-only check of the installed Ollama manifests and the first eight bytes of each model file found the following.

| Installed model | Weight file | Other layers to consider |
|---|---|---|
| Llama 3.1 8B · `llama3.1:latest` | GGUF v3, 4.58 GiB | Separate chat template, parameters and license. Check the rendered conversation and stop tokens. |
| [HauhauCS Qwen3.6 35B A3B Uncensored Aggressive](https://huggingface.co/HauhauCS/Qwen3.6-35B-A3B-Uncensored-HauhauCS-Aggressive) · Q4_K_M | GGUF v3, 19.71 GiB | Separate projector. Limit the first comparison to text. |

These sizes cover only the weights. The headers suggest that a second download may be avoidable. Loading, memory requirements, chat formatting and output quality remain unverified. Leave Ollama’s files untouched. A reference to its cache can break if the model is removed, so offer a verified copy into Redstein’s model library before users uninstall Ollama.

## Proposed engine

Follow the [Windows packaging pattern](../../apps/desktop/scripts/package-windows.mjs) for the bundled Codex CLI. Pin and verify a [llama.cpp Windows release](https://github.com/ggml-org/llama.cpp/releases) and its required DLLs. Keep model weights out of the installer.

Electron would launch [llama-server](https://github.com/ggml-org/llama.cpp/blob/master/tools/server/README.md) on demand for a selected local file. Bind only to loopback, require a fresh per-run credential, enable offline mode and disable the web UI and tools. Keep credentials and engine access in Electron. Stream replies through validated IPC and wait for cleanup on quit. A separate process isolates native engine failures. [node-llama-cpp](https://node-llama-cpp.withcat.ai/guide/electron) could avoid a local HTTP listener but would require native module packaging and a separate isolation strategy.

## Proposed checks

| Step | Scope | Evidence before proceeding |
|---|---|---|
| L2.1 | Isolated Llama 3.1 trial | Load the existing weights without using Ollama. Stream a synthetic exchange and a follow-up, cancel a reply and confirm the process exits. |
| L2.2 | Compare with Ollama | Use the same weights, prompts, history and comparable settings. Repeat cold and warm runs. Compare time to first token, generation rate, peak RAM and VRAM, completeness, brevity and cancellation. |
| L2.3 | Qwen compatibility | Check the template and thinking controls. Start from the [existing Windows workaround](../setup.md#installed-ollama-models) with memory mapping, 12 GPU layers, batch size 128, 4,096 tokens and thinking off. Verify actual memory use and recovery after load failure. |
| L2.4 | Windows package | Check the binary and DLLs on a clean machine without Ollama. Test CPU and supported GPU configurations, offline operation and shutdown. |
| L2.5 | Model library | Import selected GGUF files or compatible Ollama weights. Verify identity and chat support, record Standard or Uncensored explicitly and test load, unload and removal without deleting source files. |
| L2.6 | Ask Redstein and Coding | Preserve workspace instructions, streaming, reply statistics, Stop behavior and Coding project checks. Keep repository permissions in Electron. |
| L2.7 | Existing conversations | Preserve saved provider tags and model choices. Verify mappings to local files before reuse. Reopen after restart and test missing models, substitutions and local-only locks. Keep Ollama available during migration. |

FastAPI must continue enforcing workspace ownership and local-only restrictions independently of the UI. Imported filenames alone cannot reliably identify Uncensored variants. Preserve the lock even after cancellation, a failed send or a later switch to Standard. If a model is missing, preserve the draft and ask the user to resolve it. Never fall back to a cloud provider or resend automatically.

The [browser app](../guides/web.md) keeps its existing Ollama integration. This proposal does not change the [Codex execution paths](architecture.md#redstein-agent-harness).
