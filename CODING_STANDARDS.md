# Coding Standards

Judgement-call rules enforced during `/code-review` (mechanical checks live in `scripts/check.mjs` and `tsc --noEmit`).

## Architecture & State Ownership

- **Single source of truth for AI backends**: All AI provider credentials, local `.gguf` loader settings, and remote GPU URLs live in Model Hub (`src/sections/ModelsAndHardware.tsx`). Feature tabs (`MediaAndBrainstorm`, `DeepResearch`, `OsintAndFace`, `ObsidianAndMcp`, etc.) consume the active backend from `App.tsx` and do not render their own provider/model pickers.
- **Top-right dropdown drives global routing**: Switching backends in `App.tsx` (`handleQuickBackendSwitch`) must never overwrite unrelated section endpoints when a target backend URL is unconfigured, and must surface a visible status/error message when a backend fails to start.

## Code Quality

- **Zero dead code**: Remove unused state, props, and `localStorage` keys when refactoring UI controls out of a component.
- **Typed domain unions**: Use explicit TypeScript union types (and Python `Literal[...]` for Pydantic request models) instead of bare `string` for backend/mode discriminators.
- **No duplicated decoding/routing**: Extract shared helpers when the same request-parsing or section-mapping logic appears in multiple branches.
