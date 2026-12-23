interface ScheduledSegment {
  sentenceIndex: number;
  startAt: number;
  endAt: number;
}

function writeAscii(view: DataView, offset: number, text: string): void {
  for (let i = 0; i < text.length; i++) {
    view.setUint8(offset + i, text.charCodeAt(i));
  }
}

function createSilentWavUrl(durationSeconds = 8, sampleRate = 8000): string {
  const totalSamples = durationSeconds * sampleRate;
  const dataByteLength = totalSamples * 2;
  const buffer = new ArrayBuffer(44 + dataByteLength);
  const view = new DataView(buffer);

  writeAscii(view, 0, 'RIFF');
  view.setUint32(4, 36 + dataByteLength, true);
  writeAscii(view, 8, 'WAVE');
  writeAscii(view, 12, 'fmt ');
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true);
  view.setUint16(22, 1, true);
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, sampleRate * 2, true);
  view.setUint16(32, 2, true);
  view.setUint16(34, 16, true);
  writeAscii(view, 36, 'data');
  view.setUint32(40, dataByteLength, true);

  // Alternating ±1 LSB (-96 dBFS) stays inaudible while avoiding digital-zero suppression.
  let offset = 44;
  for (let i = 0; i < totalSamples; i++) {
    view.setInt16(offset, i % 2 === 0 ? 1 : -1, true);
    offset += 2;
  }

  return URL.createObjectURL(new Blob([buffer], { type: 'audio/wav' }));
}

export class StreamPlayer {
  private ctx: AudioContext | null = null;
  private scheduledUntil = 0;
  private activeSources = new Set<AudioBufferSourceNode>();
  private timeline: ScheduledSegment[] = [];
  private activeSentenceIndex: number | null = null;
  private rafId: number | null = null;
  private queueWaiters = new Set<() => void>();
  private paused = false;
  private streaming = false;
  private anchorAudio: HTMLAudioElement | null = null;
  private anchorUrl: string | null = null;
  private suppressAnchorPauseCount = 0;
  private suppressAnchorPlayCount = 0;
  private visibilityBound = false;

  onChange?: () => void;
  onActiveSentenceChange?: (sentenceIndex: number | null) => void;
  onComplete?: () => void;
  onUnderrun?: () => void;
  onExternalPause?: () => void;
  onExternalResume?: () => void;

  get isActive(): boolean {
    return this.streaming || this.activeSources.size > 0;
  }

  get hasQueuedAudio(): boolean {
    return this.activeSources.size > 0;
  }

  get isPaused(): boolean {
    return this.paused;
  }

  get currentSentenceIndex(): number | null {
    return this.activeSentenceIndex;
  }

  get bufferedSeconds(): number {
    if (!this.ctx || this.activeSources.size === 0) {
      return 0;
    }
    return Math.max(0, this.scheduledUntil - this.ctx.currentTime);
  }

  get isStarved(): boolean {
    return this.streaming && this.activeSources.size === 0;
  }

  async start(): Promise<void> {
    this.stopSources();
    this.stopTracking();
    this.timeline = [];
    this.activeSentenceIndex = null;
    this.flushQueueWaiters();
    this.ensureVisibilityListener();
    this.startAnchor();
    const ctx = this.ensureContext();
    if (ctx.state === 'suspended') {
      await ctx.resume();
    }
    this.scheduledUntil = 0;
    this.paused = false;
    this.streaming = true;
    this.notify();
  }

