import { StreamPlayer } from './player';
import {
  parseDocument,
  TtsEngine,
  type ParsedDocument,
  type VoiceId,
} from './tts-engine';

const MAX_PREFETCH = 3;

export type UiMode = 'edit' | 'reader';

export interface UiSettings {
  voice: VoiceId;
  speed: number;
}

export type ModelLoadPhase = 'loading' | 'ready' | 'error';

export interface RunState {
  message: string;
  current?: number;
  total?: number;
  indeterminate: boolean;
}

export interface ActiveSentenceState {
  index: number;
  loading: boolean;
  scrollSeq: number;
}

export interface ControlsState {
  isReady: boolean;
  isSynthesizing: boolean;
  isStreaming: boolean;
  isPaused: boolean;
}

export interface SessionErrorEvent {
  id: number;
  kind: 'model-load' | 'validation' | 'synthesize';
  message: string;
}

export interface TtsSessionSnapshot {
  modelPhase: ModelLoadPhase;
  modelStatus: { message: string; progress?: number } | null;
  availableVoices: readonly VoiceId[];
  mode: UiMode;
  text: string;
  document: ParsedDocument | null;
  settings: UiSettings;
  activeSentence: ActiveSentenceState | null;
  run: RunState | null;
  controls: ControlsState;
  errorEvent: SessionErrorEvent | null;
}

function getSettingsKey(settings: UiSettings): string {
  return `${settings.voice}|${settings.speed}`;
}

function formatSentenceStatus(index: number, total: number, paused: boolean): string {
  const stateLabel = paused ? 'на пауза' : 'свири…';
  return `Изречение ${index + 1} от ${total} · ${stateLabel}`;
}

export class TtsSession {
  private readonly player = new StreamPlayer();
  private engine: TtsEngine | null = null;
  private baseUrl = '/';
  private initPromise: Promise<void> | null = null;
  private abortController: AbortController | null = null;
  private currentDoc: ParsedDocument | null = null;
  private currentDocKey = '';
  private cacheKey = '';
  private readonly audioCache = new Map<
    number,
    { pcm: Float32Array; sampleRate: number }
  >();
  private playbackGeneration = 0;
  private activeSentenceIndex: number | null = null;
  private activeSettingsKey = '';
  private pendingResumeIndex: number | null = null;
  private errorSeq = 0;
  private scrollSeq = 0;
  private readonly listeners = new Set<() => void>();

  private snapshot: TtsSessionSnapshot = {
    modelPhase: 'loading',
    modelStatus: { message: 'Зареждам…', progress: 0 },
    availableVoices: ['woman'],
    mode: 'edit',
    text: '',
    document: null,
    settings: { voice: 'woman', speed: 1 },
    activeSentence: null,
    run: null,
    controls: {
      isReady: false,
      isSynthesizing: false,
      isStreaming: false,
      isPaused: false,
    },
    errorEvent: null,
  };

