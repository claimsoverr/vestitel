# 0004. React UI, Component-Per-Folder CSS Modules, and Session Controller Boundary

Date: 2026-12-07

## Status

Accepted (supersedes [0002](0002-framework-free-web-component-and-vanilla-css.md))

## Context

`vestitel` started as a single native Web Component (`<tts-app>`) with one global stylesheet (`src/style.css`). As the UI grows—adding loading skeletons, popover toast notifications with retry actions, icon-assisted controls, and modular editor/reader/playback panels—imperative DOM queries and manual state synchronization become harder to maintain and compose. We want the same clean, low-dependency React + CSS Modules architecture used in `podcast-trust-report` while keeping `TtsEngine` and `StreamPlayer` isolated from React's render lifecycle (especially `StrictMode` double-mount).

## Decision

1. **React UI with component-per-folder CSS Modules:** Render the interface with React (`src/App.tsx` mounted in `src/main.tsx`), placing reusable UI primitives in `src/components/ui/<Name>/` (re-exported from `src/components/ui/index.ts`), toast notification context in `src/notifications/`, and feature panels in `src/components/<Name>/`, each styled with locally scoped `*.module.css` files under `@layer components`.
2. **Baseline 2026 vanilla CSS & design tokens:** Define all color, typography, spacing, radius, and motion tokens in `src/styles/tokens.css` (using `color-scheme: light dark` and `light-dark()` with `vestitel`'s muted teal palette) and cascade layers in `src/styles/base.css` (`@layer reset, base, components`). Prefer native HTML primitives (`<progress>`, `popover`, semantic landmarks) and avoid CSS frameworks.
3. **Framework-free `TtsSession` boundary:** Keep all `TtsEngine`, `StreamPlayer`, PCM caching, `AbortController`, and `playbackGeneration` orchestration inside `src/tts-session.ts` (`TtsSession`), subscribed from React via `useSyncExternalStore` in `src/hooks/useTtsSession.ts`. Keep `src/components/` free of runtime imports from `src/tts-engine/` and `src/player.ts` (type-only imports allowed).

## Consequences

- **Easier:** Declarative component composition, locally scoped CSS Modules without selector collisions, strict separation between ONNX/Web Audio orchestration and UI rendering, and `StrictMode`-safe idempotent model initialization.
- **Harder:** Larger client bundle than a framework-free Web Component (React + `lucide-react` alongside `onnxruntime-web`), and controlled inputs with inline shortcuts (such as `+а` stress insertion) require explicit cursor restoration.
