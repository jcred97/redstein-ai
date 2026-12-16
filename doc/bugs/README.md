# Bugs and fixes

The [desktop plan](../plan.md) tracks active development. The legacy browser app is paused.

## Deferred

### BUG-004

**Confirmed in the legacy browser app.** Below 1024 px, the [browser layout](../../apps/web/src/app/page.tsx) stacks Memory below Chat and hides overflow. The fix is deferred while [browser development is paused](../plan.md#development-focus).

With 15 sample memories in Chromium, wheel scrolling could not reveal Memory at 390 × 844, 768 × 1024 or 844 × 390. A simulated swipe also failed at 390 × 844. Tab reached the fields, Save Memory and the last Delete button. At 1440 × 900, both panels were visible and the list scrolled normally.

If web development resumes, allow the page to scroll and Memory to expand on stacked layouts. A temporary CSS preview passed these checks. Repeat them against the implementation and verify that wide screens retain independent panel scrolling.

## Fixed

### BUG-001

**Closing during typing lost part of a completed reply.** With animation enabled, a simulated 10,000-character reply had only 250 characters saved after 1.8 seconds.

[Fix d49bb1e](https://github.com/jcred97/redstein-ai/commit/d49bb1eac4b608e1857c98e6bf103169529ac367) starts the final save on receipt. The same simulation saved all 10,000 characters while 300 were visible. [Desktop regression tests](../../apps/desktop/tests/replies.test.tsx) cover reopening mid-animation and skipping during a delayed save.

### BUG-002

**A failed browser memory save cleared both fields.** Returning HTTP 500 from `POST /api/memory` reproduced the loss of the title and content.

[Fix 61701fc](https://github.com/jcred97/redstein-ai/commit/61701fc8a1ff06e3b043dae5c0a2192742287452) clears the fields only after validating the saved row. One-time simulations checked HTTP errors, network failure and malformed responses. To recheck, submit a sample draft against a mocked failure, confirm both fields survive, then retry successfully and verify the row appears once.

### BUG-003

**Long chats failed when Luna was unavailable.** A simulated provider accepted Sol and rejected Luna. Short chats worked, but a 12-turn chat with no cached summary failed before Sol received the question. Both reply formats reported a key or model error.

The [chat service](../../services/api/app/services/chat_service.py) now passes the selected model to [history summarization](../../services/api/app/ai/chat_context.py). Summaries use the lowest supported reasoning effort when available. The answer keeps the user's setting. Switching models can require new summaries.

Repeating the test with an empty cache for each reply format produced two Sol summaries and a Sol answer each time. A cached retry requested only the answer. The saved transcript stayed intact. [Regression tests](../../services/api/tests/test_chat_context.py) cover reasoning settings, model changes, cache reuse and provider errors.

### BUG-005

**Closing the desktop during a pending save lost the end of a completed reply.** Electron displayed `Part two` but closed without warning and left only `Part` in SQLite. This happened when we delayed either the partial save acknowledgement or the final request by four seconds.

The [chat session](../../apps/desktop/src/hooks/useChatSession.ts) now guards closing before it waits for the partial save. The [desktop warning](../../apps/desktop/main.cjs) defaults to **Stay in Redstein**. [Regression tests](../../apps/desktop/tests/replies.test.tsx) cover pending saves, failure and retry, and closing during animation after a successful save.

We repeated both delays with disposable databases and automated dialog choices. **Stay in Redstein** kept the window open. Closing again after the save preserved `Part two` in both databases. Closing after a normal save showed no warning. **Discard and close** during the delayed final request left only `Part`, as expected.

## Maintaining this register

1. Search for the symptom first. Give each new report the next unused `BUG-NNN` ID. Keep its heading stable so links survive status changes.
2. Start under **Needs reproduction**. Move confirmed reports to **Open** with steps, expected behavior and observed behavior. Use synthetic examples and omit credentials and personal data.
3. Move the same entry to **Fixed** after verification. Link the commit and describe the regression check. If the symptom returns, reopen the entry and preserve its history.
4. For a lengthy investigation, link a file such as `bug-003-long-chat-summaries.md` from the entry. Keep the cause, fix and test evidence together in that file.

## Other review findings

SQLite foreign-key enforcement, splitting up `ChatScreen`, permanent browser tests and bundle size are maintenance work. Closing the Windows desktop currently stops a matching manually started API by [documented design](../setup.md#windows-desktop-preview). Track a change to that behavior as a product decision.
