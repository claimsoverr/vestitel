# 0002. Use a Framework-Free Web Component and Vanilla Modern CSS

Date: 2026-12-07

## Status

Superseded by [0004](0004-react-ui-and-css-modules.md)

## Context

`vestitel` is a minimalist single-screen Bulgarian text editor and audio reader. We want minimal bundle overhead (only `onnxruntime-web` as a runtime dependency), clean separation between UI rendering and TTS/audio orchestration, and native light/dark theme support without UI or CSS framework churn.

## Decision

1. **Single Custom Element UI boundary:** Implement the interface as a native Web Component (`<tts-app>` / `TtsAppElement` in `src/app.ts`) with zero runtime imports from `src/tts-engine/` or `src/player.ts` (type-only imports allowed). `<tts-app>` emits typed `CustomEvent`s (`tts-synthesize`, `tts-select-sentence`, `tts-mode-change`, `tts-text-change`, `tts-pause-toggle`, `tts-stop`, `tts-settings-change`) and exposes imperative state setters wired exclusively in `src/main.ts`.
2. **Vanilla modern CSS in `src/style.css`:** Style the app with standard CSS using `:root` custom properties as design tokens, automatic `color-scheme: light dark` with `@media (prefers-color-scheme: dark)`, `color-mix()`, CSS Grid/Flexbox, and native HTML controls (`<progress>`, `hidden`, semantic landmarks)—no CSS frameworks or preprocessors.

## Consequences

- **Easier:** Near-zero UI bundle size and dependency footprint; trivial Vite build; UI rendering can evolve or be replaced independently of `TtsEngine` and `StreamPlayer`.
- **Harder:** Imperative DOM queries and manual state syncing in `src/app.ts` become harder to maintain if the UI grows into multiple views or complex state; styles share one global `src/style.css` without module scoping (future UI expansion can supersede this ADR to adopt CSS Modules or a component-per-folder layout).
