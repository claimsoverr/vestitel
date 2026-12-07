import { StreamPlayer } from './player';
import {
  encodeWavPcm16,
  findSentenceSpanInRawText,
  parseDocument,
  TtsEngine,
  type ParsedDocument,
  type TextSpan,
  type VoiceId,
} from './tts-engine';

const MAX_PREFETCH = 3;

const EMPTY_DOCUMENT: ParsedDocument = {
  sentences: [],
  paragraphCount: 0,
};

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

export interface PendingEditorSelection extends TextSpan {
  seq: number;
}

export interface ExportState {
  current: number;
  total: number;
}

export interface ControlsState {
  isReady: boolean;
  isSynthesizing: boolean;
  isStreaming: boolean;
  isPaused: boolean;
  isExporting: boolean;
  canStepBackward: boolean;
  canStepForward: boolean;
}

export interface SessionErrorEvent {
  id: number;
  kind: 'model-load' | 'validation' | 'synthesize' | 'export';
  message: string;
}

export interface TtsSessionSnapshot {
  modelPhase: ModelLoadPhase;
  modelStatus: { message: string; progress?: number } | null;
  availableVoices: readonly VoiceId[];
  mode: UiMode;
  text: string;
  document: ParsedDocument;
  settings: UiSettings;
  activeSentence: ActiveSentenceState | null;
  cursorSentenceIndex: number | null;
  pendingEditorSelection: PendingEditorSelection | null;
  run: RunState | null;
  exportState: ExportState | null;
  controls: ControlsState;
  errorEvent: SessionErrorEvent | null;
}

function getSettingsKey(settings: UiSettings): string {
  return `${settings.voice}|${settings.speed}`;
}

function formatSentenceStatus(
  index: number,
  total: number,
  paused: boolean,
): string {
  const stateLabel = paused ? 'на пауза' : 'свири…';
  return `Изречение ${index + 1} от ${total} · ${stateLabel}`;
}

export class TtsSession {
  private readonly player = new StreamPlayer();
  private engine: TtsEngine | null = null;
  private baseUrl = '/';
  private initPromise: Promise<void> | null = null;
  private abortController: AbortController | null = null;
  private exportAbortController: AbortController | null = null;
  private currentDoc: ParsedDocument = EMPTY_DOCUMENT;
  private currentDocKey = '';
  private cacheKey = '';
  private readonly audioCache = new Map<
    number,
    { pcm: Float32Array; sampleRate: number }
  >();
  private playbackGeneration = 0;
  private activeSentenceIndex: number | null = null;
  private cursorSentenceIndex: number | null = null;
  private activeSettingsKey = '';
  private pendingResumeIndex: number | null = null;
  private errorSeq = 0;
  private scrollSeq = 0;
  private selectionSeq = 0;
  private readonly listeners = new Set<() => void>();

  private snapshot: TtsSessionSnapshot = {
    modelPhase: 'loading',
    modelStatus: { message: 'Зареждам гласовия модел…', progress: 0 },
    availableVoices: ['woman'],
    mode: 'edit',
    text: '',
    document: EMPTY_DOCUMENT,
    settings: { voice: 'woman', speed: 1 },
    activeSentence: null,
    cursorSentenceIndex: null,
    pendingEditorSelection: null,
    run: null,
    exportState: null,
    controls: {
      isReady: false,
      isSynthesizing: false,
      isStreaming: false,
      isPaused: false,
      isExporting: false,
      canStepBackward: false,
      canStepForward: false,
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
        this.cursorSentenceIndex = index;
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
      if (index !== null && this.currentDoc.sentences.length > 0) {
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
        cursorSentenceIndex: this.cursorSentenceIndex,
        run: nextRun,
        controls: this.computeControls(),
      });
    };

