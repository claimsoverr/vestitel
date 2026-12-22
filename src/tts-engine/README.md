# tts-engine

Self-contained client-side Bulgarian TTS engine behind `TtsEngine`. For architectural rationale and module boundaries, see [ADR 0001](../../docs/adr/0001-client-side-onnx-tts-worker-and-static-assets.md) and [ADR 0003](../../docs/adr/0003-sentence-level-streaming-prefetch-and-reader-sync.md).

## Synthesis Pipeline

For each synthesis request, `text.ts` parses the document and [worker.ts](worker.ts) runs inference off the main thread:

1. **Document & voice-tag parsing (`text.ts`)** — Splits text into paragraphs and indexed sentences (`Intl.Segmenter('bg')` with Bulgarian abbreviation merging) and assigns per-segment voices from `[жена]` / `[мъж]` tags while preserving `[en]...[/en]`.
2. **Neural word stress (`phonemizer/stress.js`)** — Loads `public/bgmtts/stress/` (preloaded on app startup via `preloadStress()` or lazily on first stressed synthesis) to predict stressed vowels for ambiguous words and homographs.
3. **Text-to-IPA G2P (`phonemizer/g2p/`)** — Normalizes numbers, dates, times, Roman numerals, units, acronyms, and `[en]...[/en]` segments, then converts Bulgarian words to IPA symbol IDs (`models/symbols.json`).
4. **Two-stage ONNX inference (`public/bgmtts/models/mv5000/`)** — `text.int8.onnx` encodes IPA tokens + voice ID and predicts phoneme durations; `decoder.int8.onnx` synthesizes a 24 kHz mono PCM waveform (`Float32Array`).
5. **Post-processing (`dsp.ts`)** — Trims silence, adds punctuation-aware sentence pauses (`fitSentencePause`), and applies WSOLA time-stretching (`timeStretchWsola`) for speeds above `1.2×`.
6. **Zero-copy transfer** — Transfers each sentence's `Float32Array` buffer back to the main thread via `postMessage` transferables.

## Vendored Phonemizer

`phonemizer/` (`g2p/normalize.js`, `g2p/text.js`, `g2p/lexicon.js`, `g2p/g2p_bg.js`, `stress.js`) is kept unmodified from [bgmtts-demo](https://huggingface.co/spaces/monydochev/bgmtts-demo) and typed internally via [phonemizer.d.ts](phonemizer.d.ts).

## Upgrading or Replacing the Model

1. Drop the new compatible model files into `public/bgmtts/` (or a new folder such as `public/bgmtts-v2/`).
2. If using a new folder name, update the model path passed to `TtsEngine.load(...)` in [src/main.ts](../main.ts) (currently `${import.meta.env.BASE_URL}bgmtts`).
3. If internal filenames or expected byte sizes change, update `MODEL_PATHS` in [worker.ts](worker.ts).
4. If replacing files in-place under `public/bgmtts/`, bump the `vestitel-bgmtts-v1` Workbox `cacheName` in [vite.config.ts](../../vite.config.ts) so installed PWAs fetch the updated assets.
