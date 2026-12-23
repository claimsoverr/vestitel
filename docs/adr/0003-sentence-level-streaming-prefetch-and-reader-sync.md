# 0003. Sentence-Level Streaming, Bounded Prefetch, and Web Audio Reader Sync

Date: 2026-12-07

## Status

Accepted

## Context

Users paste long Bulgarian texts and expect playback to begin quickly rather than waiting for full-document synthesis. They also need click-to-jump on any sentence in Reader mode, pause/resume, live voice/speed adjustments mid-playback, and synchronized active-sentence highlighting without excessive CPU or memory usage.

## Decision

1. **Bulgarian-aware document parsing:** Parse raw text in `src/tts-engine/text.ts` (`parseDocument`) into indexed `ReaderSentence` entries preserving paragraph boundaries, `[жена]`/`[мъж]` voice tags, and `[en]...[/en]` markers. Segment sentences via `Intl.Segmenter('bg', { granularity: 'sentence' })` (with regex fallback), merge non-terminal Bulgarian abbreviations, initials, and list numbers, and split ultra-long sentences (`> 240` chars) near a balanced target at clause punctuation (`;`, `:`, `—`, `–`, `,`) or whitespace without breaking `[en]...[/en]` spans.
2. **Duration-based prefetch & PCM cache:** In `src/tts-session.ts`, synthesize one sentence at a time (`TtsEngine.synthesizeOne`) with backpressure targeting `MIN_PREFETCH_SECONDS = 20` of queued audio ahead, capped at `MAX_PREFETCH_SENTENCES = 12` (`StreamPlayer.waitForQueueSpace`). In `src/tts-engine/worker.ts`, skip ONNX inference and return empty PCM for non-spoken/symbol-only segments whose IPA contains no phoneme tokens (and skip silent gaps for empty chunks in `TtsEngine.generate`). Cache synthesized `{ pcm, sampleRate }` per sentence index keyed by `(voice, speed, rawText)` so jumping back or replaying skips inference.
3. **Gapless Web Audio timeline, underrun feedback & generation-guarded cancellation:** Schedule PCM chunks sequentially on a single `AudioContext` in `src/player.ts` (`StreamPlayer`), recording `{ sentenceIndex, startAt, endAt }` and polling `ctx.currentTime` via `requestAnimationFrame` to drive Reader highlighting and auto-scroll. Surface an indeterminate buffering state via `onUnderrun` whenever queued audio drains while streaming continues so synthesis stalls never look like silent playback. Guard every async step with a monotonic `playbackGeneration` counter and `AbortController` so seeks, stops, edits, and live settings changes cancel stale worker runs cleanly.
4. **Hybrid speed control (`dsp.ts`):** Use ONNX duration scaling for speeds `≤ 1.2×` and apply WSOLA time-stretching (`timeStretchWsola`) for speeds `> 1.2×`, with punctuation-aware silence trimming and pause padding (`fitSentencePause`, using shorter pauses for clause endings `,`, `—`, `–`, `;`, `:`).

## Consequences

- **Easier:** Fast time-to-first-audio on long texts; instant sentence seeking and replay for cached segments; race-free cancellation on jump or live setting changes; accurate visual follow-along during playback.
- **Harder:** The in-memory PCM cache grows with document length until text or settings change; changing voice or speed invalidates the cache and re-synthesizes from the current sentence; paused live-setting edits defer re-synthesis until resume (`pendingResumeIndex`).
