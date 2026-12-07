# vestitel

Minimalist, local-only Bulgarian text-to-speech web application running 100% in the browser (no server).

It is powered by `onnxruntime-web` and [Glas BG (Brain++)](https://brainplusplus.bg/bg/glas-bg/), which provides high-quality Bulgarian TTS and accurate pronunciation directly on the client side.

## Getting started

```bash
npm install
npm run dev
```

## Project Structure

The ONNX models and dictionaries (`public/bgmtts/`) as well as the G2P/stress phonemizer (`src/tts-engine/phonemizer/`) are taken from [bgmtts-demo](https://huggingface.co/spaces/monydochev/bgmtts-demo).

```text
vestitel/
├── public/bgmtts/                 # Raw model data (served statically over HTTP, never bundled)
│   ├── g2p/                       # Bulgarian number/acronym/English normalization dictionaries
│   ├── models/mv5000/             # Voice ONNX models (text.int8.onnx, decoder.int8.onnx, voices.json)
│   └── stress/                    # Neural word-stress ONNX model + WordPiece vocab
├── src/
│   ├── tts-engine/                # Self-contained TTS abstraction module
│   │   ├── index.ts               # Public API (TtsEngine)
│   │   ├── worker.ts              # Background Web Worker running ONNX inference & DSP
│   │   ├── text.ts                # Voice tags and sentence chunking
│   │   ├── dsp.ts                 # Silence trimming, pause fitting, WSOLA speed stretching
│   │   ├── types.ts               # Public TypeScript types & worker message protocol
│   │   ├── phonemizer.d.ts        # Type declarations for phonemizer/
│   │   └── phonemizer/            # Untouched third-party G2P & stress JS from bgmtts-demo
│   ├── app.ts                     # Pure UI <tts-app> Web Component (zero TTS/audio imports)
│   ├── player.ts                  # Web Audio streaming player (play / pause / resume / stop)
│   ├── main.ts                    # Entry point wiring <tts-app> to TtsEngine & StreamPlayer
│   └── style.css                  # Minimal CSS with automatic light/dark mode
├── vite.config.ts                 # COOP/COEP headers for multi-threaded WASM
└── package.json
```

### Why `src/tts-engine/` and `public/bgmtts/` are separate

- `public/bgmtts/` holds **data** (~30 MB of ONNX weights and dictionaries) that the browser fetches at runtime.
- `src/tts-engine/` holds **code** that Vite compiles and runs inside a Web Worker. Keeping them separate means you can swap or upgrade the model in `public/bgmtts/` without touching app or engine logic.

### Why `phonemizer/` lives inside `src/tts-engine/`

Neural TTS models do not read raw Bulgarian text (`"В 14:30 ч. билетът е 25 лв."`). They only accept **IPA phonetic symbols with stress marks** converted into numeric token IDs.

`src/tts-engine/phonemizer/` contains the original, unmodified JavaScript files from `bgmtts-demo` that bridge raw text and the ONNX models:

- `g2p/normalize.js`, `g2p/text.js`, `g2p/lexicon.js`: Expand numbers, dates, times, Roman numerals, units, acronyms, and `[en]...[/en]` English words into spoken Bulgarian.
- `g2p/g2p_bg.js`: Converts Bulgarian words to IPA phonemes (including voicing assimilation and palatalization).
- `stress.js`: Prepares WordPiece and vowel-position tensors for the neural stress ONNX model and inserts predicted stress marks.

Keeping `phonemizer/` untouched inside `src/tts-engine/` preserves exact model pronunciation while hiding all G2P/ONNX complexity behind `TtsEngine`.

### How the `bgmtts` Model Works

For each synthesis request, `src/tts-engine/worker.ts` runs this pipeline off the main thread:

1. **Voice Tag Splitting**: Splits text on `[жена]` / `[мъж]` (or `[woman]` / `[man]`) to assign a speaker per segment.
2. **Neural Word Stress (optional)**: When enabled, `stress/small.onnx.part00` (~18 MB, loaded lazily on first use) predicts stressed vowels for ambiguous words and homographs. You can also force manual stress anywhere by typing `+` before a vowel (e.g. `+а` → `а́`).
3. **Text-to-IPA (G2P)**: `phonemizer/` normalizes text and converts each sentence into IPA symbol IDs (`models/symbols.json`).
4. **Two-Stage ONNX Inference (`models/mv5000/`)**:
   - `text.int8.onnx` (~2 MB) encodes IPA tokens + voice ID and predicts phoneme durations.
   - `decoder.int8.onnx` (~9.8 MB) generates a 24 kHz mono PCM waveform (`Float32Array`).
5. **Post-Processing (`dsp.ts`)**: Trims leading/trailing silence, adds natural punctuation pauses, and applies WSOLA time-stretching for speeds above `1.2×`.
6. **Zero-Copy Streaming**: Transfers each sentence's PCM buffer to the main thread for immediate playback while remaining sentences continue synthesizing.

### Upgrading or Replacing the Model

To upgrade to a newer `bgmtts` release or test another compatible model folder:

1. Drop the new model files into `public/bgmtts/` (or a new folder such as `public/bgmtts-v2/`).
2. If you used a new folder name, update the path passed to `TtsEngine.load('/bgmtts-v2')` in `src/app.ts`.
3. Note: the 4 large model binaries (`en_bg.tsv.gz`, `text.int8.onnx`, `decoder.int8.onnx`, `small.onnx.part00`) are listed in `.gitignore` so they aren't committed to git.