  enqueue(
    sentenceIndex: number,
    pcm: Float32Array,
    sampleRate: number,
    gapSeconds = 0.18
  ): void {
    if (!this.streaming || pcm.length === 0) {
      return;
    }

    const ctx = this.ensureContext();
    const buffer = ctx.createBuffer(1, pcm.length, sampleRate);
    buffer.getChannelData(0).set(pcm);

    const source = ctx.createBufferSource();
    source.buffer = buffer;
    source.connect(ctx.destination);

    const startAt = Math.max(this.scheduledUntil, ctx.currentTime + 0.05);
    const endAt = startAt + pcm.length / sampleRate + gapSeconds;

    source.start(startAt);
    this.scheduledUntil = endAt;
    this.timeline.push({
      sentenceIndex,
      startAt,
      endAt,
    });

    this.activeSources.add(source);
    source.onended = () => {
      this.activeSources.delete(source);
      this.flushQueueWaiters();
      if (this.activeSources.size === 0 && !this.streaming) {
        this.completePlayback();
        return;
      }
      if (this.activeSources.size === 0 && this.streaming) {
        this.timeline = [];
        this.activeSentenceIndex = null;
        if (this.onUnderrun) {
          this.onUnderrun();
        }
        this.notify();
        return;
      }
      this.syncActiveSentence();
      this.notify();
    };

    this.syncActiveSentence();
    this.startTracking();
    this.notify();
  }

  async waitForQueueSpace(
    minBufferedSeconds: number,
    maxQueuedSentences: number,
    signal?: AbortSignal
  ): Promise<void> {
    while (
      this.streaming &&
      !signal?.aborted &&
      (this.activeSources.size >= maxQueuedSentences ||
        this.bufferedSeconds >= minBufferedSeconds)
    ) {
      await new Promise<void>((resolve) => {
        let timerId: ReturnType<typeof setTimeout> | null = null;
        const done = (): void => {
          if (timerId !== null) {
            clearTimeout(timerId);
            timerId = null;
          }
          this.queueWaiters.delete(done);
          if (signal) {
            signal.removeEventListener('abort', done);
          }
          resolve();
        };
        this.queueWaiters.add(done);
        if (signal) {
          signal.addEventListener('abort', done, { once: true });
        }
        if (
          !this.paused &&
          this.activeSources.size < maxQueuedSentences &&
          this.bufferedSeconds >= minBufferedSeconds
        ) {
          const waitMs = Math.max(
            25,
            Math.ceil((this.bufferedSeconds - minBufferedSeconds) * 1000) + 25
          );
          timerId = setTimeout(done, waitMs);
        }
      });
    }
  }

  finish(): void {
    this.streaming = false;
    this.flushQueueWaiters();
    if (this.activeSources.size === 0) {
      this.completePlayback();
      return;
    }
    this.notify();
  }

  async pause(): Promise<void> {
    if (!this.ctx || this.paused) {
      return;
    }
    this.pauseAnchor(false);
    if (this.ctx.state === 'running') {
      await this.ctx.suspend();
    }
    this.paused = true;
    this.stopTracking();
    this.notify();
  }

  async resume(): Promise<void> {
    if (!this.ctx || !this.paused) {
      return;
    }
    this.startAnchor();
    if (this.ctx.state === 'suspended') {
      await this.ctx.resume();
    }
    this.paused = false;
    this.flushQueueWaiters();
    this.syncActiveSentence();
    this.startTracking();
    this.notify();
  }

  stop(): void {
    this.pauseAnchor(true);
    this.stopSources();
    this.stopTracking();
    this.timeline = [];
    this.scheduledUntil = 0;
    this.streaming = false;
    this.paused = false;
    this.flushQueueWaiters();
    if (this.ctx && this.ctx.state === 'suspended') {
      void this.ctx.resume();
    }
    this.setActiveSentence(null);
    this.notify();
  }

  private completePlayback(): void {
    this.pauseAnchor(true);
    this.paused = false;
    this.stopTracking();
    this.timeline = [];
    this.setActiveSentence(null);
    this.notify();
    if (this.onComplete) {
      this.onComplete();
    }
  }

  private ensureContext(): AudioContext {
    if (!this.ctx) {
      const ctx = new AudioContext();
      ctx.onstatechange = () => {
        if (
          this.ctx === ctx &&
          ctx.state === 'suspended' &&
          this.isActive &&
          !this.paused &&
          this.suppressAnchorPauseCount === 0
        ) {
          void ctx.resume().catch(() => {
            // Ignore auto-resume rejections.
          });
        }
      };
      this.ctx = ctx;
    }
    return this.ctx;
  }

