# Desktop code health audit

The review covered React, Electron and FastAPI at [55cf53f](https://github.com/jcred97/redstein-ai/commit/55cf53f5d11d298b2ee2cbf73601eaedcae06474). All four reproduced issues are fixed. The L4.1.1 review is complete. [L4.0.1](../plan.md#l40-local-profile) added the editable Profile form. L4.0.2 added local storage.

The subsequent [local catalog change](local-chat-rollout.md#catalog-verification) lets Settings offer multiple models per category. It kept the existing chat storage format.

## Reproduced issues

The [bug register](../bugs/README.md) holds the steps and expected behavior. Use simulated providers and temporary profiles when repeating these checks.

| High priority | Finding | Check for a fix |
|---|---|---|
| [H1 · BUG-031](../bugs/README.md#bug-031) · Fixed | Text and image results reached the save operation after OpenAI API disconnect. | Disconnect or replace the key during a request. Verify draft recovery and confirm that late results never reach storage. |
| [H2 · BUG-032](../bugs/README.md#bug-032) · Fixed | Stop during the first local-only write in Coding still allowed generation. | Press Stop during the write. Verify that the draft returns, the restriction persists and no generation or reply save starts. |
| [H3 · BUG-033](../bugs/README.md#bug-033) · Fixed | A first unsaved or stopped Coding reply became unreachable after navigation. | Reopen it in the same session and retry a failed save without resending. |
| [H4 · BUG-034](../bugs/README.md#bug-034) · Fixed | Refreshing OpenAI API models in Ask left Coding on an older list. | Refresh from either workspace and verify both lists and independent selections. |

## Other findings

H5–H11 have medium priority. H12 has low priority. These observations include risks found by reading code. Confirm each failure mode before changing behavior.

| Finding | Evidence or next check |
|---|---|
| H5 · SQLite cleanup | Forcing garbage collection after 32 isolated operations produced 32 unclosed connection warnings. A transaction context commits or rolls back. The caller still needs to close the [connection](../../services/api/app/db/session.py). The check established delayed cleanup only. |
| H6 · Schema versions | Check that an older app refuses to write to a database with a newer [schema version](backend.md#sqlite-ownership-and-migrations). Use a disposable copy and compare it before and after startup. |
| H7 · Image cancellation | A successful local image stop can appear to fail. Compare the displayed result with the actual job state. |
| H8 · ComfyUI shutdown | Simulate a failed process termination and verify that shutdown finishes or gives the user a way to recover. |
| H9 · Repository browsing | Directory enumeration can read all names before applying the 4,000-entry limit. Count names read in a large synthetic folder. |
| H10 · Finance imports | XLSX parsing can load the entire workbook before applying row limits. Measure memory with a large sample workbook. |
| H11 · API response types | The generated OpenAPI description covered 40 paths and 59 operations. None specified a populated JSON success schema. Compare response types with the desktop callers. |
| H12 · Static checks | The optional TypeScript unused-code check found an unused import in [importRows.ts](../../apps/desktop/src/finance/imports/importRows.ts). Follow [M8](../plan.md#maintainability-and-performance) for incremental linting. |

## Maintainability

The audit counted changes across the last 100 non-merge commits through `55cf53f`. The files below combine several responsibilities. Each [planned refactor](../plan.md#maintainability-and-performance) can start with one responsibility and a regression check.

| File at the audit revision | Lines | Commits touching it | First step |
|---|---:|---:|---|
| [chat-handlers.cjs](../../apps/desktop/electron/ipc/chat-handlers.cjs) | 886 | 29 | M4 · Move one group of IPC handlers. Keep caller validation in Electron and check that the preload API still works. |
| [conversation_repository.py](../../services/api/app/db/conversation_repository.py) | 839 | 11 | M5 · Extract input validation from `save_turn`. Keep saved-history checks and writes in the same transaction. |
| [useChatSession.ts](../../apps/desktop/src/chat/session/useChatSession.ts) | 500 | 22 | M6 · Separate cancellation from save retries. Check that stopping one chat leaves a second active reply alone. |

## Performance baseline

Each synthetic conversation held ten completed exchanges. The listing checks used in-memory SQLite and in-process FastAPI requests. The measurements exclude disk access, Electron messaging and rendering.

| Chats | Messages | SQLite list | FastAPI list |
|---:|---:|---:|---:|
| 100 | 2,000 | 0.58 ms | 3.04 ms |
| 1,000 | 20,000 | 6.22 ms | 21.74 ms |
| 5,000 | 100,000 | 32.94 ms | 107.88 ms |
| 10,000 | 200,000 | 66.21 ms | 227.43 ms |

At 10,000 chats the full list response was about 2.65 MB. Opening one ten-exchange conversation at the repository level took about 0.09 ms. For [M7](../plan.md#maintainability-and-performance), measure listing, opening, saving and rendering separately. Compare with the [M1 on-disk checks](backend.md#m1-on-disk-verification) only under equivalent conditions.

Two separate checks measured how work grows within one conversation. The [repository](../../services/api/app/db/conversation_repository.py) rereads history when saving an exchange. React also renders the action controls for earlier messages in the [transcript](../../apps/desktop/src/chat/transcript/ChatTranscript.tsx) when the latest reply changes.

| Existing exchanges | Median time to append one local exchange | Message action component calls per streaming update |
|---:|---:|---:|
| 10 | 0.17 ms | 19 |
| 100 | 0.79 ms | 199 |
| 500 | 3.55 ms | 999 |
| 1,000 | 7.55 ms | Unmeasured |
| 2,000 | 14.34 ms | Unmeasured |

The streaming check ran a production React build in jsdom. Native frame times and scrolling remain unmeasured.

## Before adding memory

**L4.1.1 · Review complete.** The legacy browser memory table has no desktop profile owner. [Profile settings](../../apps/desktop/src/settings/profile/ProfileSettings.tsx) and the [navigation menu](../../apps/desktop/src/app/NavigationRail.tsx) both used a fixed name at the time of the review. L4.0.2 established [local profile ownership](backend.md#local-profile-and-memory-ownership). Reuse that ID for [L4.1.2 memory storage](../plan.md#l4-persistent-memory-and-chat-history-search) in the Ask workspace. Preserve the legacy browser table. Verify the workspace and local-only restriction before automatically saving or retrieving a fact. Exclude Coding and cloud requests.

Both the [default instructions](../../apps/desktop/electron/local-models/runtime.cjs) and [Gemma’s instructions](../../apps/desktop/electron/local-models/chat-catalog.cjs) currently tell the model that saved memories are unavailable. When implementing automatic recall, test both paths with a matching fact, no match and a temporary chat. Count any supplied facts against the request budget.

## Proposed follow-ups

The [existing plan](../plan.md#maintainability-and-performance) covers M4–M8. The audit proposed the following additional work for review.

| Proposal | First check |
|---|---|
| M9 · Typed FastAPI responses | Define one response model and verify its shape against the TypeScript caller. |
| M10 · Transcript rendering | Isolate the streaming reply and repeat the component counts above. Measure scrolling in Electron. |
| M11 · History retrieval and validation | Compare incremental listing and narrower save queries. Preserve search results, workspace boundaries and retry checks. |
| M12 · Desktop resource use | Record startup time, idle resource use and memory over a longer session on the same PC. |
| M13 · Image shutdown and file limits | Verify H7–H10 separately with simulated failures and large local fixtures. |

## Verification scope

The audit passed 1,850 desktop tests, including 16 architecture checks, and 179 backend tests. TypeScript, the in-memory production build, the npm dependency tree and bundled Python checks passed. The backend tests exercised an estimated 2,686 of 3,031 executable lines (88.6%). Branch coverage and frontend coverage were unmeasured.

The audit used synthetic data and isolated tests. Live providers, native Windows responsiveness, extended memory use, a fresh Windows package installation and an online dependency advisory scan were outside scope. The [later catalog verification](local-chat-rollout.md#catalog-verification) records the desktop suite after that change.
