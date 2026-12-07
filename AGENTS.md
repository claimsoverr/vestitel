# AGENTS.md

For product scope and local setup, see [README.md](README.md). For the internal synthesis pipeline and model upgrades, see [src/tts-engine/README.md](src/tts-engine/README.md).

## Core Invariants

- **100% local / client-side** — No backend server or external API calls. User text never leaves the browser, and model assets are fetched strictly from the same origin (`public/bgmtts/`, enforced by `resolveLocalBaseUrl` in `src/tts-engine/worker.ts`).
- **Strict module boundaries** — Keep all ONNX Runtime, Web Worker, G2P, neural stress, and DSP logic inside `src/tts-engine/` (behind `TtsEngine`), Web Audio scheduling in `src/player.ts` (`StreamPlayer`), session orchestration in `src/tts-session.ts` (`TtsSession`, subscribed via `src/hooks/useTtsSession.ts`), and pure UI rendering in `src/components/`. Keep `src/components/` free of runtime `src/tts-engine/` and `src/player.ts` imports (type-only imports allowed); see [ADR 0001](docs/adr/0001-client-side-onnx-tts-worker-and-static-assets.md) and [ADR 0004](docs/adr/0004-react-ui-and-css-modules.md).
- **Untouched upstream phonemizer** — Keep `src/tts-engine/phonemizer/` unmodified from `bgmtts-demo` (typed via `src/tts-engine/phonemizer.d.ts`) to preserve exact Bulgarian pronunciation and simplify upstream updates.

## Frontend Conventions

- **Vanilla modern HTML/CSS (Baseline 2026)** — Prefer native HTML primitives (`<progress>`, `popover`, semantic landmarks) and modern CSS (custom properties, `@layer`, `display: grid`, `color-scheme: light dark`, `light-dark()`, `color-mix()`). Avoid CSS frameworks; see [ADR 0004](docs/adr/0004-react-ui-and-css-modules.md).
- **Component-per-folder & CSS Modules** — Place reusable UI primitives in `src/components/ui/<Name>/` (re-exported from `src/components/ui/index.ts`) and feature components in `src/components/<Name>/`, each with locally scoped `*.module.css` styles. Use `Skeleton` for initial workspace loading and `ToastViewport` (via `src/notifications/`) for errors.
- **Import aliases** — Use `@/*` (mapped to `src/*`) for cross-directory imports.
- **Bulgarian UI copy** — Keep all user-facing labels, status updates, hints, and error messages in Bulgarian (`<html lang="bg">`).
- **Streaming & cancellation discipline** — Keep synthesis sentence-scoped with bounded prefetch, monotonic `playbackGeneration`, and `AbortController` so seeks, stops, and live setting changes never race with in-flight worker runs; see [ADR 0003](docs/adr/0003-sentence-level-streaming-prefetch-and-reader-sync.md).

## Visual Design

- **Design tokens** — [src/styles/tokens.css](src/styles/tokens.css) is the single source of truth for all token values; never hardcode colors, spacing, radii, or font stacks in component CSS.
- **Look & feel** — Calm, minimalist reading and editing utility: flat layered surfaces separated by crisp borders, a centered reading-width column, and zero decorative clutter.
- **Color & theme** — Equal-priority light and dark modes driven by `color-scheme: light dark` and `light-dark()`; neutral surfaces, one muted teal accent for primary actions and active sentence highlights, and the danger tone reserved strictly for errors.
- **Typography & accessibility** — Native system sans-serif for UI and reading, tabular numerals (`font-variant-numeric: tabular-nums`) for status and text counters, visible `:focus-visible` outlines, keyboard-accessible sentence selection, and ARIA state (`aria-pressed`, `aria-current`, `aria-live`, `role="alert"`), respecting `prefers-reduced-motion`.

## Agent Persona & Workflow

- **Style** — Direct, concise, zero conversational filler. Explain the "why" and trade-offs behind non-obvious technical decisions in 1–3 short bullets.
- **Design philosophy** — Simple, explicit, readable code over clever abstractions (KISS, YAGNI). Minimize repetition in both code and docs: reuse existing helpers and patterns before introducing new ones, and extract shared utilities only when a pattern genuinely repeats.
- **Durable docs** — Document boundaries, invariants, and the "why". Avoid repeating volatile details already defined in code or config (package versions, config flags, exhaustive file lists). Point to the owning file or directory when a reference helps.
- **Step-by-step execution:**
  1. **Inspect (read-only)** — Read relevant files first so the plan fits the existing codebase.
  2. **Plan & teach** — Present a short plan for the current step, explain key trade-offs, highlight decisions for the user, and **stop for explicit confirmation before creating or modifying any files, installing packages, or committing**.
  3. **Execute & verify** — After confirmation, apply the changes and verify them before moving to the next step.

## Documentation

- **ADRs** — Record significant architectural decisions in `docs/adr/` before or alongside implementation using [docs/adr/0000-template.md](docs/adr/0000-template.md).
