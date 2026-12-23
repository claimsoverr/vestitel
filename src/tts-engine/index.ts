import { parseDocument } from './text';
import {
  resolveVoice,
  type AudioChunk,
  type GeneratedAudio,
  type StatusEvent,
  type SynthesizeOneResult,
  type SynthesizeOptions,
  type TtsLoadOptions,
  type VoiceId,
  type WorkerEvent,
  type WorkerRequest,
} from './types';

export { findSentenceSpanInRawText, parseDocument } from './text';
export type { TextSpan } from './text';
export { DEFAULT_VOICE, resolveVoice } from './types';
export { encodeWavPcm16 } from './wav';
export type {
  AudioChunk,
  GeneratedAudio,
  ParsedDocument,
  ReaderSentence,
  StatusEvent,
  SynthesizeOneResult,
  SynthesizeOptions,
  TtsLoadOptions,
  VoiceId,
} from './types';

interface PendingOneState {
  id: number;
  aborted: boolean;
  result: SynthesizeOneResult | null;
  onPhase?: (phase: 'stress' | 'synth') => void;
  resolve: (result: SynthesizeOneResult | null) => void;
  reject: (error: Error) => void;
  cleanupAbort: () => void;
}

export class TtsEngine {
  readonly voices: VoiceId[];

  private worker: Worker;
  private onStatus?: (event: StatusEvent) => void;
  private nextRunId = 0;
  private pendingOnes = new Map<number, PendingOneState>();
  private stressPromise: Promise<void> | null = null;
  private stressLoaded = false;
  private stressWaiters: {
    resolve: () => void;
    reject: (error: Error) => void;
  } | null = null;
  private disposed = false;

  private constructor(
    worker: Worker,
    voices: VoiceId[],
    onStatus?: (event: StatusEvent) => void
  ) {
    this.worker = worker;
    this.voices = voices;
    this.onStatus = onStatus;
    this.worker.onmessage = (message: MessageEvent<WorkerEvent>) => {
      this.handleWorkerEvent(message.data);
    };
    this.worker.onerror = (error) => {
      const err = new Error(error.message || 'Грешка в работната нишка.');
      if (this.stressWaiters) {
        this.stressWaiters.reject(err);
        this.stressWaiters = null;
        this.stressPromise = null;
      }
      for (const pending of this.pendingOnes.values()) {
        pending.cleanupAbort();
        pending.reject(err);
      }
      this.pendingOnes.clear();
    };
  }

  static async load(
    modelPath = '/bgmtts',
    options: TtsLoadOptions = {}
  ): Promise<TtsEngine> {
    const worker = new Worker(new URL('./worker.ts', import.meta.url), {
      type: 'module',
    });

    const defaultThreads = self.crossOriginIsolated
      ? Math.min(4, navigator.hardwareConcurrency || 4)
      : 1;
    const threads = options.threads ?? defaultThreads;
    const wasmPaths = options.wasmPaths;

    return new Promise<TtsEngine>((resolve, reject) => {
      worker.onmessage = (message: MessageEvent<WorkerEvent>) => {
        const event = message.data;
        if (event.type === 'status') {
          if (options.onStatus) {
            options.onStatus({
              message: event.message,
              progress: event.progress,
            });
          }
          return;
        }
        if (event.type === 'ready') {
          resolve(new TtsEngine(worker, event.voices, options.onStatus));
          return;
        }
        if (event.type === 'error' && event.scope === 'init') {
          worker.terminate();
          reject(new Error(event.message));
        }
      };

      worker.onerror = (error) => {
        worker.terminate();
        reject(new Error(error.message || 'Не успях да стартирам работната нишка.'));
      };

      const initMessage: WorkerRequest = {
        type: 'init',
        modelPath,
        threads,
        wasmPaths,
      };
      worker.postMessage(initMessage);
    });
  }

  preloadStress(): Promise<void> {
    if (this.disposed) {
      return Promise.reject(new Error('TtsEngine е освободен.'));
    }
    if (this.stressLoaded) {
      return Promise.resolve();
    }
    if (this.stressPromise) {
      return this.stressPromise;
    }

    this.stressPromise = new Promise<void>((resolve, reject) => {
      this.stressWaiters = { resolve, reject };
      this.post({ type: 'preload-stress' });
    });

    return this.stressPromise;
  }

