# vestitel

Minimalist, local-only Bulgarian text-to-speech web application running 100% in the browser (no server), powered by `onnxruntime-web` and [Glas BG (Brain++)](https://brainplusplus.bg/bg/glas-bg/).

## Getting Started

```bash
npm install
npm run dev
```

## Features & Text Markup

- **Sentence-level streaming & Reader mode** — Starts speaking immediately with live sentence highlighting, click-to-jump navigation, pause/resume, and speed control (`0.75×`–`2.5×`).
- **Voice switching** — Switch voices inline with `[жена]` / `[мъж]` (or `[woman]` / `[man]`).
- **Word stress** — Automatic neural word-stress prediction for ambiguous Bulgarian words, plus manual stress by typing `+` before any vowel (e.g. `+а` → `а́`).
- **English words** — Wrap inline English words in `[en]...[/en]` for Bulgarian phonetic pronunciation.

## Privacy

Everything runs locally in the browser with no backend server or external API calls. User text never leaves the device, and model assets are loaded strictly from the same origin.

## Tech Stack

- **UI:** Framework-free TypeScript, native Web Component (`<tts-app>`), Vite
- **TTS & Audio:** `onnxruntime-web` (Web Worker), Web Audio API
- **Styling:** Vanilla modern CSS with automatic light/dark mode

## Documentation

- [src/tts-engine/README.md](src/tts-engine/README.md) — Internal synthesis pipeline and model replacement guide.
- [docs/adr/](docs/adr/0001-client-side-onnx-tts-worker-and-static-assets.md) — Architecture Decision Records (ADRs).
- [AGENTS.md](AGENTS.md) — Core invariants, conventions, and workflow.

## Credits

Powered by [Glas BG (Brain++)](https://brainplusplus.bg/bg/glas-bg/), with ONNX models, dictionaries, and the vendored G2P/stress phonemizer from [bgmtts-demo](https://huggingface.co/spaces/monydochev/bgmtts-demo).
