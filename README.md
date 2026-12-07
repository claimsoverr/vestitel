# vestitel

Minimalist, local-only Bulgarian text-to-speech web application running 100% in the browser (no server), powered by `onnxruntime-web` and [Glas BG (Brain++)](https://brainplusplus.bg/bg/glas-bg/).

## Getting Started

```bash
npm install
npm run dev
```

## Features & Text Markup

- **Zero-wait editorial canvas & Reader mode** — Responsive, mobile-first layout built for phones and desktops alike: type or paste immediately while the voice model loads in the background, and switch smoothly between the borderless editor and Spotlight Reader with live sentence highlighting, visual speaker turns, click-to-jump navigation, double-tap/double-click edit-in-place, pause/resume, sentence stepping (`←`/`→`), and speed control (`0.75×`–`2.5×`).
- **Voice switching** — Switch voices inline with `[жена]` / `[мъж]` (or `[woman]` / `[man]`), or insert tags directly from the editor toolbar.
- **Word stress** — Automatic neural word-stress prediction for ambiguous Bulgarian words, plus manual stress via the clickable vowel bar in the editor or by typing `+` before any vowel (e.g. `+а` → `а́`).
- **English words** — Regular Latin words are pronounced in English automatically; select Latin text and use `Английско четене` (`[en]...[/en]`) to bypass Bulgarian normalization for Roman numerals or acronyms.
- **Customizable reading & local WAV export** — Toggle system serif/sans reading typography and light/dark/auto theme from the `Изглед` popover (bottom sheet on mobile), and download synthesized audio as a client-side 16-bit PCM `.wav` file.

## Privacy

Everything runs locally in the browser with no backend server or external API calls. User text never leaves the device, and model assets are loaded strictly from the same origin.

## Tech Stack

- **UI:** React 19, TypeScript, CSS Modules, Vite
- **TTS & Audio:** `onnxruntime-web` (Web Worker), Web Audio API
- **Styling:** Baseline 2026 vanilla CSS with design tokens and automatic light/dark mode

## Documentation

- [src/tts-engine/README.md](src/tts-engine/README.md) — Internal synthesis pipeline and model replacement guide.
- [docs/adr/](docs/adr/0001-client-side-onnx-tts-worker-and-static-assets.md) — Architecture Decision Records (ADRs).
- [AGENTS.md](AGENTS.md) — Core invariants, conventions, and workflow.

## Credits

Powered by [Glas BG (Brain++)](https://brainplusplus.bg/bg/glas-bg/), with ONNX models, dictionaries, and the vendored G2P/stress phonemizer from [bgmtts-demo](https://huggingface.co/spaces/monydochev/bgmtts-demo).