  private ensureAnchorAudio(): HTMLAudioElement | null {
    if (this.anchorAudio) {
      return this.anchorAudio;
    }
    if (typeof Audio === 'undefined') {
      return null;
    }

    this.anchorUrl = createSilentWavUrl();
    const audio = new Audio(this.anchorUrl);
    audio.loop = true;
    audio.preload = 'auto';
    audio.volume = 1;
    audio.muted = false;
    audio.setAttribute('playsinline', '');

    audio.addEventListener('pause', () => {
      if (this.suppressAnchorPauseCount > 0) {
        this.suppressAnchorPauseCount--;
        return;
      }
      if (this.isActive && !this.paused) {
        void this.pause().then(() => {
          if (this.onExternalPause) {
            this.onExternalPause();
          }
        });
      }
    });

    audio.addEventListener('play', () => {
      if (this.suppressAnchorPlayCount > 0) {
        this.suppressAnchorPlayCount--;
        return;
      }
      if (this.isActive && this.paused) {
        void this.resume().then(() => {
          if (this.onExternalResume) {
            this.onExternalResume();
          }
        });
      }
    });

    this.anchorAudio = audio;
    return audio;
  }

  private startAnchor(): void {
    const audio = this.ensureAnchorAudio();
    if (!audio || !audio.paused) {
      return;
    }
    this.suppressAnchorPlayCount++;
    void audio.play().catch(() => {
      this.suppressAnchorPlayCount = Math.max(0, this.suppressAnchorPlayCount - 1);
    });
  }

  private pauseAnchor(resetTime: boolean): void {
    if (!this.anchorAudio) {
      return;
    }
    if (!this.anchorAudio.paused) {
      this.suppressAnchorPauseCount++;
      this.anchorAudio.pause();
    }
    if (resetTime) {
      try {
        this.anchorAudio.currentTime = 0;
      } catch {
        // Ignore seek errors on uninitialized elements.
      }
    }
  }

  private ensureVisibilityListener(): void {
    if (this.visibilityBound || typeof document === 'undefined') {
      return;
    }
    this.visibilityBound = true;
    document.addEventListener('visibilitychange', () => {
      if (!document.hidden && this.isActive && !this.paused) {
        if (this.ctx && this.ctx.state === 'suspended') {
          void this.ctx.resume().catch(() => {
            // Ignore resume errors.
          });
        }
        this.syncActiveSentence();
        this.startTracking();
      }
    });
  }

  private stopSources(): void {
    for (const source of this.activeSources) {
      source.onended = null;
      try {
        source.stop();
        source.disconnect();
      } catch {
        // Ignore already-stopped nodes.
      }
    }
    this.activeSources.clear();
  }

  private flushQueueWaiters(): void {
    for (const waiter of Array.from(this.queueWaiters)) {
      waiter();
    }
  }

  private startTracking(): void {
    if (this.rafId !== null || this.paused || !this.isActive) {
      return;
    }
    const tick = (): void => {
      this.rafId = null;
      if (!this.isActive || this.paused) {
        return;
      }
      this.syncActiveSentence();
      this.rafId = requestAnimationFrame(tick);
    };
    this.rafId = requestAnimationFrame(tick);
  }

  private stopTracking(): void {
    if (this.rafId !== null) {
      cancelAnimationFrame(this.rafId);
      this.rafId = null;
    }
  }

  private syncActiveSentence(): void {
    if (!this.ctx || this.timeline.length === 0) {
      return;
    }
    const now = this.ctx.currentTime;

    while (this.timeline.length > 1 && this.timeline[0].endAt < now - 1) {
      this.timeline.shift();
    }

    if (now < this.timeline[0].startAt) {
      this.setActiveSentence(this.timeline[0].sentenceIndex);
      return;
    }

    for (const segment of this.timeline) {
      if (now >= segment.startAt && now < segment.endAt) {
        this.setActiveSentence(segment.sentenceIndex);
        return;
      }
    }
  }

  private setActiveSentence(index: number | null): void {
    if (this.activeSentenceIndex === index) {
      return;
    }
    this.activeSentenceIndex = index;
    if (this.onActiveSentenceChange) {
      this.onActiveSentenceChange(index);
    }
  }

  private notify(): void {
    if (this.onChange) {
      this.onChange();
    }
  }
}
