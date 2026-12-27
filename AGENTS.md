# AGENTS.md — Coding Agent Instructions

## Core Engineering Rules
- Keep changes minimal, focused, and verified with `npm run check` (`tsc --noEmit` + collection & leak checks) before finishing.
- Prefer clean, modular TypeScript / Python / ES modules with clear naming and zero dead code.
- Never hardcode secrets, tokens, credentials, or machine-specific paths.

## Workflow & Build Rules
- Test changes locally via `npm start` (relaunch to pick up `server/` or `electron/` edits).
- Only run `npm run pack:win` / `ISCC.exe` or `git push` when explicitly requested (note: `colab/*.ipynb` changes require `git push` before Google Colab loads them).
- Follow the active AI Hero skill when selected, and summarize what changed and how it was verified.

## Navigation Pointers
- Domain terminology & architecture: [GLOSSARY.md](./GLOSSARY.md) and [docs/adr/0001-isolated-writable-install-dir.md](./docs/adr/0001-isolated-writable-install-dir.md).
- Colab, ngrok, Hugging Face, and Electron quirks: [docs/runtime-gotchas.md](./docs/runtime-gotchas.md).
- Adding a new persisted `/store/<name>` collection requires updating `COLLECTION_REGISTRY` in [server/store.mjs](./server/store.mjs) (which drives `ALLOWED_COLLECTIONS` and `ARCHIVE_FILES`) and (if user-facing) [server/user-files.mjs](./server/user-files.mjs).
