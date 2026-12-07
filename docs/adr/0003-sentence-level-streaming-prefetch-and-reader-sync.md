# 0003. Sentence-Level Streaming, Bounded Prefetch, and Web Audio Reader Sync

Date: 2026-12-07

## Status

Accepted

## Context

Users paste long Bulgarian texts and expect playback to begin quickly rather than waiting for full-document synthesis. They also need click-to-jump on any sentence in Reader mode, pause/resume, live voice/speed/stress adjustments mid-playback, and synchronized active-sentence highlighting without excessive CPU or memory usage.

## Decision

1. **Bulgarian-aware document parsing:** Parse raw text in `src/tts-engine/text.ts` (`parseDocument`) into indexed `ReaderSentence` entries preserving paragraph boundaries, `[жена]`/`[мъж]` voice tags, and `[en]...[/en]` markers. Segment sentences via `Intl.Segmenter('bg', { granularity: 'sentence' })` (with regex fallback) and merge non-terminal Bulgarian abbreviations, initials, and list numbers.
2. **Bounded sentence prefetch & PCM cache:** In `src/main.ts`, synthesize one sentence at a time (`TtsEngine.synthesizeOne`) with backpressure capped at `MAX_PREFETCH = 3` queued audio segments (`StreamPlayer.waitForQueueSpace`). Cache synthesized `{ pcm, sampleRate }` per sentence index keyed by `(voice, speed, useStress, rawText)` so jumping back or replaying skips inference.
3. **Gapless Web Audio timeline & generation-guarded cancellation:** Schedule PCM chunks sequentially on a single `AudioContext` in `src/player.ts` (`StreamPlayer`), recording `{ sentenceIndex, startAt, endAt }` and polling `ctx.currentTime` via `requestAnimationFrame` to drive Reader highlighting and auto-scroll. Guard every async step with a monotonic `playbackGeneration` counter and `AbortController` so seeks, stops, edits, and live settings changes cancel stale worker runs cleanly.
4. **Hybrid speed control (`dsp.ts`):** Use ONNX duration scaling for speeds `≤ 1.2×` and apply WSOLA time-stretching (`timeStretchWsola`) for speeds `> 1.2×`, with punctuation-aware silence trimming and pause padding (`fitSentencePause`).

## Consequences

- **Easier:** Fast time-to-first-audio on long texts; instant sentence seeking and replay for cached segments; race-free cancellation on jump or live setting changes; accurate visual follow-along during playback.
- **Harder:** The in-memory PCM cache grows with document length until text or settings change; changing voice, speed, or neural stress invalidates the cache and re-synthesizes from the current sentence; paused live-setting edits defer re-synthesis until resume (`pendingResumeIndex`).
