# Provider verification

[Setup and test commands](../setup.md#useful-checks) · [Desktop checks](desktop.md) · [Coding checks](coding.md)

Use test data. Run live checks only when explicitly requested. They can consume ChatGPT plan allowance or API credit. Test results describe the models and runtimes used for each run.

[ChatGPT checks](#ask-redstein-reply-checks) · [Speed](#p3118-speed-verification) · [Reply statistics](#p3119-reply-statistics-verification) · [Local images](#local-image-generation-checks)

## Ask Redstein reply checks

To check reply length, ask a simple question, then request a detailed explanation. The first reply should be brief and the follow-up should cover the requested detail. The [reply length comparison](../research/ask-verbosity.md) records the exact test questions, results across five connections and separate Ollama experiments. Live cloud checks use plan allowance or API credit.

To check [warning placement](../design/ask-redstein.md#warnings-and-recovery) without using plan allowance or an API key, run `npm.cmd test -- tests/chatgpt-stream.test.tsx tests/model-providers.test.tsx tests/replies.test.tsx` from `apps/desktop`. The tests simulate failures and check that warnings and recovery actions appear below the message box.

To check **ChatGPT** streaming, use an account with plan access. Each prompt consumes plan allowance.

1. Start a new chat, select a ChatGPT model and choose a level if offered. Reopen the model picker to confirm **ChatGPT** is selected.
2. Enter a text prompt such as “Describe thirty common trees, one paragraph each.” Send it and watch the reply appear incrementally.
3. While text is streaming, select **Stop response**. Switch chats and return. Confirm the visible text stays unchanged and the status reads **Stopped**. To check draft recovery in a new chat, stop before the first text appears.
4. Choose **New chat**, send a short question and let the reply finish saving. If saving fails, use **Retry saving reply** to retry the local write without resending the prompt.
5. Restart Redstein. Reopen the completed exchange in **Active chats** and verify the ChatGPT connection, model and reply. The stopped partial reply should be gone. Saved ChatGPT exchanges remain available offline. Older API chats keep their **OpenAI API** connection.

To check [ChatGPT images](../design/ask-redstein.md#step-819--chat-attachments), paste a screenshot into the message box, add a question and send it. Reopen the completed chat and select the image above your question. The desktop tests in `tests/chatgpt-images.test.tsx` simulate this workflow without using plan allowance.

## Default ChatGPT selection

To check automatic selection, use a fresh test profile with the API key disconnected. [Sign in with ChatGPT](../setup.md#sign-in-with-chatgpt) and verify that plan access is **Granted**. Choose **New chat** without selecting a model. Open the model picker and check that **ChatGPT** and the first available model are selected. If the account already has a saved ChatGPT model, expect that model instead. [Intelligence levels](../setup.md#how-redstein-chooses-intelligence-levels) follow the usual per-model preferences.

Checking the selection sends no prompt. To verify a reply, send a short test message using plan allowance. On a profile with an explicit **OpenAI API** choice or a previously saved API model, check that new chats retain that connection. Reopen a saved chat and verify its original connection and model.

## ChatGPT request size checks

See [ChatGPT conversation limits](../setup.md#chatgpt-conversation-limits) for the expected limits and recovery behavior.

From `apps/desktop`, run `npm.cmd test -- tests/ipc.test.js tests/chatgpt-response.test.js tests/chatgpt-stream.test.tsx` to verify boundaries and draft recovery with simulated responses.

## Verify local ChatGPT titles

From `apps/desktop`, run `npm.cmd test -- tests/chatgpt-stream.test.tsx` to check titles with simulated replies. This uses no plan allowance.

For a manual check, send a multiline question longer than 60 characters in a new ChatGPT chat. Each message uses plan allowance. Compare the heading and the title in **Active chats** while the reply streams and after it saves. Reopen the conversation after restarting Redstein. Check that the title is unchanged, rename the chat and send a follow-up. The new name should remain in both places.

## Verify ChatGPT follow-ups

This optional check sends three real prompts using ChatGPT plan allowance. Use a made-up test code and avoid personal details.

1. Start a new **ChatGPT** chat. Choose a unique test code and send “Our test code is [your code]. Please acknowledge.” Wait for saving to finish.
2. Restart Redstein and reopen the chat in **Active chats**. Type “What is our test code? If I haven't given one, say unknown.” If another ChatGPT model is available, select it and verify the draft stays in place. Send the question. Check that the reply contains your code and that a model switch adds a notice above your question.
3. Choose **New chat** with the same ChatGPT model. Repeat the question from step 2 without including the code. Verify this chat cannot recall it. Reopen the first chat and check that both completed exchanges are still there.

To check account protection with a second test account, reopen the first chat while signed in to that account. The transcript should remain readable and sending should be blocked. Switch back to the original account and reopen the chat to continue. If testing an older unlinked chat, verify that sending stays blocked until you confirm the account. Only link a chat whose history you intend to share on the next send.

## Live ChatGPT connection check

This optional developer check sends one real prompt to OpenAI and can consume ChatGPT plan allowance. Sign in with plan access, choose a ChatGPT model in a new chat and close Redstein after saving any work. From the repository root, run

```powershell
Set-Location apps\desktop
npm.cmd run check:chatgpt
```

Electron uses the current Windows profile and the saved ChatGPT model and optional intelligence level. The fixed prompt is `Reply with exactly "Hello, Redstein!"`. A pass requires the expected reply and a completed stream. The command prints a status and exits without starting FastAPI, reading the API key or saving a conversation. It never sends your draft or history. If the selection is unavailable, check **AI connections**, refresh the ChatGPT list and select a supported model and level before running another check.

<a id="planned-speed-verification"></a>

## P3.11.8 speed verification

**Complete.** The connected ChatGPT account listed nine models in each workspace. All nine advertised **Fast** as `priority`. Neither catalog advertised **Ultrafast**. Redstein displays **Fast** for either `priority` or `fast` and sends the identifier advertised for the selected model. If both appear, it prefers `fast`.

Two isolated live requests used GPT-6.2 Sol on the ChatGPT plan. Both asked for the exact reply `FAST_OK` and received it.

| Workspace and connection | Requested | Provider report |
|---|---|---|
| Ask Redstein · direct ChatGPT | Fast (`priority`) | HTTP 200 and a completed response with `service_tier: "default"` ([Standard](https://developers.openai.com/api/docs/guides/fast-mode)) |
| Coding · bundled Codex 0.179.0 | Fast (`priority`) | Completed turn. **Unreported** because the App Server did not expose the applied tier. |

Both paths accepted the request. Neither result confirmed Fast processing. The checks used Electron handlers with an in-memory test project and no saved history. They did not exercise the native UI, compare the official app, send an Ultrafast prompt or use a separately billed API key. [Availability varies by model and account](https://learn.chatgpt.com/docs/agent-configuration/speed). Codex can return a bundled catalog.

Offline tests cover catalog refresh, missing and empty tiers, provider identifiers and speed rejections. For an HTTP 400 rejection of `service_tier`, Coding's API connection now preserves the draft and offers a manual retry without exposing provider details. Errors inside an already-open stream were outside this fix.

Run live checks only on user request, with an isolated test prompt. Never infer the applied speed from reply time, retry automatically or switch connections.

## P3.11.9 reply statistics verification

**Historical run.** The local rows used Ollama. Current local chats use [llama.cpp](../setup.md#chat-with-llamacpp). All six live checks returned `STATS_OK`. The displayed output counts and rates matched the provider records. The timings matched the observed first nonempty reply text and completion, measured from Send before display animation.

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

## Local image generation checks

For installation and storage options, see [local image generation](../setup.md#local-image-generation).

**Verification.** Automated tests cover checkpoint selection, mixed-resolution chats, folder references, metadata removal, invalid outputs, cancellation, copying and protection of unsaved Canvas edits. An isolated Windows desktop run verified real SD 1.5 generation in all three storage modes, SQLite contents, folder copies, preview cleanup, reopening after restart and chat deletion.

The built Windows preview also ran Qwen 3.5 9B Uncensored on CUDA with live ComfyUI on an RTX 4070 SUPER. Four SDXL follow-ups produced 1024 × 1024 PNGs and one SD 1.5 follow-up produced a 512 × 512 PNG. Each generated PNG matched the bytes stored in SQLite. The thumbnail and Canvas loaded at the expected resolution. **Download PNG** preserved 1024 × 1024 for the SDXL lighthouse. Qwen stayed loaded throughout each render. These checks used temporary profiles and automated input. Native clipboard copying remains unverified.

A separate framing check used the same GPU, real Qwen replies and live ComfyUI. In fresh chats, **Generate a yellow rubber duck** and **Generate a blue ceramic teapot** each received a text reply followed by **An image of it**. The final four PNGs showed the full requested subject. Both SDXL requests used one wider retry. SD 1.5 needed one render per request and included extra ceramics in the teapot scene. Each chat stored only the selected PNG. Its digest matched the returned image, and Canvas and the thumbnail loaded at the checkpoint’s native size.
