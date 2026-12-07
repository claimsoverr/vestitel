# 0005. Editorial Paper Canvas, Sticky Audio Dock, Edit-in-Place Loop, and Client-Side WAV Export

Date: 2026-12-07

## Status

Accepted

## Context

The initial React layout stacked four separate cards, blocked typing behind `<WorkspaceSkeleton />` while ~30 MB of ONNX weights downloaded, exposed raw markup tags without interactive helpers, dropped playback progress when returning to the editor, and lacked audio export or reading typography preferences.

## Decision

1. **Non-blocking, mobile-first editorial canvas & sticky `AudioDock`:** Remove the startup skeleton gate so users can write, paste, or load the sample dialogue immediately while `AudioDock` displays model download progress in the transport button and top progress razor. Design mobile-first (`320px`+): keep `StudioHeader` and the flush bottom `AudioDock` single-row on phones, route secondary controls (Voice, Speed, Stop, WAV export, `Изглед`, and markup help) into bottom-sheet popovers on narrow screens, and progressively expand inline dock controls and anchored popovers on wider containers.
2. **Interactive markup & Spotlight Reader:** Add a scrollable single-row formatting toolbar with speaker insertion (`[жена]`/`[мъж]`), contextual `[en]` wrapping for selected Latin text, and a dedicated vowel stress bar below the toolbar (`stressHelper.ts`) that places `\u0301` without losing textarea focus. Group Reader blocks by `(paragraphIndex, voice)` to render explicit speaker turn badges and dim inactive paragraphs during active playback, paired with `document.startViewTransition` between modes and full-width mobile prose.
3. **Cursor-preserving Edit ↔ Reader loop:** Keep `document` parsed continuously in `TtsSession` and map sentence indices back to raw editor offsets via `findSentenceSpanInRawText` (`src/tts-engine/text.ts`), preserving `cursorSentenceIndex` across mode switches so users can fix a word and resume from that sentence.
4. **Warm paper/obsidian palette, appearance popover & FOUC-free preferences:** Evolve `src/styles/tokens.css` to warm alabaster/obsidian surfaces with a system serif reading option (`--font-serif`) and `<meta name="color-scheme">` theme override initialized synchronously in `index.html`.
5. **Cached PCM16 WAV export:** Implement `encodeWavPcm16` in `src/tts-engine/wav.ts` and `TtsSession.exportWav()` to reuse cached sentence PCM buffers before synthesizing remaining sentences and downloading a mono 16-bit WAV client-side.

## Consequences

- **Easier:** Immediate time-to-interaction on cold start; seamless edit-and-resume workflows without memorizing stress/voice syntax; zero-server audio downloads reusing already-synthesized chunks.
- **Harder:** `TtsSession` maintains live `cursorSentenceIndex` and export cancellation alongside playback state, and `findSentenceSpanInRawText` must stay aligned with `parseDocument` bracket-sanitization rules.