  constructor() {
    this.player.onChange = () => {
      this.updateSnapshot({ controls: this.computeControls() });
    };

    this.player.onActiveSentenceChange = (index) => {
      if (index !== null) {
        this.activeSentenceIndex = index;
      }

      const activeSentence: ActiveSentenceState | null =
        index !== null
          ? {
              index,
              loading: false,
              scrollSeq: ++this.scrollSeq,
            }
          : null;

      let nextRun = this.snapshot.run;
      if (index !== null && this.currentDoc) {
        nextRun = {
          message: formatSentenceStatus(
            index,
            this.currentDoc.sentences.length,
            this.player.isPaused,
          ),
          current: index + 1,
          total: this.currentDoc.sentences.length,
          indeterminate: false,
        };
      }

      this.updateSnapshot({
        activeSentence,
        run: nextRun,
      });
    };

    this.player.onComplete = () => {
      this.pendingResumeIndex = null;
      this.activeSentenceIndex = null;
      this.activeSettingsKey = '';
      this.updateSnapshot({
        activeSentence: null,
        run: { message: 'Готово', indeterminate: false },
        controls: this.computeControls(),
      });
    };
  }

  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  };

  getSnapshot = (): TtsSessionSnapshot => {
    return this.snapshot;
  };

  init(baseUrl: string): void {
    this.baseUrl = baseUrl;
    if (this.initPromise || this.engine) {
      return;
    }

    this.updateSnapshot({
      modelPhase: 'loading',
      modelStatus: { message: 'Зареждам…', progress: 0 },
      errorEvent: null,
      controls: this.computeControls(),
    });

    this.initPromise = this.loadEngine(baseUrl);
  }

  retryInit(): void {
    if (this.engine) {
      return;
    }
    this.initPromise = null;
    this.init(this.baseUrl);
  }

  setText(nextText: string): void {
    if (nextText === this.snapshot.text) {
      return;
    }

    this.pendingResumeIndex = null;
    this.activeSentenceIndex = null;
    this.activeSettingsKey = '';
    this.audioCache.clear();
    this.currentDoc = null;
    this.currentDocKey = '';
    this.cacheKey = '';

    this.updateSnapshot({
      text: nextText,
      document: null,
    });
  }

  setMode(mode: UiMode): boolean {
    if (mode === this.snapshot.mode) {
      return true;
    }

    if (mode === 'edit') {
      this.stopPlayback(null);
      this.updateSnapshot({ mode: 'edit' });
      return true;
    }

    const doc = this.ensureDocument(
      this.snapshot.text,
      this.snapshot.settings.voice,
    );
    if (!doc || doc.sentences.length === 0) {
      this.updateSnapshot({
        errorEvent: this.makeError('validation', 'Въведете текст за синтез.'),
      });
      return false;
    }

    this.updateSnapshot({
      mode: 'reader',
      document: doc,
    });
    return true;
  }

  synthesize(): boolean {
    const trimmed = this.snapshot.text.trim();
    if (trimmed.length === 0) {
      this.updateSnapshot({
        errorEvent: this.makeError('validation', 'Въведете текст за синтез.'),
      });
      return false;
    }

    void this.playFrom(0, this.snapshot.text, this.snapshot.settings);
    return true;
  }

  selectSentence(index: number): void {
    void this.playFrom(index, this.snapshot.text, this.snapshot.settings);
  }

  togglePause(): void {
    if (this.pendingResumeIndex !== null) {
      const resumeIndex = this.pendingResumeIndex;
      this.pendingResumeIndex = null;
      void this.playFrom(
        resumeIndex,
        this.snapshot.text,
        this.snapshot.settings,
      );
      return;
    }

    if (!this.player.isActive) {
      return;
    }

    const toggleAction = this.player.isPaused
      ? this.player.resume()
      : this.player.pause();
    void toggleAction.then(() => {
      const idx = this.player.currentSentenceIndex;
      if (idx !== null && this.currentDoc) {
        this.updateSnapshot({
          run: {
            message: formatSentenceStatus(
              idx,
              this.currentDoc.sentences.length,
              this.player.isPaused,
            ),
            current: idx + 1,
            total: this.currentDoc.sentences.length,
            indeterminate: false,
          },
          controls: this.computeControls(),
        });
      }
    });
  }

  stop(): void {
    this.stopPlayback('Спряно');
  }

  updateSettings(partial: Partial<UiSettings>): void {
    const singleVoice = this.snapshot.availableVoices.length < 2;
    const rawVoice = partial.voice ?? this.snapshot.settings.voice;
    const voice: VoiceId = singleVoice
      ? 'woman'
      : rawVoice === 'man'
        ? 'man'
        : 'woman';
    const rawSpeed = partial.speed ?? this.snapshot.settings.speed;
    const speed = Number.isFinite(rawSpeed) && rawSpeed > 0 ? rawSpeed : 1;

    const nextSettings: UiSettings = { voice, speed };
    this.updateSnapshot({ settings: nextSettings });
    this.applyLiveSettings(nextSettings);
  }

  private async loadEngine(baseUrl: string): Promise<void> {
    let voiceModelLoaded = false;
    let loadedEngine: TtsEngine | null = null;

    try {
      loadedEngine = await TtsEngine.load(`${baseUrl}bgmtts`, {
        onStatus: ({ message, progress }) => {
          let mappedProgress: number | undefined;
          if (progress !== undefined) {
            mappedProgress = voiceModelLoaded
              ? 0.42 + progress * 0.58
              : progress * 0.42;
          }
          this.updateSnapshot({
            modelStatus: {
              message,
              progress: mappedProgress,
            },
          });
        },
      });

      voiceModelLoaded = true;
      await loadedEngine.preloadStress();
      this.engine = loadedEngine;

      const voices = loadedEngine.voices;
      const constrainedVoice: VoiceId =
        voices.length < 2 ? 'woman' : this.snapshot.settings.voice;

      this.updateSnapshot({
        modelPhase: 'ready',
        modelStatus: null,
        availableVoices: voices,
        settings: {
          ...this.snapshot.settings,
          voice: constrainedVoice,
        },
        controls: this.computeControls(),
      });
    } catch (error) {
      loadedEngine?.dispose();
      this.engine = null;
      this.initPromise = null;
      const message = error instanceof Error ? error.message : String(error);

      this.updateSnapshot({
        modelPhase: 'error',
        modelStatus: null,
        controls: this.computeControls(),
        errorEvent: this.makeError(
          'model-load',
          `Грешка при зареждане: ${message}`,
        ),
      });
    }
  }

  private ensureDocument(
    rawText: string,
    defaultVoice: VoiceId,
  ): ParsedDocument | null {
    const nextDocKey = `${defaultVoice}\0${rawText}`;
    if (nextDocKey !== this.currentDocKey || !this.currentDoc) {
      this.currentDoc = parseDocument(rawText, defaultVoice);
      this.currentDocKey = nextDocKey;
    }
    return this.currentDoc;
  }

  private async playFrom(
    startIndex: number,
    rawText: string,
    settings: UiSettings,
  ): Promise<void> {
    if (!this.engine) {
      return;
    }

    const doc = this.ensureDocument(rawText, settings.voice);
    if (!doc || doc.sentences.length === 0) {
      this.updateSnapshot({
        errorEvent: this.makeError('validation', 'Въведете текст за синтез.'),
      });
      return;
    }

    const start = Math.max(0, Math.min(startIndex, doc.sentences.length - 1));
    const nextCacheKey = `${getSettingsKey(settings)}\0${rawText}`;
    if (nextCacheKey !== this.cacheKey) {
      this.audioCache.clear();
      this.cacheKey = nextCacheKey;
    }

    this.pendingResumeIndex = null;
    this.activeSentenceIndex = start;
    this.activeSettingsKey = getSettingsKey(settings);

    const gen = ++this.playbackGeneration;
    this.abortController?.abort();
    this.player.stop();

    const controller = new AbortController();
    this.abortController = controller;

    const isUncachedStart = !this.audioCache.has(start);
    this.updateSnapshot({
      mode: 'reader',
      document: doc,
      activeSentence: isUncachedStart
        ? {
            index: start,
            loading: true,
            scrollSeq: ++this.scrollSeq,
          }
        : this.snapshot.activeSentence,
      run: isUncachedStart
        ? { message: 'Поставям ударения…', indeterminate: true }
        : this.snapshot.run,
      controls: this.computeControls(),
    });

    await this.player.start();
    if (gen !== this.playbackGeneration || controller.signal.aborted) {
      return;
    }

    try {
      for (let i = start; i < doc.sentences.length; i++) {
        await this.player.waitForQueueSpace(MAX_PREFETCH, controller.signal);
        if (gen !== this.playbackGeneration || controller.signal.aborted) {
          break;
        }

        const cached = this.audioCache.get(i);
        if (cached) {
          this.player.enqueue(i, cached.pcm, cached.sampleRate);
          continue;
        }

        const item = doc.sentences[i];
        const result = await this.engine.synthesizeOne(item.synthText, {
          voice: item.voice,
          speed: settings.speed,
          useStress: true,
          signal: controller.signal,
          onPhase: (phase) => {
            if (gen !== this.playbackGeneration || controller.signal.aborted) {
              return;
            }
            if (this.player.currentSentenceIndex === null) {
              this.updateSnapshot({
                run: {
                  message:
                    phase === 'stress' ? 'Поставям ударения…' : 'Синтезирам…',
                  indeterminate: true,
                },
              });
            }
          },
        });

        if (
          gen !== this.playbackGeneration ||
          controller.signal.aborted ||
          !result
        ) {
          break;
        }

        const entry = {
          pcm: result.pcm,
          sampleRate: result.sampleRate,
        };
        this.audioCache.set(i, entry);
        this.player.enqueue(i, entry.pcm, entry.sampleRate);
      }

      if (gen !== this.playbackGeneration) {
        return;
      }

      if (controller.signal.aborted) {
        this.player.stop();
        this.updateSnapshot({
          activeSentence: null,
          run: { message: 'Спряно', indeterminate: false },
        });
        return;
      }

      this.player.finish();
    } catch (error) {
      if (gen !== this.playbackGeneration) {
        return;
      }
      this.player.stop();
      const message = error instanceof Error ? error.message : String(error);
      this.updateSnapshot({
        activeSentence: null,
        run: null,
        errorEvent: this.makeError(
          'synthesize',
          `Грешка при синтез: ${message}`,
        ),
      });
    } finally {
      if (this.abortController === controller) {
        this.abortController = null;
      }
      this.updateSnapshot({ controls: this.computeControls() });
    }
  }

  private stopPlayback(runLabel: string | null): void {
    this.pendingResumeIndex = null;
    this.activeSentenceIndex = null;
    this.activeSettingsKey = '';
    this.playbackGeneration++;
    this.abortController?.abort();
    this.abortController = null;
    this.player.stop();

    this.updateSnapshot({
      activeSentence: null,
      run: runLabel ? { message: runLabel, indeterminate: false } : null,
      controls: this.computeControls(),
    });
  }

  private applyLiveSettings(settings: UiSettings): void {
    if (!this.engine) {
      return;
    }

    const nextKey = getSettingsKey(settings);
    if (nextKey === this.activeSettingsKey) {
      return;
    }

    if (this.player.isPaused || this.pendingResumeIndex !== null) {
      const resumeIdx =
        this.player.currentSentenceIndex ??
        this.activeSentenceIndex ??
        this.pendingResumeIndex;
      if (resumeIdx === null) {
        return;
      }

      this.playbackGeneration++;
      this.abortController?.abort();
      this.abortController = null;
      this.player.stop();
      this.pendingResumeIndex = resumeIdx;
      this.activeSentenceIndex = resumeIdx;
      this.activeSettingsKey = nextKey;

      const runState: RunState | null = this.currentDoc
        ? {
            message: formatSentenceStatus(
              resumeIdx,
              this.currentDoc.sentences.length,
              true,
            ),
            current: resumeIdx + 1,
            total: this.currentDoc.sentences.length,
            indeterminate: false,
          }
        : this.snapshot.run;

      this.updateSnapshot({
        activeSentence: {
          index: resumeIdx,
          loading: false,
          scrollSeq: this.scrollSeq,
        },
        run: runState,
        controls: this.computeControls(),
      });
      return;
    }

    if (this.player.isActive || this.abortController !== null) {
      const restartIdx =
        this.player.currentSentenceIndex ?? this.activeSentenceIndex ?? 0;
      void this.playFrom(restartIdx, this.snapshot.text, settings);
    }
  }

  private computeControls(): ControlsState {
    return {
      isReady: this.engine !== null,
      isSynthesizing: this.abortController !== null,
      isStreaming: this.player.isActive || this.pendingResumeIndex !== null,
      isPaused: this.player.isPaused || this.pendingResumeIndex !== null,
    };
  }

  private makeError(
    kind: SessionErrorEvent['kind'],
    message: string,
  ): SessionErrorEvent {
    return {
      id: ++this.errorSeq,
      kind,
      message,
    };
  }

  private updateSnapshot(partial: Partial<TtsSessionSnapshot>): void {
    this.snapshot = {
      ...this.snapshot,
      ...partial,
    };
    for (const listener of this.listeners) {
      listener();
    }
  }
}
