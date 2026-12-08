# vestitel

Minimalist, local-only Bulgarian text-to-speech web application running 100% in the browser (no server), powered by `onnxruntime-web` and [Glas BG (Brain++)](https://brainplusplus.bg/bg/glas-bg/).

## Getting Started

```bash
npm install
npm run dev
```

## Features

- **Female & male Bulgarian voices** — Switch voices within the same text for dialogues or multi-speaker scripts.
- **Word stress** — Automatic stress prediction for ambiguous Bulgarian words, with manual override when needed.
- **English pronunciation** — Pronounces embedded English words naturally alongside Bulgarian text.
- **Interactive playback** — Live sentence highlighting, jump to any sentence, pause/resume, sentence stepping, and adjustable playback speed (`0.75×`–`2.5×`).
- **WAV export** — Download synthesized speech as a `.wav` audio file.

## Text Markup

- `[жена]` / `[мъж]` (or `[woman]` / `[man]`) — Switch to the female or male voice for the following text.
- `+<vowel>` (e.g. `+а` → `а́`) — Place manual stress on a Bulgarian vowel.
- `[en]...[/en]` — Force English pronunciation for acronyms, Roman numerals, or ambiguous Latin text.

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
