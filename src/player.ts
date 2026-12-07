interface ScheduledSegment {
  sentenceIndex: number;
  startAt: number;
  endAt: number;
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

  onChange?: () => void;
  onActiveSentenceChange?: (sentenceIndex: number | null) => void;
  onComplete?: () => void;

  get isActive(): boolean {
    return this.streaming || this.activeSources.size > 0;
  }

  get isPaused(): boolean {
    return this.paused;
  }

  get currentSentenceIndex(): number | null {
    return this.activeSentenceIndex;
  }

  async start(): Promise<void> {
    this.stopSources();
    this.stopTracking();
    this.timeline = [];
    this.activeSentenceIndex = null;
    this.flushQueueWaiters();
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
    buffer.copyToChannel(new Float32Array(pcm), 0);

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
      this.syncActiveSentence();
      this.notify();
    };

    this.syncActiveSentence();
    this.startTracking();
    this.notify();
  }

  async waitForQueueSpace(maxQueued: number, signal?: AbortSignal): Promise<void> {
    while (this.streaming && this.activeSources.size >= maxQueued && !signal?.aborted) {
      await new Promise<void>((resolve) => {
        const done = (): void => {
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
    if (this.ctx.state === 'suspended') {
      await this.ctx.resume();
    }
    this.paused = false;
    this.syncActiveSentence();
    this.startTracking();
    this.notify();
  }

  stop(): void {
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
      this.ctx = new AudioContext();
    }
    return this.ctx;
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