    this.player.onComplete = () => {
      this.pendingResumeIndex = null;
      this.activeSentenceIndex = null;
      this.cursorSentenceIndex = null;
      this.activeSettingsKey = '';
      this.updateSnapshot({
        activeSentence: null,
        cursorSentenceIndex: null,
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
      modelStatus: { message: 'Зареждам гласовия модел…', progress: 0 },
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
    this.cacheKey = '';

    const doc = this.ensureDocument(nextText, this.snapshot.settings.voice);
    if (doc.sentences.length === 0) {
      this.cursorSentenceIndex = null;
    } else if (this.cursorSentenceIndex !== null) {
      this.cursorSentenceIndex = Math.min(
        this.cursorSentenceIndex,
        doc.sentences.length - 1,
      );
    }

    this.updateSnapshot({
      text: nextText,
      document: doc,
      cursorSentenceIndex: this.cursorSentenceIndex,
      controls: this.computeControls(),
    });
  }

  setMode(mode: UiMode): boolean {
    if (mode === this.snapshot.mode) {
      return true;
    }

    const doc = this.ensureDocument(
      this.snapshot.text,
      this.snapshot.settings.voice,
    );

    if (mode === 'edit') {
      const keepIndex = this.activeSentenceIndex ?? this.cursorSentenceIndex;
      this.stopPlayback(null, keepIndex !== null);
      this.cursorSentenceIndex =
        keepIndex !== null && doc.sentences.length > 0
          ? Math.max(0, Math.min(keepIndex, doc.sentences.length - 1))
          : null;

      const span =
        this.cursorSentenceIndex !== null
          ? findSentenceSpanInRawText(
              this.snapshot.text,
              doc.sentences,
              this.cursorSentenceIndex,
            )
          : null;

      this.updateSnapshot({
        mode: 'edit',
        document: doc,
        cursorSentenceIndex: this.cursorSentenceIndex,
        pendingEditorSelection: span
          ? { ...span, seq: ++this.selectionSeq }
          : null,
        controls: this.computeControls(),
      });
      return true;
    }

    if (doc.sentences.length === 0) {
      this.updateSnapshot({
        errorEvent: this.makeError('validation', 'Въведете текст за четене.'),
      });
      return false;
    }

    this.updateSnapshot({
      mode: 'reader',
      document: doc,
      controls: this.computeControls(),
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

  restart(): boolean {
    return this.synthesize();
  }

  togglePlay(): void {
    if (this.snapshot.modelPhase === 'error') {
      this.retryInit();
      return;
    }

    if (!this.engine) {
      return;
    }

    if (this.player.isActive || this.pendingResumeIndex !== null) {
      this.togglePause();
      return;
    }

    if (this.abortController !== null) {
      this.stop();
      return;
    }

    const trimmed = this.snapshot.text.trim();
    if (trimmed.length === 0) {
      this.updateSnapshot({
        errorEvent: this.makeError('validation', 'Въведете текст за синтез.'),
      });
      return;
    }

    const startIndex = this.cursorSentenceIndex ?? 0;
    void this.playFrom(startIndex, this.snapshot.text, this.snapshot.settings);
  }

  stepSentence(delta: -1 | 1): void {
    const doc = this.ensureDocument(
      this.snapshot.text,
      this.snapshot.settings.voice,
    );
    if (doc.sentences.length === 0) {
      return;
    }

    const base =
      this.activeSentenceIndex ??
      this.cursorSentenceIndex ??
      (delta > 0 ? -1 : 0);
    const nextIndex = base + delta;
    if (nextIndex < 0 || nextIndex >= doc.sentences.length) {
      return;
    }

    if (this.engine) {
      void this.playFrom(nextIndex, this.snapshot.text, this.snapshot.settings);
      return;
    }

    this.cursorSentenceIndex = nextIndex;
    this.updateSnapshot({
      cursorSentenceIndex: nextIndex,
      controls: this.computeControls(),
    });
  }

  editSentence(index: number): void {
    const doc = this.ensureDocument(
      this.snapshot.text,
      this.snapshot.settings.voice,
    );
    if (doc.sentences.length === 0) {
      this.setMode('edit');
      return;
    }

    const clamped = Math.max(0, Math.min(index, doc.sentences.length - 1));
    this.cursorSentenceIndex = clamped;
    this.stopPlayback(null, true);

    const span = findSentenceSpanInRawText(
      this.snapshot.text,
      doc.sentences,
      clamped,
    );

    this.updateSnapshot({
      mode: 'edit',
      document: doc,
      cursorSentenceIndex: clamped,
      pendingEditorSelection: span
        ? { ...span, seq: ++this.selectionSeq }
        : null,
      controls: this.computeControls(),
    });
  }

  clearResumeBookmark(): void {
    if (this.player.isActive || this.abortController !== null) {
      return;
    }
    if (this.cursorSentenceIndex === null) {
      return;
    }
    this.cursorSentenceIndex = null;
    this.updateSnapshot({
      cursorSentenceIndex: null,
      controls: this.computeControls(),
    });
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
      if (idx !== null && this.currentDoc.sentences.length > 0) {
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
    this.stopPlayback('Спряно', false);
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
    const doc = this.ensureDocument(this.snapshot.text, nextSettings.voice);
    this.updateSnapshot({
      settings: nextSettings,
      document: doc,
      controls: this.computeControls(),
    });
    this.applyLiveSettings(nextSettings);
  }

  async exportWav(): Promise<{ blob: Blob; filename: string } | null> {
    if (!this.engine || this.exportAbortController) {
      return null;
    }

    const rawText = this.snapshot.text;
    const settings = this.snapshot.settings;
    const doc = this.ensureDocument(rawText, settings.voice);

    if (doc.sentences.length === 0) {
      this.updateSnapshot({
        errorEvent: this.makeError('validation', 'Въведете текст за експорт.'),
      });
      return null;
    }

    const controller = new AbortController();
    this.exportAbortController = controller;
    const expectedCacheKey = `${getSettingsKey(settings)}\0${rawText}`;
    const total = doc.sentences.length;
    const chunks: Float32Array[] = [];
    let sampleRate = 24000;

    this.updateSnapshot({
      exportState: { current: 0, total },
      controls: this.computeControls(),
    });

    try {
      for (let i = 0; i < total; i++) {
        if (controller.signal.aborted) {
          return null;
        }

        this.updateSnapshot({
          exportState: { current: i + 1, total },
        });

        const canUseCache =
          this.cacheKey === expectedCacheKey && this.audioCache.has(i);
        if (canUseCache) {
          const cached = this.audioCache.get(i);
          if (cached) {
            sampleRate = cached.sampleRate;
            chunks.push(cached.pcm);
            continue;
          }
        }

        const item = doc.sentences[i];
        const result = await this.engine.synthesizeOne(item.synthText, {
          voice: item.voice,
          speed: settings.speed,
          useStress: true,
          signal: controller.signal,
        });

        if (controller.signal.aborted || !result) {
          return null;
        }

        sampleRate = result.sampleRate;
        chunks.push(result.pcm);

        if (
          this.snapshot.text === rawText &&
          getSettingsKey(this.snapshot.settings) === getSettingsKey(settings)
        ) {
          if (this.cacheKey === '') {
            this.cacheKey = expectedCacheKey;
          }
          if (this.cacheKey === expectedCacheKey) {
            this.audioCache.set(i, {
              pcm: result.pcm,
              sampleRate: result.sampleRate,
            });
          }
        }
      }

      const blob = encodeWavPcm16(chunks, sampleRate);
      return { blob, filename: 'vestitel-audio.wav' };
    } catch (error) {
      if (controller.signal.aborted) {
        return null;
      }
      const message = error instanceof Error ? error.message : String(error);
      this.updateSnapshot({
        errorEvent: this.makeError(
          'export',
          `Грешка при експорт на WAV: ${message}`,
        ),
      });
      return null;
    } finally {
      if (this.exportAbortController === controller) {
        this.exportAbortController = null;
      }
      this.updateSnapshot({
        exportState: null,
        controls: this.computeControls(),
      });
    }
  }

  cancelExport(): void {
    if (!this.exportAbortController) {
      return;
    }
    this.exportAbortController.abort();
    this.exportAbortController = null;
    this.updateSnapshot({
      exportState: null,
      controls: this.computeControls(),
    });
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
      const doc = this.ensureDocument(this.snapshot.text, constrainedVoice);

      this.updateSnapshot({
        modelPhase: 'ready',
        modelStatus: null,
        availableVoices: voices,
        document: doc,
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
  ): ParsedDocument {
    const nextDocKey = `${defaultVoice}\0${rawText}`;
    if (nextDocKey !== this.currentDocKey) {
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
    if (doc.sentences.length === 0) {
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
    this.cursorSentenceIndex = start;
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
      cursorSentenceIndex: start,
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

  private stopPlayback(runLabel: string | null, preserveCursor: boolean): void {
    this.pendingResumeIndex = null;
    this.activeSentenceIndex = null;
    if (!preserveCursor) {
      this.cursorSentenceIndex = null;
    }
    this.activeSettingsKey = '';
    this.playbackGeneration++;
    this.abortController?.abort();
    this.abortController = null;
    this.player.stop();

    this.updateSnapshot({
      activeSentence: null,
      cursorSentenceIndex: this.cursorSentenceIndex,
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
      this.cursorSentenceIndex = resumeIdx;
      this.activeSettingsKey = nextKey;

      const runState: RunState | null =
        this.currentDoc.sentences.length > 0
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
        cursorSentenceIndex: resumeIdx,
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
    const total = this.currentDoc.sentences.length;
    const backBase = this.activeSentenceIndex ?? this.cursorSentenceIndex ?? 0;
    const fwdBase = this.activeSentenceIndex ?? this.cursorSentenceIndex ?? -1;

    return {
      isReady: this.engine !== null,
      isSynthesizing: this.abortController !== null,
      isStreaming: this.player.isActive || this.pendingResumeIndex !== null,
      isPaused: this.player.isPaused || this.pendingResumeIndex !== null,
      isExporting: this.exportAbortController !== null,
      canStepBackward: total > 0 && backBase - 1 >= 0,
      canStepForward: total > 0 && fwdBase + 1 < total,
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
