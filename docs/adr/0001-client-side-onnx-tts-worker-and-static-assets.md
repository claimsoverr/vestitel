# 0001. Run ONNX TTS in a Dedicated Web Worker with Static Same-Origin Model Assets

Date: 2026-12-07

## Status

Accepted

## Context

Bulgarian neural TTS must run 100% locally in the browser with no backend server so user text stays private. Inference runs heavy ONNX models (`text.int8.onnx`, `decoder.int8.onnx`, and neural word-stress `small.onnx.part00`) plus G2P normalization that would freeze the UI if executed on the main thread. The app must deploy as static files (e.g., GitHub Pages) while still supporting multi-threaded WASM where cross-origin isolation is available, and model weights (~30 MB) should stay swappable without modifying app logic.

## Decision

1. **Isolated `src/tts-engine/` & Web Worker boundary:** Run all `onnxruntime-web/wasm` inference, G2P, neural stress, and DSP inside an ES module Web Worker (`src/tts-engine/worker.ts`) behind `TtsEngine` (`src/tts-engine/index.ts`). Transfer synthesized `Float32Array` PCM buffers zero-copy via `postMessage` transferables.
2. **Untouched vendored phonemizer:** Keep the upstream `bgmtts-demo` JavaScript modules unmodified in `src/tts-engine/phonemizer/`, exposed internally via TypeScript declarations in `src/tts-engine/phonemizer.d.ts`.
3. **Static same-origin model assets & startup stress preload:** Serve raw ONNX weights and dictionaries statically from `public/bgmtts/` (never bundled by Vite) and enforce same-origin loading in `resolveLocalBaseUrl`. `TtsEngine` supports lazy stress loading, while the app preloads the ~18 MB neural stress model during startup (`preloadStress`) before revealing the main UI.
4. **Adaptive WASM threading:** Configure COOP/COEP/CORP headers in `vite.config.ts` for local dev/preview so multi-threaded WASM runs automatically (`Math.min(4, hardwareConcurrency)` when `self.crossOriginIsolated`), falling back cleanly to 1 thread on static hosts without isolation headers (such as GitHub Pages).

## Consequences

- **Easier:** Zero backend and strict privacy; responsive UI during inference; swappable models in `public/bgmtts/` without touching app code; exact upstream Bulgarian pronunciation preserved; works on plain static hosting.
- **Harder:** Initial model download (~12 MB core + ~18 MB stress model) happens in the browser before the main UI becomes available; hosts without COOP/COEP headers run slower single-threaded WASM; worker lifecycle and cancellation require an explicit typed message protocol (`src/tts-engine/types.ts`).
