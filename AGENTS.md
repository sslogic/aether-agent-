# AGENTS.md — Coding Agent Instructions

## Core Engineering Rules
- Keep changes minimal, focused, and verified before finishing.
- Always run type-checking (`tsc --noEmit`), linting, or tests after editing code.
- Prefer clean, modular TypeScript / Python / ES modules with clear naming and zero dead code.
- Never hardcode secrets, tokens, or credentials.

## Workflow
1. Read the relevant files and understand the existing architecture before editing.
2. Follow the active AI Hero skill (TDD, Code Review, Diagnosing Bugs, Codebase Design, etc.) when selected.
3. Explain what changed and how it was verified in a concise summary.
