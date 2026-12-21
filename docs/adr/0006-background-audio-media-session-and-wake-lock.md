# 0006. Background Audio Anchor, Media Session, and Playback-Scoped Screen Wake Lock

Date: 2026-12-21

## Status

Accepted

## Context

On Android phones, `StreamPlayer` played synthesized PCM chunks solely through a raw Web Audio `AudioContext`. Without a DOM `<audio>` anchor or `navigator.mediaSession`, Android does not grant foreground media priority or audio focus, so turning off the screen or letting the phone sleep suspends the `AudioContext` and stops playback mid-text. Users also requested a dedicated button to keep the screen awake while listening to long texts.

## Decision

1. **In-memory silent `<audio>` keep-alive anchor (`src/player.ts`):** Lazily create a looping `HTMLAudioElement` backed by a generated 8-second, 8 kHz mono 16-bit WAV blob containing alternating `±1` LSB (`-96 dBFS`) samples. The 8-second duration exceeds Chrome Android's 5-second Media Session threshold while staying completely inaudible and avoiding digital-zero suppression, with zero network requests. Start/pause/reset the anchor synchronously alongside `StreamPlayer.start()`, `resume()`, `pause()`, `stop()`, and `completePlayback()` to preserve mobile user-gesture activation.
2. **External interruption & visibility recovery (`src/player.ts`):** Forward unexpected `pause`/`play` events on the anchor (e.g., phone calls, Bluetooth disconnect, other media apps) via `onExternalPause`/`onExternalResume` so `TtsSession` stays synchronized. Resume an unexpectedly suspended `AudioContext` on `statechange` and re-sync Reader tracking on `visibilitychange`.
3. **Media Session integration (`src/tts-session.ts`):** Populate `navigator.mediaSession.metadata` (current sentence snippet, `Вестител · Изречение X от Y`, voice label), keep `playbackState` synced (`playing` / `paused` / `none`), and wire lock-screen/earbud action handlers (`play`, `pause`, `stop`, `previoustrack`, `nexttrack`).
4. **Playback-scoped Screen Wake Lock (`src/wake-lock.ts`, `src/tts-session.ts`):** Wrap `navigator.wakeLock.request('screen')` behind a feature-detected `WakeLockController`. Hold the lock only while actively synthesizing or playing (released on pause, stop, or completion), re-acquire on `visibilitychange`, persist user preference under `vestitel:keep-awake`, and reset/notify via toast if the OS denies the lock.
5. **Dedicated Keep Awake button — Option A (`AudioDock`):** Render only when `keepAwake.supported` is `true`. Show a labeled `Екран` pill toggle in `.settingsCluster` on wide containers (`>= 38rem`), a 1-tap icon toggle beside the options pill on phones `>= 23rem` (`~368px+`, hiding cleanly below `23rem` to prevent `320px` overflow), and a full-width labeled row toggle inside the mobile options bottom sheet.

## Consequences

- **Easier:** Screen-off listening works with lock-screen and headset transport controls while preserving Web Audio's gapless scheduling and live sentence highlight; opt-in wake lock prevents auto-sleep during active listening without draining the battery when paused or finished.
- **Harder:** Android OEM battery optimizers (e.g., Samsung One UI) can still throttle background browser tabs after extended screen-off periods unless the browser's battery setting is set to Unrestricted; `WakeLock` and `MediaSession` require a secure context (`https://` or `localhost`).