  synthesizeOne(
    text: string,
    options: SynthesizeOptions = {}
  ): Promise<SynthesizeOneResult | null> {
    if (this.disposed) {
      return Promise.reject(new Error('TtsEngine е освободен.'));
    }
    if (options.signal?.aborted) {
      return Promise.resolve(null);
    }

    const runId = ++this.nextRunId;

    return new Promise<SynthesizeOneResult | null>((resolve, reject) => {
      const handleAbort = (): void => {
        const pending = this.pendingOnes.get(runId);
        if (!pending) {
          return;
        }
        pending.aborted = true;
        this.pendingOnes.delete(runId);
        this.post({ type: 'cancel', id: runId });
        pending.cleanupAbort();
        resolve(null);
      };

      const cleanupAbort = (): void => {
        if (options.signal) {
          options.signal.removeEventListener('abort', handleAbort);
        }
      };

      const state: PendingOneState = {
        id: runId,
        aborted: false,
        result: null,
        onPhase: options.onPhase,
        resolve,
        reject,
        cleanupAbort,
      };
      this.pendingOnes.set(runId, state);

      if (options.signal) {
        options.signal.addEventListener('abort', handleAbort, { once: true });
      }

      this.post({
        type: 'synthesize-one',
        id: runId,
        text,
        speed: options.speed ?? 1,
        useStress: options.useStress ?? true,
        voice: resolveVoice(options.voice, this.voices),
      });
    });
  }

  async *stream(
    text: string,
    options: SynthesizeOptions = {}
  ): AsyncGenerator<AudioChunk, void, void> {
    if (this.disposed) {
      throw new Error('TtsEngine е освободен.');
    }
    if (options.signal?.aborted) {
      return;
    }

    const doc = parseDocument(text, resolveVoice(options.voice, this.voices));
    for (const item of doc.sentences) {
      if (options.signal?.aborted) {
        return;
      }
      const result = await this.synthesizeOne(item.synthText, {
        voice: item.voice,
        speed: options.speed,
        useStress: options.useStress,
        signal: options.signal,
        onPhase: options.onPhase,
      });
      if (!result || options.signal?.aborted) {
        return;
      }
      yield {
        pcm: result.pcm,
        sampleRate: result.sampleRate,
        index: item.index,
        total: doc.sentences.length,
        voice: result.voice,
      };
    }
  }

  async generate(
    text: string,
    options: SynthesizeOptions = {}
  ): Promise<GeneratedAudio> {
    const chunks: Float32Array[] = [];
    let sampleRate = 24000;
    let totalSamples = 0;

    for await (const chunk of this.stream(text, options)) {
      if (chunk.pcm.length === 0) {
        continue;
      }
      sampleRate = chunk.sampleRate;
      const gap = new Float32Array(Math.round(0.18 * sampleRate));
      chunks.push(chunk.pcm, gap);
      totalSamples += chunk.pcm.length + gap.length;
    }

    const pcm = new Float32Array(totalSamples);
    let offset = 0;
    for (const part of chunks) {
      pcm.set(part, offset);
      offset += part.length;
    }

    return {
      pcm,
      sampleRate,
      duration: totalSamples / sampleRate,
    };
  }

  dispose(): void {
    this.disposed = true;
    for (const pending of this.pendingOnes.values()) {
      pending.cleanupAbort();
      pending.resolve(null);
    }
    this.pendingOnes.clear();
    this.worker.terminate();
  }

  private post(message: WorkerRequest): void {
    this.worker.postMessage(message);
  }

  private handleWorkerEvent(event: WorkerEvent): void {
    if (event.type === 'status') {
      if (this.onStatus) {
        this.onStatus({
          message: event.message,
          progress: event.progress,
        });
      }
      return;
    }

    if (event.type === 'stress-ready') {
      this.stressLoaded = true;
      if (this.stressWaiters) {
        this.stressWaiters.resolve();
        this.stressWaiters = null;
      }
      return;
    }

    if (event.type === 'error' && event.scope === 'stress') {
      const err = new Error(event.message);
      if (this.stressWaiters) {
        this.stressWaiters.reject(err);
        this.stressWaiters = null;
        this.stressPromise = null;
      }
      if (event.id !== undefined) {
        const pending = this.pendingOnes.get(event.id);
        if (pending) {
          this.pendingOnes.delete(event.id);
          pending.cleanupAbort();
          pending.reject(err);
        }
      }
      return;
    }

    if (!('id' in event) || event.id === undefined) {
      return;
    }

    const pending = this.pendingOnes.get(event.id);
    if (!pending) {
      return;
    }

    if (event.type === 'phase') {
      if (pending.onPhase) {
        pending.onPhase(event.phase);
      }
      return;
    }

    if (event.type === 'chunk') {
      pending.result = {
        pcm: event.pcm,
        sampleRate: event.sampleRate,
        voice: event.voice,
      };
      return;
    }

    if (event.type === 'done') {
      this.pendingOnes.delete(event.id);
      pending.cleanupAbort();
      if (event.stopped || pending.aborted) {
        pending.resolve(null);
      } else {
        pending.resolve(pending.result);
      }
      return;
    }

    if (event.type === 'error') {
      this.pendingOnes.delete(event.id);
      pending.cleanupAbort();
      pending.reject(new Error(event.message));
    }
  }
}
