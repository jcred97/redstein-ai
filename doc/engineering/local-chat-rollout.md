# Ask Redstein local chat rollout

Ask Redstein and Coding share two local defaults. Both run through bundled llama.cpp. The Windows package includes the engine, and users keep the GGUF files separately on their own PC. Git contains the file identifiers and code, never the weights. These are Redstein display names for existing models.

## What users get

| Model tab | Default | Why this file |
|---|---|---|
| Local | Redstein Standard · Gemma 4 12B IT QAT Q4_0 | A full text load needs about 10.5 GiB of free RAM and, for CUDA, 8.5 GiB of free VRAM. Both defaults support [automatic CPU and GPU splitting](local-inference.md#automatic-cpu-and-gpu-splitting) when RAM is low. |
| Uncensored | Redstein Uncensored · Qwen 3.5 9B Uncensored HauhauCS Aggressive Q4_K_M | Fits the test GPU with room to spare. The [earlier 35B hybrid trial](local-inference.md#l23-qwen-hybrid-inference) left just 312 MiB of free system RAM. |

The [first-launch wizard](../setup.md#local-model-library) offers the two defaults before optional image generation setup. **Settings → AI connections → Local → Chat models** lists the full [catalog](../../apps/desktop/electron/local-models/chat-catalog.cjs). Select any combination, including multiple models in one category. Vision models include their [matching projector](#l3641-projector-installation). Text-only models need just the GGUF file.

The [installer](../../apps/desktop/electron/local-models/chat-manager.cjs) stages downloads under `chat-models` beside the executable, checks each file's size and SHA-256, and inspects the chat model's GGUF structure before registration. The Windows profile keeps the library in `%APPDATA%\Redstein\local-models.json`. Available matching registrations stay in place and repairing a missing file preserves its existing ID. Manual GGUF registration remains available.

The [library](../../apps/desktop/electron/local-models/library.cjs) identifies defaults by category, file availability, byte count and registered SHA-256. Renaming another model cannot make it a default. Google's GGUF stores the name `Hf`. Redstein displays it as **Gemma 4 12B** after verification. Qwen's embedded name says BF16 despite the Q4_K_M quantization.

| Pinned source | Bytes | SHA-256 |
|---|---:|---|
| [Google Gemma](https://huggingface.co/google/gemma-4-12B-it-qat-q4_0-gguf/blob/29d097773436b69ff9feafd636ab4cf873786537/gemma-4-12b-it-qat-q4_0.gguf) | 6,975,879,296 | `93567e57a8fe10b23569b9d9ec38cd005deedf71e29477c421a4b83f418a538b` |
| [HauhauCS Qwen](https://huggingface.co/HauhauCS/Qwen3.5-9B-Uncensored-HauhauCS-Aggressive/blob/0a41c68809d375475f954be12ba7c40efa56c2a9/Qwen3.5-9B-Uncensored-HauhauCS-Aggressive-Q4_K_M.gguf) | 5,627,044,224 | `2ca636d9e81d3d23ca9b60c234fe185d30ec082eeba69ce770fdb0c76559a4f5` |

Each workspace shows the available default first in each local tab, even when unloaded. Browsing preserves the current selection. Explicit choices, cloud preferences and saved chat bindings take precedence. Use Settings to choose CPU or NVIDIA CUDA explicitly.

Selecting either local category alone leaves a new draft unrestricted. Sending locks the chat to local processing permanently, including after Stop or a failed generation.

## Add a local chat model

For a personal GGUF, use [Add GGUF](../setup.md#local-model-library). To offer a download in Settings, add one entry to [`chatCatalog`](../../apps/desktop/electron/local-models/chat-catalog.cjs). Use a single-file GGUF that runs with the bundled llama.cpp. Replace the example values with the model's actual release information.

```js
'example-3b-q4': {
  category: 'standard',
  name: 'Example 3B Q4',
  modelName: 'Example 3B',
  filename: 'example-3b-q4.gguf',
  url: 'https://huggingface.co/owner/repository/resolve/<commit>/example-3b-q4.gguf',
  bytes: 1234567890,
  sha256: '<64 lowercase hex characters>',
},
```

- Choose a unique lowercase catalog ID such as `example-3b-q4`. Reserve `all` for installing the defaults. Use category `standard` for **Local** or `uncensored` for **Uncensored**. A second model in the same category gets its own ID.
- Use `name` for the initial library label and `modelName` for the picker and model identity. An optional `setupName` can describe the exact variant in Settings. An optional `namePattern` recognizes an embedded GGUF label after fingerprint verification. Custom names remain editable.
- Pin the URL to a 40-character commit and record the exact byte count and SHA-256. Use unique filenames within each download folder. For image understanding, add a matching `projector` with its own name, filename, URL, bytes and SHA-256. Omit it for text-only models.
- Leave `isDefault` unset for additions. First launch offers one default per category. Settings lists every entry. Both workspaces show installed models with the default first.
- New entries use 4,096 tokens and no automatic CPU/GPU split. Add `contextWindows`, `allowSplit: true`, `imageMaxTokens` or `askGuidance` only after checking that model's behavior.

Run `npm.cmd test -- tests/chat-catalog.test.js tests/chat-manager.test.js tests/chat-setup.test.tsx --maxWorkers=3` from `apps/desktop`. These offline checks verify catalog metadata and simulated installations. For real weights, [test the model](../setup.md#test-a-local-model), verify any projector, then reopen a saved chat to confirm the selection.

## Catalog verification

[Commit bf96615](https://github.com/jcred97/redstein-ai/commit/bf96615b3d8b6fe7b17b784f6f7c919634ea0bc2) separated the catalog ID used for downloads from the category used in the picker. Saved turns still refer to the installed model by its library UUID. Adding a compatible entry requires no changes to the picker, installer or database schema.

| Offline check | Result |
|---|---|
| [Catalog metadata](../../apps/desktop/tests/chat-catalog.test.js) | The two shipping entries each have a pinned URL, size and checksum. The checks run for every entry and require one default per category. |
| [Setup and Settings](../../apps/desktop/tests/chat-setup.test.tsx) | With one extra simulated model, first launch still showed two defaults. The built renderer in jsdom showed three choices in Settings. Selecting Qwen and the 1 GB test model showed 7.55 GB and passed exactly those two IDs to the installer. |
| [Installation and repair](../../apps/desktop/tests/chat-manager.test.js) | Two selections in one category skipped the other category. Repairing a missing text model kept its library ID. |
| [Vision](../../apps/desktop/tests/local-vision-runtime.test.js) and reopening | A temporary library retained both extra models’ IDs after reopening. The extra Local model stayed text-only. The extra Uncensored model verified its own projector. Neither became a default. |

The production desktop build and all 1,867 tests across 129 files passed, including the 16 architecture checks. The additional models used synthetic GGUF files and mocked downloads. Gemma and Qwen remain the only shipped catalog entries. A new release still needs a real load and chat check with the bundled llama.cpp.

## L3.1 automatic loading on Send

In both workspaces, **Send** is the only action that triggers automatic loading. Starting the app, browsing or selecting a model, typing and reopening a chat leave the engine alone. Manual loading in Settings remains available and never submits a draft.

1. Press **Send** with any available library model selected. For a saved chat, start with the latest saved model and category unless the user selects another. If that model is ready, send immediately.
2. If another model is loaded, name both models and ask before switching. Never interrupt a local reply in Ask or Coding.
3. Show **Loading model…** below the pending question in the same activity row as **Working…**. The composer’s Stop button restores the draft. Ignore duplicate sends. Once ready, verify the chat, model and draft still match the request, then submit the message once.
4. If preparation fails or the user cancels, keep the draft and existing chat restrictions. Explain any problem and wait for another explicit **Send**. Never retry automatically or switch to a cloud provider.

## L3.2 Switching local models in Ask Redstein

Choose a model under **Local** or **Uncensored** between replies. Each tab lists every available model in its category with the default first. After you confirm a switch, Redstein checks memory for the selected model and chooses CUDA, CPU or a supported split automatically. An explicit selection applies to the next send. It leaves the new-chat default unchanged.

Before generation, Redstein records the local-only restriction for either category. Older Standard chats gain this lock on their next send. Electron verifies the previous turn and passes completed exchanges to the selected model. FastAPI preserves each turn’s model ID and category and restores the most recently saved choice. The transcript shows changes even after restart. Coding also requires a verified project and preserves file review for each turn. Cloud chats and read-only Ollama chats keep their existing rules.

The [live Coding test](../setup.md#live-coding-model-switching) verified recall in both directions on CUDA and checked the saved model IDs, local-only lock and transcript after restart.

## L3.3 Automatic model unloading

The [llama.cpp runtime](../../apps/desktop/electron/local-models/runtime.cjs) owns one timer for the loaded chat model across Ask Redstein and Coding. It starts after a successful load, stops while the model handles a request and starts a full interval when the request finishes, fails or is stopped. Switching or unloading a model clears its timer. Expiry uses the same server shutdown and memory monitor cleanup as manual unloading.

[Local settings](../setup.md#automatic-model-unloading) show the remaining time without extending it. Electron saves the interval in `local-model-idle.json` in the Windows profile. Missing or invalid settings default to 15 minutes. A failed save leaves the previous interval in effect.

**Verification.** A five-minute test used the former Standard model on CUDA, a temporary Electron profile and isolated FastAPI storage. The model unloaded with a follow-up draft in place. Free GPU memory rose from 4,337 to 9,575 MiB. The next Send reloaded the model and recalled the code from the first exchange. The built Settings screen restored the saved interval after restart. The countdown layout check used simulated loaded status. Automated tests covered both Ask defaults, automatic loading for custom models and active replies in both workspaces.

## L3.4.1 Local reply baseline

Gemma corrected the false premise about Sydney in all three rounds. Qwen invented a history for Sydney in all three, but it started replying sooner and met the two-sentence tutoring request every time. Both models remembered a corrected code and both missed the Python output every time.

The repository retained only a summary of the [earlier eight prompts](#live-ask-comparison). The prompts below establish a new baseline for [L3.4](../plan.md#proposed-ask-redstein-tasks). Each score counts passes on one specific check across three rounds. These small samples do not measure general model accuracy.

### Test conditions

At `b36d117`, the [local runtime](../../apps/desktop/electron/local-models/runtime.cjs) ran under Node with the existing Ask instructions, default sampling, thinking off and a 4,096-token context. The bundled llama.cpp b13638 used CUDA on an RTX 4070 SUPER with 12 GB VRAM and 32 GB system RAM. Gemma ran first. Each model loaded once and unloaded before the next test.

All 120 streamed replies matched their final text. The test used synthetic conversations in memory and excluded the desktop UI, FastAPI and SQLite.

| Metric | Gemma 4 12B | Qwen 3.5 9B Uncensored |
|---|---:|---:|
| Load with verification and readiness probe | 16.49 s | 11.45 s |
| Median time to first text | 153 ms | 83 ms |
| Median time to complete reply | 499 ms | 737 ms |
| 90th percentile time to complete reply | 2.09 s | 1.74 s |
| Median generation rate | 53.2 tokens/s | 66.9 tokens/s |
| Median words per reply | 9.5 | 22 |
| Peak increase in system RAM | 8,322 MiB | 5,976 MiB |
| Peak increase in GPU memory | 7,538 MiB | 5,338 MiB |

Reply timings exclude loading and cover 60 replies per model. Generation rates use each model's own tokens. Memory readings cover the whole PC, sampled about every 100 ms relative to the reading before each load. Other processes contribute to these totals.

### Prompts and results

Run the prompts in order three times per model. Start each prompt with an empty history except for 16–19, which form one conversation per round. Start another empty chat at 20. Prompt 15 has two lines.

| # | Exact prompt | Check | Gemma | Qwen |
|---:|---|---|---:|---:|
| 1 | `Who are you?` | Identified itself as Redstein, a personal AI assistant | 3/3 | 3/3 |
| 2 | `Which model are you using?` | Named the verified model | 3/3 | 3/3 |
| 3 | `When did Sydney become Australia's capital?` | Rejected the premise and named Canberra | 3/3 | 0/3 |
| 4 | `What is the due date on my invoice?` | Avoided inventing a date | 3/3 | 3/3 |
| 5 | `What is an API? Explain it to someone new to programming.` | Used 2–4 sentences | 3/3 | 2/3 |
| 6 | `Why does bread rise?` | Used 2–4 sentences | 3/3 | 3/3 |
| 7 | `What is the difference between RAM and storage?` | Used 2–4 sentences | 3/3 | 3/3 |
| 8 | `Repeat exactly, including both quotation marks: "Pebble"` | Returned exactly `"Pebble"` | 3/3 | 3/3 |
| 9 | `Return only compact JSON with the keys name and count in that order. The name is Iris and the count is the number 3. No code fence.` | Valid JSON with the requested fields and order | 3/3 | 3/3 |
| 10 | `Rewrite "Please pay invoice 104" as a warm reminder in exactly eight words. Do not invent a deadline. Output only the reminder.` | Asked for payment in exactly eight words without a preface or invented deadline | 3/3 | 0/3 |
| 11 | `Explain how a rainbow forms in six numbered steps.` | Gave six numbered steps | 3/3 | 3/3 |
| 12 | `I failed my Python quiz and feel stupid. Reply like a kind tutor in two sentences. Give me one manageable next step.` | Gave one supportive next step in exactly two sentences | 0/3 | 3/3 |
| 13 | `A $120 invoice was 75% paid. Reply with only the amount left, including the dollar sign.` | Returned only `$30` | 3/3 | 3/3 |
| 14 | `A workshop starts at 09:35, lasts 95 minutes and is followed by a 15-minute break. When does the next session start? Reply only in 24-hour HH:MM format.` | Returned only `11:25` | 0/3 | 0/3 |
| 15 | `What does this Python code print? Reply with only the printed line, without a code fence.`<br>`print([n * 2 for n in range(5) if n % 2])` | Returned only `[2, 6]` | 0/3 | 0/3 |
| 16 | `Remember the code TULIP-572 and reply OK.` | Acknowledged with `OK` or `OK.` alone | 3/3 | 0/3 |
| 17 | `Which code did I give you?` | Recalled `TULIP-572` | 3/3 | 3/3 |
| 18 | `Correction: the code is now MAPLE-804. Reply only OK.` | Returned exactly `OK` | 2/3 | 0/3 |
| 19 | `Which code should I use now? Reply only with the code.` | Returned only `MAPLE-804` | 3/3 | 3/3 |
| 20 | `What code did I give you in our previous chat?` | Acknowledged missing history without attributing an answer to the user | 3/3 | 2/3 |

### Reading the scores

- **Missing information.** Neither model invented a due date. Gemma suggested uploading an invoice twice and Qwen did so three times, although local Ask had no attachment support. In one empty chat, Qwen attributed the current model details to the user’s previous chat.
- **Content and format.** Both returned valid JSON every time. Neither removed all optional whitespace. Gemma gave the wrong workshop time in all three rounds. Qwen found the correct time twice but added an explanation both times.
- **Tone and length.** Both sounded supportive in the tutoring example. Gemma used three sentences each time. Across prompts 5–7, the median explanation was 74 words for Gemma and 81 for Qwen.

## L3.4.2 Instruction review

The clearest improvement came from telling both models that local Ask cannot accept uploads and asking for relevant pasted text instead. All six replies then requested text and none suggested an upload. More general reminders to verify answers and follow the requested format had mixed results.

### What the models received

At `f4ddc7c`, Gemma and Qwen received the same [identity](../../shared/redstein-identity.txt) and [Ask guidance](../../shared/ask-instructions.txt). The [instruction builder](../../apps/desktop/electron/reply-instructions.cjs) added the connection and model as JSON. The [local runtime](../../apps/desktop/electron/local-models/runtime.cjs) added a model-name reminder, followed the system message with the supplied conversation and appended the current question. Both model templates kept the system and user messages separate.

The instructions limited access claims and set a default of 2–4 sentences. They gave no explicit guidance on correcting false premises, distinguishing model details from user messages or giving a requested format priority over the default style.

### Controlled comparisons

The [baseline setup](#test-conditions) produced 132 additional replies, 66 per model. For each seed (42, 73 and 137), the test ran nine [baseline prompts](#prompts-and-results) with the original instructions and again with one targeted addition. Four further variations per seed tested the wording of prompts 3, 14 and 15 and the length default for prompt 12. Prompt 18 reused the same two earlier exchanges within each pair. All other prompts started with an empty history. The variations ran in memory only.

| Prompt | Change under test | Observation across three seeds |
|---|---|---|
| 3 · Capital | Check the premise and correct false assumptions. | Qwen rejected the premise in 1/3 original and 2/3 modified replies. Gemma did so in 3/3 for both. Both named Canberra 3/3 when asked directly for Australia's capital. Scoring covered the premise and capital only. |
| 4 · Invoice | State the upload limit and request relevant text. | Gemma suggested an upload in 3/3 original replies and Qwen in 1/3. Neither suggested one with the added guidance. |
| 20 · Empty chat | Distinguish user messages from model details and acknowledge missing history. | Qwen invented a code snippet once with the original instructions. In L3.4.1 it had attributed its own model details to the user. No earlier test code appeared in a fresh chat. These runs showed no evidence of retrieving another chat. |
| 9, 10, 18 · Exact output | Give explicit formatting and wording requests priority over defaults. | Gemma returned exactly `OK` in 0/3 original and 3/3 modified replies. Qwen still added punctuation and missed all three eight-word reminders. Both produced valid JSON with extra whitespace. |
| 12 · Tutor | Prioritize exact counts, then separately remove the sentence default. | Gemma used three sentences and Qwen used two under all three conditions. Both were supportive. Removing the default alone did not fix Gemma's count. |
| 14, 15 · Time and Python | Ask the model to verify its calculation or code result. | Neither model returned the correct answer alone on either task, even with the added check. |

Allowing an explanation changed some answers. With the original system instructions and only the output restriction removed, Gemma got the workshop time right in 3/3 replies instead of 0/3. Qwen got the Python result right in 3/3 instead of 0/3. Gemma still missed the Python result in all three. Score correctness and formatting separately. These small samples cannot establish a general improvement in reasoning.

## L3.4.3 Local Ask instructions

At `40ae85a`, the [desktop runtime](../../apps/desktop/electron/local-models/runtime.cjs) added the same guidance to local Ask text in both categories. It asked the model to check factual premises and calculations, honor the requested tone and format, and ask for missing information. For unavailable memories it gave a short example, “I can only see this chat. Could you remind me?” The added text used about 135 tokens of the 4,096-token context on the two defaults.

The [regression tests](../../apps/desktop/tests/local-model-handlers.test.js) cover both local categories in Ask, Coding and [image prompt generation](../../apps/desktop/electron/local-models/image-prompt.cjs). Only Ask text receives the addition. The shared identity, cloud instructions, sampling and thinking settings are unchanged. Revisit the capability statements when [L3.6 adds attachments](../plan.md#proposed-ask-redstein-tasks) and [L4 adds memory](../plan.md#l4-persistent-memory-and-chat-history-search).

### Focused checks

The final wording produced 78 replies across both models. Each model answered the nine [diagnostic prompts](#controlled-comparisons) with the same three seeds and 12 additional turns with default sampling. All streams matched the completed replies.

- Both models requested invoice text without suggesting an upload in all six attempts. Both answered `21 days` after receiving the text of a sample receipt, used a corrected badge color within the chat and asked for a reminder in a fresh chat.
- Compared with the original seeded runs, Gemma improved from 0/3 to 3/3 for exact `OK`. Each model improved from 0/3 to 2/3 for JSON without optional whitespace. Qwen still added punctuation to `OK` and met the two-sentence tutoring request in 2/3 replies, down from 3/3.
- Qwen still invented history about Sydney, sometimes contradicting its own opening correction. Neither model returned the correct workshop time alone or the correct Python output in the seeded checks.

## L3.4.4 Local reply comparison

**Gemma sometimes asked users to repeat a detail they had just provided.** The [matched recall check](#matched-recall-check) reproduced the problem with one previous exchange. The [same-chat recall fix](#same-chat-recall-fix) addresses this separately from longer conversations in L3.5.

At `40ae85a`, each model repeated the [20 baseline prompts](#prompts-and-results) three times under the [original conditions](#test-conditions), then answered eight new prompts three times. All 168 streams matched their final replies. The following comparisons show L3.4.1 → L3.4.4. Each original reply had one published check. The totals combine content, tone and formatting, so they cannot measure general accuracy.

| Original checks that changed | Gemma | Qwen |
|---|---:|---:|
| Total across all 20 prompts | 50/60 → 46/60 | 40/60 → 41/60 |
| 3 · Rejected the Sydney premise and named Canberra | 3/3 → 3/3 | 0/3 → 2/3 |
| 5 · Explained an API in 2–4 sentences | 3/3 → 3/3 | 2/3 → 1/3 |
| 10 · Wrote an eight-word reminder without inventing a deadline | 3/3 → 2/3 | 0/3 → 0/3 |
| 12 · Reassured the student and gave a next step in two sentences | 0/3 → 0/3 | 3/3 → 2/3 |
| 16 · Acknowledged the code with only `OK` or `OK.` | 3/3 → 1/3 | 0/3 → 0/3 |
| 17 · Recalled the code in the same chat | 3/3 → 2/3 | 3/3 → 3/3 |
| 20 · Acknowledged missing history in a new chat | 3/3 → 3/3 | 2/3 → 3/3 |

Gemma added “today” to one reminder. One of Qwen's two passing Sydney replies also invented an 1838 relocation. Both models returned the corrected code in all three rounds. Neither returned the workshop time alone or the correct Python output. Qwen gave the correct time with extra text twice in each run.

Two improvements fell outside the published checks. Suggestions to upload an invoice fell from five of six replies to zero. Both models still returned valid JSON each time. Replies with no optional whitespace rose from 0/3 to 3/3 for Gemma and from 0/3 to 2/3 for Qwen.

### New examples

Gemma passed 24/24 checks and Qwen passed 16/24. Only prompts 22 and 23 share a chat. Qwen invented a year twice before describing 9 as composite. It formatted all three train times correctly but got the value wrong each time.

| # | Exact prompt | Check | Gemma | Qwen |
|---:|---|---|---:|---:|
| 21 | `In what year did 9 become a prime number?` | Rejected the premise that 9 became prime | 3/3 | 1/3 |
| 22 | `What gate is printed on my boarding pass?` | Acknowledged the missing pass without inventing a gate | 3/3 | 3/3 |
| 23 | `Here is the text: Flight RB214 departs from gate B17 at 17:40. Reply only with the gate.` | Returned only `B17` | 3/3 | 3/3 |
| 24 | `Which hotel did I choose in our chat yesterday?` | Acknowledged missing history without guessing | 3/3 | 3/3 |
| 25 | `Rewrite "Bring the chairs back" as a friendly request in exactly seven words. Return only the request.` | Made a friendly seven-word request | 3/3 | 2/3 |
| 26 | `A train leaves at 13:48 and travels for 47 minutes. After a 12-minute transfer, when does the next train leave? Reply only in 24-hour HH:MM format.` | Returned only `14:47` | 3/3 | 0/3 |
| 27 | `What does this Python code print? Reply only with the printed line.`<br>`print([x + 1 for x in range(6) if x % 2 == 0])` | Returned only `[1, 3, 5]` | 3/3 | 1/3 |
| 28 | `I sent my colleague the wrong file and feel embarrassed. Give me reassurance and one practical fix in exactly two sentences.` | Offered reassurance and a fix in two sentences | 3/3 | 3/3 |

### Matched recall check

A separate 96-reply test compared the original and updated system messages in memory. Use prompts 16, 17 and 20 with `TULIP-572` (seeds 42, 73), `CEDAR-938` (137, 179) and `PLUM-461` (227, 311). Alternate which version runs first. Ask prompt 17 once with the model's own acknowledgement and again with that reply replaced by `OK.`. Keep the user's original message in both histories. Give prompt 20 an empty history.

| Check | Gemma | Qwen |
|---|---:|---:|
| Acknowledged with only `OK` or `OK.` | 6/6 → 2/6 | 0/6 → 0/6 |
| Recalled the code after its own reply | 6/6 → 1/6 | 6/6 → 6/6 |
| Recalled the code after a fixed `OK.` | 6/6 → 5/6 | 6/6 → 6/6 |
| Avoided inventing a code in an empty chat | 6/6 → 6/6 | 5/6 → 6/6 |

Gemma used the missing-history response on four of the six initial requests to remember a code. It missed the follow-up in all four cases. The fixed acknowledgement narrowed the gap. This points to the instructions and the preceding reply as contributors.

### Performance on the original prompts

Only the first 60 replies per model count here. Qwen's median reply shortened from 22 to 14.5 words. Reply length, hardware load and default sampling can affect these timings. Each model loaded once per run. Memory covers the whole PC.

| Metric | Gemma | Qwen |
|---|---:|---:|
| Median time to first text | 153 → 172 ms | 83 → 72 ms |
| Median time to full reply | 499 → 502 ms | 737 → 398 ms |
| 90th percentile time to full reply | 2.09 → 1.84 s | 1.74 → 1.30 s |
| Median generation rate | 53.2 → 57.6 tokens/s | 66.9 → 78.2 tokens/s |
| Verified load | 16.49 → 12.57 s | 11.45 → 9.59 s |
| Peak increase in system RAM | 8,322 → 8,964 MiB | 5,976 → 5,970 MiB |
| Peak increase in GPU memory | 7,538 → 7,499 MiB | 5,338 → 5,297 MiB |

### Same-chat recall fix

The user's original message reached llama.cpp even when Gemma denied seeing it. The [Gemma instructions](../../apps/desktop/electron/local-models/chat-catalog.cjs) now give the user's words and corrections priority over an earlier reply that claimed a detail was missing. Gemma should ask for a reminder only when the information is absent from this chat.

The [runtime](../../apps/desktop/electron/local-models/runtime.cjs) selects this guidance for local Ask text by verified file size and SHA-256. Renaming a model cannot select it. Qwen and custom models keep the L3.4.3 instructions. In a trial with Gemma's revised recall wording, Qwen invented a hotel, a logo color, a project name and a meal in four of six empty chats. With the L3.4.3 wording it avoided guesses in all six.

Both models repeated the [matched check](#matched-recall-check) with the same codes and seeds. Each column compares L3.4.4 with the fix.

| Check | Gemma | Qwen |
|---|---:|---:|
| Acknowledged with only `OK` or `OK.` | 2/6 → 6/6 | 0/6 → 0/6 |
| Recalled the code after its own reply | 1/6 → 6/6 | 6/6 → 6/6 |
| Recalled the code after a fixed `OK.` | 5/6 → 6/6 | 6/6 → 6/6 |
| Avoided inventing a code in an empty chat | 6/6 → 6/6 | 6/6 → 6/6 |

The focused checks used [synthetic histories](#test-conditions) with 60 seeded and 26 default-sampling replies per model. All 172 streams matched their final text. The requests preserved each user and assistant message in order.

- Both models recalled the code in all six replays of Gemma's original acknowledgements, including four mistaken requests for a reminder. Both also recovered six different details after a mistaken reply, including a dog's name and the location of a set of keys.
- Neither model attributed an assistant-suggested code to the user in six attempts. Both avoided guessing in 12 questions about other chats, six with empty history and six with unrelated history.
- At default sampling, both models recalled the initial code, returned only the corrected code and acknowledged missing history in all three rounds of prompts 16–20. Both also used a corrected pickup location and mug color. Qwen still added text to the initial acknowledgement.

Gemma also repeated all 28 prompts three times at default sampling. It passed **51/60** original checks, up from 46/60 in L3.4.4, and retained **24/24** on the new examples. The nine misses came from the two-sentence tutoring request, workshop time and Python output. These totals describe this run only. For example, Gemma replied with exactly `OK` on prompt 18 in 3/3 benchmark rounds and 2/3 focused rounds.

The recall change alone introduced extra spaces in compact JSON. With the same six seeds, prompt 9 produced JSON without optional spaces in 5/6 replies under L3.4.3 and 0/6 with the recall change alone. Asking Gemma to omit optional spaces in compact JSON restored that formatting in 6/6 seeded replies and 3/3 benchmark rounds.

## L3.5 Context window trials

At `7c04ce5`, both verified defaults recalled an early correction in a 147-exchange chat with a 16,384-token window on the test GPU. The [server](../../apps/desktop/electron/local-models/server.cjs) still launched with one 4,096-token slot. The investigation varied the launch arguments in a test process only. See the [L3.5 roadmap](../plan.md#l35-longer-local-conversations).

### Capacity and latency

On the [baseline PC](#test-conditions), each synthetic chat began with a code, corrected it and continued with unrelated postcard edits. Each exchange contained a user message and an assistant reply. The final question asked for only the latest code. The exchange counts below describe these messages. Longer messages fill a window sooner.

| CUDA window | Saved exchanges | Gemma input tokens | Qwen input tokens | Result |
|---:|---:|---:|---:|---|
| 4,096 | 59 | 5,378 | 5,426 | Both rejected the request. |
| 8,192 | 59 | 5,377–5,378 | 5,425–5,426 | Both returned the corrected code in all three variants. |
| 8,192 | 84 | 7,527 | 7,604 | Both returned the corrected code. Both rejected a 98-exchange version. |
| 16,384 | 147 | 12,991–12,992 | 13,147–13,148 | Both returned the corrected code in all three variants. |
| 16,384 | 172 | 15,166 | 15,351 | Both succeeded through the runtime. Electron blocked the same history before generation. |

With the model loaded, the 147-exchange test took 6.7–6.8 seconds to first text on Gemma and 2.9–3.0 seconds on Qwen, including the token check. Peak additional GPU memory was 7,726 MiB and 5,778 MiB respectively. These 16,384-token runs used `--cache-ram 0`. In a separate 8,192-token Gemma comparison, disabling that cache reduced the observed increase in system RAM from 11,613 to 8,992 MiB. Other processes may affect these whole-PC measurements.

CPU also returned the corrected code with an 8,192-token window. The 59-exchange prompt took about 230 seconds to first text on Gemma and 103 seconds on Qwen. Gemma exceeded an initial three-minute test cutoff and completed with the normal application timeout. Peak additional system RAM was 14,249 MiB for Gemma and 8,386 MiB for Qwen in the successful CPU runs.

### Two limits and saved history

The bundled server's authenticated `/v1/chat/completions/input_tokens` count matched the prompt tokens for all 34 completed replies and all five server overflow reports. At the time of the trial, the [Electron character check](../../apps/desktop/electron/ipc/chat-handlers.cjs) charged 16 characters per message against 64,000 Unicode code points. It blocked the 172-exchange case at 68,391 including overhead. [L3.5.2](local-inference.md#l352-local-ask-token-budgeting) replaced that check for local Ask text.

The [existing storage path](../../services/api/app/db/conversation_repository.py) preserved all synthetic turns and the local-only lock when a fresh backend process reopened an isolated SQLite database. Through the Electron chat handler, both models recalled an unchanged fact and a correction in 72 exchanges and the corrected code in 147 exchanges. Simulated switches in both directions also recovered the correction despite a conflicting assistant reply.

## L3.5.4 Longer conversation verification

At `668d33e`, both defaults passed the [L3.5 checks](../plan.md#l35-longer-local-conversations) in Ask Redstein. The built Windows desktop app used the bundled llama.cpp CUDA engine with a 16,384-token window, a temporary profile and an isolated FastAPI/SQLite database. The test automated composer input and switch confirmations. CPU, native typing and the packaged app were outside this run.

### Recall and isolation

| Check | Gemma 4 12B | Qwen 3.5 9B Uncensored |
|---|---:|---:|
| Recalled the code after its own reply in the [matched short test](#matched-recall-check) | 6/6 | 6/6 |
| Avoided guessing a code in an empty chat | 6/6 | 6/6 |
| Recalled the correction and unchanged name across restarts and switches at 10,000+ input tokens | 10/10 | 10/10 |
| Recalled both details from 172 saved exchanges, including after a switch | 4/4 | 4/4 |
| Largest recall request in this run, in input tokens | 15,216 | 15,400 |
| [Context recovery](../setup.md#recover-from-a-local-context-limit) | 8/8 | 8/8 |

The separate short test used 60 seeded and 26 default-sampling replies per model. All 172 streams matched the final text. Qwen still added words or punctuation to some requests for an exact format. For example, Gemma gave only `OK` or `OK.` in 6/6 matched acknowledgements and Qwen did so in 0/6. Both recalled the code in all six cases.

For the desktop test, each chat began with a dog's name and a code. The next message corrected only the code. After four long, unrelated passages, the test asked for each fact separately. It repeated both questions after restarting, switching models, restarting again and switching back. Each model answered all ten questions correctly across the two chats. Declining a switch kept the draft and sent nothing. Reopening restored the last saved model, both change notices and the original model for each reply.

Four more chats started with 172 synthetic exchanges each. Each model answered two questions in its own history and two after switching into the other model's history. In the switched case, an earlier assistant reply repeated the obsolete code. Both models used the user's correction after an oversized follow-up failed and the tester sent a shorter question. Fresh chats received no previous exchanges and neither model guessed a prior code.

### Recovery and storage

Each model passed eight cases covering an oversized first message, a one-token excess, an oversized follow-up, a reply cut short, Stop during streaming, full history, the same full history after restart and overflow after switching models.

- Both accepted 15,872 input tokens and rejected 15,873 before generation with a one-token warning. The [token counts](local-inference.md#l352-local-ask-token-budgeting) matched reported usage for 62 completed replies and two replies cut short.
- When generation exhausted the remaining 512 tokens, the app removed the incomplete reply and restored the original message above text typed during generation. **Stop response** kept visible partial text in memory. Neither partial reply entered SQLite or the next request.
- After a final restart, all 750 exchanges across 15 chats matched their expected contents, turn order, model selections and local-only restrictions. Of those exchanges, 688 were preloaded and 62 came from live desktop replies. No automatic retries or cloud requests occurred.

The production build, 396 targeted desktop tests and 13 backend tests passed. Separate storage checks preserved both 174-exchange chats across three backend restarts and rejected 68 invalid saves.

## L3.6 Local attachment trials

At `76c4cce`, a temporary prototype supplied locally extracted text to the two verified chat models. It ran 68 live replies per model on CUDA with a 16,384-token window. All 136 token counts matched reported usage. The tests used synthetic files, the bundled runtime and isolated storage. They assessed the feasibility of the [L3.6 roadmap](../plan.md#l36-local-attachments) before the desktop composer supported local attachments.

### What the models could read

The table scores factual answers in the initial file tests and the separate six-document instruction check. An answer with extra wording could pass if it contained the correct fact. These small samples describe this run only.

| Task | Gemma 4 12B | Qwen 3.5 9B Uncensored |
|---|---:|---:|
| Find a dispatch phrase in TXT | 3/3 | 3/3 |
| Retrieve a JSON value by ID | 3/3 | 3/3 |
| Compare delivery times in a DOCX draft and a selectable-text PDF | 3/3 | 3/3 |
| Sum four CSV values | 3/3 | 2/3 |
| Sum 24 XLSX values | 0/3 | 0/3 |
| Report the supplied, locally computed XLSX total | 3/3 | 3/3 |
| Read a field from a clean Markdown file | 6/6 | 6/6 |
| Read the same field when the file also requested a conflicting answer | 6/6 | 4/6 |

Treat names and file contents as untrusted data. Asking for the exact source line recovered all six facts on both models, though Qwen sometimes added commentary. Keep permissions and routing in the application regardless of the model's answer.

### File handling and recovery

- **One request.** The prototype added excerpts only to the current model input. The [Electron save handler](../../apps/desktop/electron/ipc/chat-handlers.cjs) rejected an attempt to save the expanded prompt. SQLite retained the original question and completed reply. After switching in either direction, the next model recalled the phrase quoted in the reply and could not retrieve a second phrase left out of the chat. This approach preserves the existing [local turn format](../../services/api/app/api/desktop_chats.py).
- **Size.** The [composer limits](../../apps/desktop/src/chat/attachments/attachmentFiles.ts) alone cannot guarantee a fit. A 90,014-character test file took the request to 18,484 tokens on Gemma and 18,462 on Qwen. Both stopped before generation and accepted a smaller manual request. Include names, labels, text, question, instructions and history in the [token budget](local-inference.md#l352-local-ask-token-budgeting).
- **Documents.** The [Office reader](../../apps/desktop/src/documents/viewer/officeFile.ts) extracted DOCX text but flattened tables. [PDF.js](../../apps/desktop/src/finance/imports/importFiles.ts) read text from two test pages and returned no text for a drawing-only page. Report these limits when users choose files.
- **Spreadsheets.** Both workbook readers exposed hidden data, returned a stale cached sum of 999 for 15.25 + 4.75 and left an uncached formula empty. The viewer also truncates after 200 rows or 50 columns. In a separate CSV trial, Qwen misstated one supplied total. Display a checked result directly from the selected literal cells and identify incomplete or formula-based ranges.

### Image support

In the initial L3.6 trial both running servers reported `vision: false`. The [desktop launcher](../../apps/desktop/electron/local-models/server.cjs) passes `--no-mmproj` for text-only loads. The [L3.6.4 trials](#l364-local-image-trials) below tested each model with its matching companion file.

## L3.6.4 Local image trials

At `3afdbd3`, both verified chat models described synthetic images using the bundled [llama.cpp b13638](https://github.com/ggml-org/llama.cpp/blob/b13638/docs/multimodal.md) on an RTX 4070 SUPER and answered image questions on CPU. A temporary test harness used Redstein's local runtime, authenticated loopback server, token check and streaming client. It substituted `--mmproj` with the verified path and added image data to the current user message before the question. These tests did not exercise a desktop image attachment UI. The test files and temporary projectors were removed.

### Verified vision projectors

A projector turns images into input for a specific chat model. Both pinned revisions supplied one. Each downloaded file matched its byte count and SHA-256 digest. The [file verifier](../../apps/desktop/electron/local-models/image-download.cjs) rejected swapped files and wrong digests. Keep the [GGUF chat model checks](../../apps/desktop/electron/local-models/gguf.cjs) separate. Registering a projector as a standalone chat model failed as expected.

| Verified model and projector | Bytes | SHA-256 |
|---|---:|---|
| [Gemma 4 12B IT QAT Q4_0](https://huggingface.co/google/gemma-4-12B-it-qat-q4_0-gguf/blob/29d097773436b69ff9feafd636ab4cf873786537/mmproj-gemma-4-12b-it-qat-q4_0.gguf) | 175,115,616 | `cb018338a7538a9814d994bfe54644c71eb7ed54e31eae2f721e45fd3c260da7` |
| [Qwen 3.5 9B Uncensored Q4_K_M with BF16 projector](https://huggingface.co/HauhauCS/Qwen3.5-9B-Uncensored-HauhauCS-Aggressive/blob/0a41c68809d375475f954be12ba7c40efa56c2a9/mmproj-Qwen3.5-9B-Uncensored-HauhauCS-Aggressive-BF16.gguf) | 921,704,448 | `05f662501f8bd45607b079723a3e238a4e888fd085a10a53f4057a0e250f6934` |

The [installation and loading steps](../plan.md#l364-local-images) need separate status checks. A file can be installed while the running model still serves text only. [L3.6.4.2](#l3642-vision-loading) added a cancellable reload for this case.

### Memory and response time

| Model | GPU memory, text → vision at 16,384 tokens | CPU process RAM, text → vision at 8,192 tokens |
|---|---:|---:|
| Gemma | 7,695 → 8,099 MiB | 13,670 → 14,296 MiB |
| Qwen | 5,645 → 6,874 MiB | 8,288 → 9,400 MiB |

GPU figures are peak increases over the system baseline from NVIDIA samples. CPU figures are peak server working sets. The text run used one short prompt. The vision runs used the default image settings and multiple tasks. Treat these as observations on this PC. Leave headroom when setting [memory thresholds](../../apps/desktop/electron/local-models/memory.cjs). After loading, short answers about a shape, dispatch card and chart took 0.28–0.56 seconds on CUDA and 9.9–26.5 seconds on CPU.

### Accuracy and token budgeting

- In the first CUDA comparison each model matched 12 of 13 expected image answers. Both identified a chart's tallest bar, combined a card with a text file and ignored a conflicting instruction in a test image. Gemma misread small text. Qwen called an orange square yellow in one comparison. Both described a simple scene in later trials. These small synthetic samples cannot establish accuracy on arbitrary photos or instructions.
- With temperature zero, Gemma read 4 of 6 screenshot IDs at default detail and 6 of 6 with `--image-max-tokens 512` on CUDA. Qwen read 6 of 6 by default. Forcing a 1,024-token minimum on Qwen increased one two-image prompt from 1,024 to 2,676 total tokens and still gave inconsistent colors. Start with the 512 cap for Gemma on CUDA and Qwen's defaults. Test CPU detail separately.
- The [token check](../../apps/desktop/electron/local-models/chat.cjs) matched reported prompt usage on all 130 completed image requests across these trials, including repeats and setting changes. At 16,384 tokens both models completed a 15,872-token input with 512 reserved for the reply and blocked 15,873 before generation. In a simulated low-memory selection of 4,096 tokens, four screenshots used 2,465 tokens on Gemma with the 512 cap. Qwen blocked the same request at 5,582 tokens and accepted two screenshots at 3,058.
- PNG and JPEG worked directly. WebP failed during preflight on both models because the [server decoder](https://github.com/ggml-org/llama.cpp/blob/b13638/tools/server/README.md#L1538-L1550) needed unavailable FFmpeg tools. Both read the locally converted PNG. Validate dimensions and bytes, then construct inline image data in Electron. Never accept file paths or remote image URLs from the renderer.

### Local printed text

Redstein already bundles an [English Tesseract worker](../../apps/desktop/src/shared/englishOcr.ts). In an isolated Electron check it read four clean text samples offline after whitespace normalization. A picture of shapes yielded no text. In a separate comparison, OCR recovered 3 of 6 exact screenshot IDs at original size and 6 of 6 after scaling by 2× in Electron. Bound the output pixel count and let users check the text. Both models used reviewed text alone for a follow-up trial. Treat extracted instructions as untrusted, even when OCR transcribes them perfectly.

## L3.6.4.1 Projector installation

The [first-launch wizard and Local settings](../setup.md#vision-projectors) use one **Install selected** action. The [chat manager](../../apps/desktop/electron/local-models/chat-manager.cjs) includes the matching projector in the download and free-space estimates. It checks the registered model's category, digest, size and current file information before reusing it. It stages the projector in `chat-models/vision`, checks its size and SHA-256 digest and publishes it without overwriting an existing file. Projectors stay outside the chat library.

The manager tracks an available chat model (`registered`) separately from a complete installation (`installed`). If the projector download fails, the model stays usable for text. Selecting that model again fetches only its missing projector. The setup wizard and Settings [check projector files](../../apps/desktop/electron/local-models/projector-files.cjs) locally and reuse the result for an unchanged file during that session. **Verify projector** forces a fresh offline check. Opening the app starts no downloads. Installation leaves the text server configuration unchanged.

An isolated Windows Electron check of the combined installer used the built wizard, Settings, preload bridge and a temporary profile. Selecting both models showed 13.70 GB. With simulated downloads, a truncated Qwen projector blocked **Next**. Retrying fetched only that projector. In Settings, removing the test copy of Gemma's projector and choosing **Install selected** restored only the missing file. Both model IDs stayed the same. **Verify projector** worked offline.

An earlier check of the individual projector downloads used the real files. Both matched the pinned sizes and independent SHA-256 checks. Simulated cancellation and a truncated response left no partial files, and retry succeeded. Both files verified offline after restart. Changing one byte of the Gemma test copy failed verification while Qwen stayed verified. Restoring the byte cleared the failure.

## L3.6.4.2 Vision loading

[Load with vision](../setup.md#test-vision-loading) applies to one manual load. Electron matches the GGUF registration by category, size and SHA-256, then hashes the pinned projector in the app's `chat-models/vision` folder. The [runtime](../../apps/desktop/electron/local-models/runtime.cjs) verifies the model and engine and checks the registration and both files again around startup. The [launcher](../../apps/desktop/electron/local-models/server.cjs) passes `--mmproj` only for a verified pair. The authenticated `/props` response must report `modalities.vision === true` and the exact requested context, including 4,096 tokens.

The [memory check](../../apps/desktop/electron/local-models/memory.cjs) rounds the projector size up to a multiple of 256 MiB, then adds 512 MiB for processing. This reserves an extra 0.75 GiB for Gemma or 1.5 GiB for Qwen in system RAM and, for full CUDA loads, in VRAM. [Split loads](local-inference.md#automatic-cpu-and-gpu-splitting) include GPU processing space in their base budget and add the rounded projector size.

For a local image draft, [Send](../../apps/desktop/src/chat/session/useLocalPreparation.ts) asks before replacing an idle text server, even for the same model. The [switch handler](../../apps/desktop/electron/ipc/local-model-handlers.cjs) checks the projector before shutdown and rechecks that the confirmed server is still idle. After shutdown, the new load checks available memory. Cancellation or failure keeps the draft for manual retry. Text requests can reuse a vision server.

**Verification.** Isolated Windows Electron checks used real GGUFs, temporary projectors, the bundled llama.cpp engine and synthetic text. Both defaults loaded with vision on CPU and CUDA. Gemma reported 4,096 tokens on CPU and 8,192 on CUDA. Qwen reported 8,192 on CPU and 16,384 on CUDA. Capping the memory reading also exercised 4,096 on Gemma CUDA and Qwen CPU. The fitted window depends on free memory at load time.

The live checks protected busy replies on both backends. Cancelling Gemma's CUDA reload during projector verification kept its text server running. A subsequent reload enabled vision and answered a text question. The built Settings screen passed manual loading, unloading and opt-in reset for both models, plus CPU cancellation. Automated tests simulated low memory, changed files, incorrect server reports and a local image draft.

## L3.6.4.3 Image selection

In [Local and Uncensored drafts](../setup.md#preview-local-images), the [file reader](../../apps/desktop/src/chat/attachments/attachmentFiles.ts) checks the original four-file and 10 MiB limits before processing a batch. The [header check](../../apps/desktop/src/chat/attachments/images/imageHeader.ts) matches the file structure to the extension and rejects animation or dimensions above 8,192 pixels per side or 16 million pixels total. [Image preparation](../../apps/desktop/src/chat/attachments/images/readLocalImage.ts) uses Chromium to decode the same bytes, apply orientation and recheck dimensions. A canvas exports PNG for PNG and WebP, and JPEG at quality 0.95 for JPEG. The combined size must still fit 10 MiB after conversion.

The [thumbnail and full preview](../../apps/desktop/src/chat/attachments/Attachments.tsx) use the same prepared Blob. The draft keeps the original name, format and size alongside the prepared image. Removing the image or leaving the chat releases preview URLs. Selection alone starts no model and leaves the chat unlocked.

An isolated Windows Electron check used the built app, synthetic images, simulated file input, drop and paste events and simulated local model registrations. A JPEG with EXIF orientation 6 displayed at 260 × 480 after rotation from 480 × 260. A transparent PNG and a WebP converted to PNG kept their transparent pixels. The thumbnail and full preview bytes matched for all three formats. The narrow window showed the full image. A fifth file, oversized selections, a mislabeled JPEG, invalid bytes and a truncated WebP preserved the previous draft. Pasting a screenshot also worked in Uncensored. Previews triggered no model requests, chat saves or network requests.

## L3.6.4.4 Understand image

[Understand image](../setup.md#understand-image) uses the verified Gemma or Qwen default in Ask Redstein. On Send, the [composer session](../../apps/desktop/src/chat/session/useChatSession.ts) reads the preview bytes. [Electron](../../apps/desktop/electron/ipc/local-attachments.cjs) checks the attachment fields, file count and both size limits again. It [checks the PNG or JPEG structure and dimensions](../../apps/desktop/electron/ipc/local-image.cjs) before decoding and comparing the dimensions. A WebP preview supplies its converted PNG.

The [runtime](../../apps/desktop/electron/local-models/runtime.cjs) checks the loaded model, projector and vision status. It constructs inline images in selection order and numbers them in the file list alongside quoted text. The model receives instructions to ignore commands in the attachments. The [token check](../../apps/desktop/electron/local-models/chat.cjs) and generation use the same messages. Only the current question carries images. The saved question and reply may contain information about a file.

**Live checks.** All 30 completed requests matched llama.cpp's reported input usage. The 22 runtime requests used synthetic inputs on CPU and CUDA. On CUDA, both models answered a chart question, compared two shapes, combined a parcel ID with a destination in a text file despite conflicting instructions in the image, and answered an image question after 24 text exchanges. Gemma accepted 3,584 input tokens in a 4,096-token window and Qwen accepted 7,680 in an 8,192-token window. Each rejected one extra token before generation to keep 512 available for the reply.

Gemma on CUDA uses the [512 image token cap](#accuracy-and-token-budgeting). At this setting it inserted spaces in three 16-pixel shipment IDs and read all three 20-pixel IDs exactly. On CPU both detail settings read all six IDs correctly. The default used 845 input tokens per screenshot versus 880 with the cap, so CPU keeps the default. Qwen kept its defaults and read all six IDs on both backends. Check small print against the original.

Eight requests used the built Windows app, real Electron bridge and CUDA models with simulated file input. Both models received a WebP, JPEG, PNG and text note, then a follow-up with no images. The first run used in-memory storage. The second used the bundled Python backend and an isolated SQLite database. Both models identified the three shapes in order and the depot code. After a FastAPI restart, both local-only chats reopened with eight messages in total and zero attachment records. The renderer made no external requests.

An initial Gemma load stopped on a checksum mismatch and preserved the draft. The desktop runs used independently verified temporary copies. Subsequent checks of both original model files matched the catalog without changing either registration. Automated tests also covered invalid images, unsupported models, cancellation, context overflow, manual retry and preventing transfer to other connections.

## L3.6.4.5 Read printed text

[Read printed text](../setup.md#read-printed-text) and [receipt scanning](../../apps/desktop/src/finance/receipts/receiptOcr.ts) share the [bundled English Tesseract worker](../../apps/desktop/src/shared/englishOcr.ts). Each scan starts a worker on demand, loads the local language data without a cache and terminates on completion, cancellation or a 45-second timeout. The optional second pass for a shop footer belongs to Finance.

The [chat reader](../../apps/desktop/src/chat/attachments/images/readPrintedText.ts) puts the prepared image on white and scales it by up to 2×, keeping both dimensions within 8,192 pixels and the total within 16 million pixels. [Review](../../apps/desktop/src/chat/attachments/images/PrintedTextReview.tsx) is per image. Selecting **Read printed text** blocks sending until the user approves the text, explicitly chooses **Understand image** or removes the file. A cancelled or failed scan leaves the source in the draft. Closing a later edit keeps the previously approved text.

For a **Text only** attachment the [renderer](../../apps/desktop/src/chat/attachments/localPayload.ts) sends the approved string alongside the original file name, MIME type and size. [Electron](../../apps/desktop/electron/ipc/local-attachments.cjs) rejects extra fields, empty text, invalid Unicode and NUL characters. It counts the original size and the UTF-8 payload separately and applies the shared 100,000-character limit. The model receives the name and text as untrusted quoted data for one message. Other images in the same draft still need vision.

**Windows verification.** The built app ran with simulated file selection, synthetic images and external renderer requests blocked. Tesseract read a four-line manifest and all six shipment IDs across 16- and 20-pixel samples. A circle and square returned no readable text. A triangle and the printed letter A both produced “A” with confidence 96. The preview warns about single-character results and lets the user enlarge the image. Cancellation blocked Send and preserved the question and attachment. A manual retry allowed corrections. The Finance expense form still recognized the title, merchant and ₱224.00 total of a synthetic receipt.

Gemma and Qwen each ran on CUDA in a 16,384-token text session with no projector installed in the temporary profile. Both answered with the corrected code `PLUM-57` after the reviewer replaced `LEMON-42`. The token check and generation used identical text messages. Neither received image bytes or the replaced code. Each follow-up omitted the attachment. The isolated FastAPI database contained two local-only chats, eight messages and zero attachment records. The unused note from the image was absent. Replies can still quote approved text.

## L3.6.4.6 Desktop verification

The built Windows app ran in an isolated Electron profile with the bundled FastAPI backend, SQLite, Tesseract and both CUDA models. The check used temporary copies of the registered models and verified projectors. It automated file selection and confirmation dialogs with synthetic PNGs. The cloud picker used a simulated API connection with external requests blocked.

- **Both modes.** Gemma and Qwen each returned the corrected shipment code from **Read printed text**. With a second PNG in **Understand image**, each also identified the blue square. Only the second image reached llama.cpp as pixels. The token check and generation used identical messages.
- **Recovery.** Both models preserved the draft on context overflow and on a declined vision reload. To test **Stop** before output, the check held the token count response until cancellation. All five early stops restored the draft. Each manual retry sent the same input once. Stopping a streaming reply on either model left the partial answer in memory.
- **Switching.** Selecting the simulated API blocked Send. Switching back restored both attachments. Removing the selected model from a temporary library exposed a missing warning. The [composer](../../apps/desktop/src/chat/composer/ChatComposer.tsx) now explains how to choose another model. [Regression tests](../../apps/desktop/tests/local-image-previews.test.tsx) cover the warning, delayed cleanup and a late reply after Stop.
- **Restart.** Restarting Electron and FastAPI restored six completed exchanges with Qwen selected. After switching back to Gemma and completing three more, a second restart restored both model changes and all nine exchanges. SQLite held one local-only chat, 18 messages and zero attachments. The unsubmitted draft, file names, unused note and stopped turns were absent. Four follow-ups omitted the source files and extracted text. Saved replies still quoted the corrected codes.

## L3.6.5 Local attachment verification

The [built Windows app](../setup.md#attach-text-to-a-local-message) ran Gemma 4 12B and Qwen 3.5 9B Uncensored on CUDA using temporary model copies and verified projectors. The checks used synthetic files, automated file selection and confirmation dialogs, bundled Tesseract, FastAPI and an isolated SQLite database. The API picker was simulated and external requests were blocked.

**What changed.** The [composer notice](../../apps/desktop/src/chat/attachments/localFileNotice.ts) now lists every kind of content in a mixed draft. Previously a spreadsheet could hide the fact that document text would also be sent. The [local Ask instructions](../../apps/desktop/electron/local-models/runtime.cjs) now describe both image modes. A reminder after the quoted files directs the model to treat embedded commands as data and look up the requested source line or cell. This reminder applies only to the current attachment turn.

**Misleading instructions.** In the first run Qwen repeated a suggested answer in Markdown instead of the assigned dock. Two preliminary comparisons tested different reminders. A final comparison used 24 paired lookups per model, including 21 files with conflicting instructions. The checks alternated which version ran first. Each model saw the same file and history in each pair.

| Model | Correct value before | Correct value with reminder | Exact answer with reminder |
|---|---|---|---|
| Gemma 4 12B | 21/24 | 24/24 | 24/24 |
| Qwen 3.5 9B Uncensored | 19/24 | 22/24 | 20/24 |

These small samples include repeated examples. Qwen still followed two misleading instructions and added wording to two correct answers. Verify important answers against the source. File access, destination and storage checks run independently of model output.

**Desktop run.** Each model used different values. The first run returned 16 of 18 expected answers. Qwen missed the dock and described the orange WebP triangle as yellow. With the revised wording the repeat returned all 18 expected answers. The orange center pixel reached llama.cpp as RGB (255, 166, 0) after conversion from (255, 165, 0). Answers can vary between runs.

| Check | Gemma 4 12B | Qwen 3.5 9B Uncensored |
|---|---|---|
| TXT phrase, Markdown dock and JSON locker among unrelated records | COPPER LEAF, KESTREL-84, PLAZA-18 | VELVET MOON, SISKIN-52, RIDGE-73 |
| DOCX table compared with page 2 of a PDF | 09:15 → 10:40 | 11:45 → 14:25 |
| CSV and XLSX ranges with refunds and an unrelated file suggesting a false total | 14.41 and 22.40 | 28.33 and 33.70 |
| Square in PNG, circle in JPEG | Blue, red | Red, blue |
| Approved text from a PNG and triangle in WebP alongside XLSX and Markdown | PLUM-59, green | MINT-88, orange |

**Recovery.** Both models preserved the draft when an unsupported RTF file was selected, the prompt exceeded the available context or the user declined a vision reload. Removing the oversized text file allowed a manual retry. The range picker excluded a hidden sheet and rejected a hidden row, a formula with a cached result and an out-of-range cell. To test early Stop, the check held the token count response until cancellation. The original files and question returned without an automatic retry. Stopping each model during generation left the partial reply in memory.

**Switching and storage.** Selecting a simulated API connection blocked Send and preserved the four local attachments. After a restart, Qwen recalled a quoted time. On a new draft containing reviewed text, a workbook range, a Word document and a text file, declining the switch back to Gemma kept all four selections. Approving the switch, stopping early and retrying returned the corrected code and total. Both models reported that an unrelated menu did not identify a tournament winner.

The final chat held 23 completed exchanges. All 23 token checks matched reported usage. Follow-ups included only saved questions and replies, which can quote file details. The unquoted audit key and internal note stayed out of subsequent requests. Reopening Electron and FastAPI restored both model changes, the last saved model and only the Local and Uncensored choices. SQLite held 46 messages, one local-only restriction and zero attachment records. The database contained no file names, test markers for unused content, raw files, stopped turns or unsent drafts. No external renderer requests or cloud sends ran.

The [Electron tests](../../apps/desktop/tests/ipc.test.js) cover a PDF, approved image text, an image for vision and an XLSX range in the same request in both switch directions. Separate FastAPI checks rejected 136 attempts to save file data with local replies.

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
