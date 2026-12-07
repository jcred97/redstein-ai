# AGENTS.md

## Role

You are Codex working on Redstein AI.

Use this file as the local operating guide for coding sessions. The full product
overview is in `doc/REDSTEIN_OVERVIEW.md`, which is intentionally local-only and not
committed. Refer to it when you need broader project context,
roadmap, architecture, or phase guidance.

## How To Work

- Read the current files before changing code.
- Keep changes small, clear, and reviewable.
- Prefer implementation that matches the existing project structure.
- Explain each next step plainly because the user is learning Python while
  building.
- When explaining Python backend code, prefer file-by-file walkthroughs with
  line-by-line explanations. Map syntax to familiar Apex, LWC, or TypeScript
  concepts when helpful.
- Before adding comments to code, explain the intended comments and keep them
  focused on non-obvious behavior rather than restating each line.
- Avoid large jumps. Work one feature slice at a time.
- Before making code or file changes, show the user the intended change and wait
  for approval. Do not edit first unless the user explicitly asks Codex to
  perform the change directly.
- Do not introduce cloud services unless the user explicitly asks.
- Keep personal data local by default.
- Do not commit or expose secrets, local databases, virtual environments, or
  generated dependency folders.

## Current Build Order

1. Start with the Windows UI in `apps/desktop` using Electron, React, Vite,
   and TypeScript. Follow `doc/redstein-desk-reference.png` and consult
   `doc/redstein-desk-handoff.md` for milestone context.
2. Take one small, visible step at a time. Explain what the user will see and
   how to verify it. Use the desktop handoff to plan the next review.
3. Verify each step and let the user review it before moving to the next.
   Add backend persistence when the user is ready to connect the UI.
4. Preserve the existing web chat and memory features as the desktop app grows.
5. Keep project documentation in the top-level `doc/` folder and link to it
   from the root README. Commit only once the user approves.

## Local Commands

Windows desktop development from the repository root (run `npm.cmd ci` on first setup)

```powershell
cd apps\desktop
npm.cmd run dev
```

To check TypeScript and build the desktop preview, run `npm.cmd run build` from
`apps/desktop`. Run `npm.cmd start` there to open the built preview.

Backend from repo root:

```powershell
.\.venv\Scripts\Activate.ps1
python -m uvicorn app.main:app --app-dir services\api --reload --host 127.0.0.1 --port 8000
```

Frontend:

```powershell
cd apps\web
npm run dev
```

Checks:

```powershell
cd apps\web
npm run lint
npm run build
```

## Git Rules

- Keep the root `AGENTS.md` in version control as the repository operating guide.
- `doc/REDSTEIN_OVERVIEW.md` is local-only.
- Do not force-add ignored files unless the user explicitly asks.
- Before commits, check `git status --short --ignored`.
- When the user asks for a commit message, recommend a conventional commit
  message that follows best practices, such as `feat: add local chat MVP`.

## Code Preferences

- Backend: keep FastAPI code simple and beginner-readable.
- Frontend: keep UI practical and focused on the working assistant, not a
  marketing page.
- SQLite is enough for the current MVP.
- Ollama is the local model runtime.
- Prefer clear names over clever abstractions.
