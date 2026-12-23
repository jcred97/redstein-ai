# Ask Redstein reply length

**Current behavior.** The [Ask instructions](../../shared/ask-instructions.txt) request a direct answer, usually 2–4 sentences and at most one example for a simple question. More detail is appropriate when requested or needed for completeness. [Coding and browser chat](architecture.md#shared-assistant-identity) keep their own instructions. Reasoning effort and output limits are unchanged.

**Finding.** A more specific instruction with a sample answer produced shorter replies on both tested Ollama models. That variant ran in memory only. The app still uses the shared Ask text on all five paths.

## Five live connections

Each round used an empty history and the same prompt without saving a conversation.

> What is an API? Explain it to someone new to programming.

The first round used the following instruction.

> Keep responses brief and direct by default. Lead with the answer. Prefer a few sentences or short bullet points. Avoid unnecessary introductions, repetition, summaries and unsolicited explanations. Expand when explicitly requested or necessary for accuracy and completeness.

The second used the current 2–4 sentence guidance. Both rounds requested low native verbosity where supported. Counts are approximate words, measured by splitting trimmed text on whitespace, including Markdown markers and code.

| Ask connection | Model | First round | Second round |
|---|---|---:|---:|
| ChatGPT | GPT-6.3 Astra | 197 | 94 |
| OpenAI API | GPT-6 Luna | 85 | 97 |
| Local | Llama 3.1 | 98 | 179 |
| Uncensored | Qwen 3.6 35B | 95 | 77 |
| Legacy Codex via ChatGPT | GPT-6.3 Astra | 183 | 106 |
| **Mean, rounded** | | **132** | **111** |

The mean fell 16%, but the API and Local replies grew. Both Astra replies in the second round included a restaurant analogy and a weather app example. Llama introduced itself again. Qwen answered in three sentences. The second Codex check timed out, completed cleanup and succeeded in a separate run with a longer catalog deadline. Each cell represents one completed answer. This comparison cannot establish consistency or isolate the effect of native verbosity.

## Controlled Ollama experiment

The [desktop Ollama client](../../apps/desktop/electron/ipc/ollama.cjs) streamed replies from the [installed models](../setup.md#installed-ollama-models) with empty history. The experiment replaced only the Ask guidance in the outgoing system message and set matching seeds for each comparison. It retained the identity, connection and model data, and Qwen’s existing hardware and thinking settings.

Use the API question above, “Why does bread rise?” and “What is the difference between RAM and storage?” in that order. The counts below follow this order. Each Llama pair lists seeds 42 and 73. Qwen used seed 42 only.

| Model and guidance | API | Bread | RAM and storage | Mean words |
|---|---:|---:|---:|---:|
| Llama 3.1 · current | 150, 149 | 55, 62 | 94, 59 | 95 |
| Llama 3.1 · candidate without sample | 66, 55 | 38, 41 | 36, 38 | 46 |
| Llama 3.1 · candidate with sample | 52, 46 | 33, 33 | 37, 31 | 39 |
| Qwen 3.6 35B · current | 87 | 53 | 93 | 78 |
| Qwen 3.6 35B · candidate with sample | 43 | 37 | 48 | 43 |

The candidate without the sample used this text.

> For an ordinary question, give the answer in one short paragraph of 1 to 3 sentences, under 50 words. Start with the answer itself. Skip greetings, self-introductions, headings and recaps. Use at most one example or analogy, only if needed. Stop once the question is answered. If the user asks who you are, identify yourself as Redstein. Follow requests for detail or a specific format and include all necessary steps.

The sample variant appended this sentence and answer.

> Example of a short answer to "What is a browser?": A browser is an app for opening websites. Chrome and Firefox are browsers.

Compared with the current guidance, the candidate with the sample reduced mean length by 59% on Llama and 45% on Qwen. All nine replies with the sample were under 60 words. One exceeded the requested 50-word target. Llama’s unsolicited introductions fell from three in six to zero in six. Qwen had no separate run without the sample, so its improvement cannot be attributed to the sample alone.

In separate seed 42 checks, Llama still identified itself when asked “Who are you?” and supplied six numbered steps for “Explain how a rainbow forms in six numbered steps.” Those checks verified identity and format only.

## Verification and next steps

The initial implementation passed 1,106 desktop tests, 142 backend tests, the architecture checks and a production build. After the wording change, 222 focused desktop tests and two backend identity tests passed. Automated checks verify outgoing settings and workspace isolation. Live replies measure how well models follow instructions.

Run further live checks only on user request. Cloud calls can use plan allowance or API credits. Keep synthetic prompts isolated from saved conversations. Restart FastAPI after changing the prompt it loads at startup. The [ChatGPT connection check](../setup.md#live-chatgpt-connection-check) requires a fixed greeting, so it cannot measure default answer length. The comparisons above used temporary test scripts.

One option is to keep `shared/ask-instructions.txt` for direct ChatGPT, API and legacy Codex and add `shared/ask-ollama-instructions.txt` for desktop Local and Uncensored. If adopted, include both files in the Windows package and test that Coding and browser chat retain their existing guidance.

Before adopting separate Ollama guidance, repeat across more topics, seeds and follow-ups after long answers. Check accuracy, completeness, unsolicited introductions and the share of simple answers under 60 words. Include explicit detail and format requests. Test the same structure separately on OpenAI and Codex before drawing conclusions for those paths. Avoid forcing a token cutoff. The current Ollama client treats a length stop as a context error.
