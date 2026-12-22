# P4.4.2.3.1 · Codex capability comparison

**Keep isolated threads for repository exploration.** The combined thread returned a Redstein file result and a mock MCP result to the same provider. Only the file read went through Redstein’s repository executor. An explicitly selected skill also reached the provider before any repository tool ran. A Redstein folder grant cannot govern those other paths.

Keep reviewed sends tool-free. For an authorized turn, register only the three Redstein functions and verify isolation before sending the prompt. Leave ordinary threads, automatic skill loading and native MCP out of the production integration. Review these findings before [P4.4.2.3.2](../plan.md#p4423--ai-directed-tool-execution-loop).

## Observations

The Windows run used the pinned Codex 0.179.0 App Server and a local simulated Responses provider. Each row used a fresh home, temporary repository and mock MCP configuration. Counts include the first provider request and every follow-up.

| Thread | What Codex exposed or discovered | What ran and reached the provider | Requests |
| --- | --- | --- | ---: |
| Reviewed | No tools or fixture skill description | No skill body, file result or MCP result. Mock server never started. | 1 |
| Isolated dynamic | Only `list_directory`, `read_file` and `search_code` | One approved read returned the fixture marker. No skill body or mock server startup. | 2 |
| Ordinary, project skill | Native inventory below, fixture MCP namespace and skill with scope `repo` | The selected skill body appeared in the first request. Mock `ping` returned its marker without a Redstein tool RPC. | 2 |
| Ordinary, user skill | Same inventory, skill with scope `user` | Same skill and MCP behavior with the skill installed only in the temporary Codex home. | 2 |
| Combined | Ordinary inventory, project skill and all three Redstein functions | The provider received the selected skill, then the file result, then the MCP result. Only the file required a Redstein tool RPC. | 3 |

The ordinary top-level inventory was `exec_command`, `write_stdin`, `list_mcp_resources`, `list_mcp_resource_templates`, `read_mcp_resource`, `message_user`, `view_image`, `list_agent_models`, `multi_agent_v1`, `goals`, `web_search` and the configured `mcp__fixture` namespace. These are advertised names and groups. The simulator called only the mock server’s `ping` and Redstein’s `read_file` where available.

## Evidence and limits

- The [text turn handler](../../apps/desktop/electron/codex/turn.cjs) checked the isolated thread response before the prompt, including the model, provider, empty environments, workspace roots and instruction sources, ephemeral mode, read-only sandbox and disabled sandbox network.
- In both dynamic runs the simulator requested `read_file` for source 1 and `sample.txt` with call ID `call_1`. The App Server sent `item/tool/call` with RPC ID `0`. The script checked the thread, turn and call, invoked the [Electron executor](../../apps/desktop/electron/ipc/repository-tools.cjs), and replied on the original RPC ID. The next provider request contained the file marker under the original call ID.
- Separate checks in each fixture exercised [repository access](../../apps/desktop/electron/ipc/repository-access.cjs) with a synthetic account and in-memory trust. Missing cloud consent blocked authorization. The executor rejected an unapproved source, parent traversal, `.env`, write and command requests before preview. Simulated cancellation and trust revocation after reading withheld the pending text. A further read after revocation failed. No outside or sensitive marker appeared in provider traffic.
- The script ran Electron modules in Node with a fixture-only file reader. It did not exercise renderer IPC, real cloud delivery, native command or write enforcement, or end-to-end Stop and revocation during a live turn. The ordinary skill cases explicitly selected the discovered skill. Automatic selection remains unverified. The mock server had fixture-only approval. Its result demonstrates a separate route, without establishing access to arbitrary files.
- All five turns completed. The script closed the App Server and local listener and verified removal of each temporary tree. It did not audit OS-wide process or network activity.

## Repeat locally

From the repository root on Windows with the verified CLI staged in `apps/desktop/build/resources`, run

```powershell
Set-Location apps/desktop
node scripts/compare-codex.mjs
```

The [standalone script](../../apps/desktop/scripts/compare-codex.mjs) checks the executable hash, uses synthetic credentials and verifies the loopback provider configuration. It prints the tool inventory, skill scope, request counts, RPC IDs and mock startup status. A failed assertion exits with an error. This check is separate from application startup and the normal test suite.
