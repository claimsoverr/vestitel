import { StreamPlayer } from './player';
import { WakeLockController } from './wake-lock';
import {
  DEFAULT_VOICE,
  encodeWavPcm16,
  findSentenceSpanInRawText,
  parseDocument,
  resolveVoice,
  TtsEngine,
  type ParsedDocument,
  type TextSpan,
  type VoiceId,
} from './tts-engine';

const MIN_PREFETCH_SECONDS = 20;
const MAX_PREFETCH_SENTENCES = 12;
const KEEP_AWAKE_STORAGE_KEY = 'vestitel:keep-awake';
const VOICE_STORAGE_KEY = 'vestitel:voice';
const SPEED_STORAGE_KEY = 'vestitel:speed';
const MEDIA_TITLE_MAX_LEN = 72;

export const SPEED_PRESETS = [
  0.75,
  0.9,
  1,
  1.1,
  1.25,
  1.5,
  1.75,
  2,
  2.5,
] as const;

const DEFAULT_SPEED_INDEX = SPEED_PRESETS.indexOf(1);

const EMPTY_DOCUMENT: ParsedDocument = {
  sentences: [],
  paragraphCount: 0,
  hasVoiceTags: false,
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
  isBuffering: boolean;
  isStreaming: boolean;
  isPaused: boolean;
  isExporting: boolean;
  canStepBackward: boolean;
  canStepForward: boolean;
}

export interface SessionErrorEvent {
  id: number;
  kind: 'model-load' | 'validation' | 'synthesize' | 'export' | 'wake-lock';
  message: string;
}

export interface KeepAwakeState {
  supported: boolean;
  enabled: boolean;
  active: boolean;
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
  keepAwake: KeepAwakeState;
  errorEvent: SessionErrorEvent | null;
}

function readStorage(key: string): string | null {
  try {
    return localStorage.getItem(key);
  } catch {
    return null;
  }
}

function writeStorage(key: string, value: string | null): void {
  try {
    if (value === null) {
      localStorage.removeItem(key);
    } else {
      localStorage.setItem(key, value);
    }
  } catch {
    // Ignore storage access errors.
  }
}

function readInitialSettings(): UiSettings {
  const storedVoice = readStorage(VOICE_STORAGE_KEY);
  const voice: VoiceId =
    storedVoice === 'woman' || storedVoice === 'man'
      ? storedVoice
      : DEFAULT_VOICE;

  const rawSpeed = readStorage(SPEED_STORAGE_KEY);
  const parsedSpeed = rawSpeed !== null ? Number(rawSpeed) : NaN;
  const speed =
    Number.isFinite(parsedSpeed) && parsedSpeed >= 0.5 && parsedSpeed <= 3
      ? parsedSpeed
      : 1;

  return { voice, speed };
}

function truncateMediaTitle(text: string): string {
  const normalized = text.replace(/\s+/g, ' ').trim();
  if (normalized.length === 0) {
    return 'Вестител';
  }
  if (normalized.length <= MEDIA_TITLE_MAX_LEN) {
    return normalized;
  }
  return `${normalized.slice(0, MEDIA_TITLE_MAX_LEN - 1).trimEnd()}…`;
}

function getSettingsKey(settings: UiSettings): string {
  return `${settings.voice}|${settings.speed}`;
}

function getCacheKey(settings: UiSettings, rawText: string): string {
  return `${getSettingsKey(settings)}\0${rawText}`;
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
  private readonly wakeLock: WakeLockController;
  private keepAwakeEnabled = false;
  private lastMediaPlaybackState: MediaSessionPlaybackState | null = null;
  private lastMediaMetadataKey = '';
  private cachedMediaArtworkBase = '';
  private cachedMediaArtwork: MediaImage[] | undefined;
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
  private synthesizingIndex: number | null = null;
  private synthesizingPhase: 'stress' | 'synth' = 'synth';
  private activeSettingsKey = '';
  private pendingResumeIndex: number | null = null;
  private errorSeq = 0;
  private scrollSeq = 0;
  private selectionSeq = 0;
  private readonly listeners = new Set<() => void>();

  private snapshot: TtsSessionSnapshot = {
    modelPhase: 'loading',
    modelStatus: { message: 'Зареждам гласовия модел…', progress: 0 },
    availableVoices: [DEFAULT_VOICE],
    mode: 'edit',
    text: '',
    document: EMPTY_DOCUMENT,
    settings: readInitialSettings(),
    activeSentence: null,
    cursorSentenceIndex: null,
    pendingEditorSelection: null,
    run: null,
    exportState: null,
    controls: {
      isReady: false,
      isSynthesizing: false,
      isBuffering: false,
      isStreaming: false,
      isPaused: false,
      isExporting: false,
      canStepBackward: false,
      canStepForward: false,
    },
    keepAwake: {
      supported: false,
      enabled: false,
      active: false,
    },
    errorEvent: null,
  };

  constructor() {
    this.wakeLock = new WakeLockController({
      onStateChange: (active) => {
        if (this.snapshot.keepAwake.active !== active) {
          this.updateSnapshot({
            keepAwake: {
              ...this.snapshot.keepAwake,
              active,
            },
          });
        }
      },
      onError: () => {
        this.keepAwakeEnabled = false;
        writeStorage(KEEP_AWAKE_STORAGE_KEY, null);
        this.wakeLock.setDesired(false);
        this.updateSnapshot({
          keepAwake: {
            supported: this.wakeLock.supported,
            enabled: false,
            active: false,
          },
          errorEvent: this.makeError(
            'wake-lock',
            'Неуспешно задържане на екрана активен.',
          ),
        });
      },
    });

    this.keepAwakeEnabled =
      this.wakeLock.supported && readStorage(KEEP_AWAKE_STORAGE_KEY) === '1';
    this.snapshot = {
      ...this.snapshot,
      keepAwake: {
        supported: this.wakeLock.supported,
        enabled: this.keepAwakeEnabled,
        active: false,
      },
    };

    this.player.onChange = () => {
      this.updateSnapshot({ controls: this.computeControls() });
    };

    this.player.onExternalPause = () => {
      this.syncStatusAfterPauseToggle();
    };

    this.player.onExternalResume = () => {
      this.syncStatusAfterPauseToggle();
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

      const nextRun =
        index !== null
          ? (this.makeSentenceRun(index, this.player.isPaused) ??
            this.snapshot.run)
          : this.snapshot.run;

      this.updateSnapshot({
        activeSentence,
        cursorSentenceIndex: this.cursorSentenceIndex,
        run: nextRun,
        controls: this.computeControls(),
      });
    };

    this.player.onUnderrun = () => {
      const targetIndex = this.synthesizingIndex ?? this.activeSentenceIndex;
      if (targetIndex === null || this.currentDoc.sentences.length === 0) {
        return;
      }
      this.activeSentenceIndex = targetIndex;
      this.cursorSentenceIndex = targetIndex;
      this.updateSnapshot({
        ...this.makeLoadingUpdate(
          targetIndex,
          this.formatSynthesizingMessage(this.synthesizingPhase),
        ),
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

    this.initMediaSession();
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

    if (this.player.isActive || this.abortController !== null) {
      this.stopPlayback(null, false);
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
      this.enterEditMode(doc, keepIndex);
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

  togglePlay(): void {
    if (this.snapshot.modelPhase === 'error') {
      this.retryInit();
      return;
    }

    if (!this.engine) {
      return;
    }

    if (this.player.hasQueuedAudio || this.pendingResumeIndex !== null) {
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
    const nextIndex = this.getStepTarget(delta, doc.sentences.length);
    if (nextIndex === null) {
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

  stepSpeed(delta: -1 | 1): void {
    const idx = SPEED_PRESETS.indexOf(
      this.snapshot.settings.speed as (typeof SPEED_PRESETS)[number],
    );
    const currentIdx = idx === -1 ? DEFAULT_SPEED_INDEX : idx;
    const nextIdx = Math.max(
      0,
      Math.min(SPEED_PRESETS.length - 1, currentIdx + delta),
    );
    this.updateSettings({ speed: SPEED_PRESETS[nextIdx] });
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
    this.enterEditMode(doc, index);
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
      this.syncStatusAfterPauseToggle();
    });
  }

  setKeepAwake(enabled: boolean): void {
    if (!this.wakeLock.supported) {
      return;
    }
    this.keepAwakeEnabled = enabled;
    writeStorage(KEEP_AWAKE_STORAGE_KEY, enabled ? '1' : null);
    this.updateSnapshot({
      keepAwake: {
        supported: this.wakeLock.supported,
        enabled,
        active: this.snapshot.keepAwake.active,
      },
    });
  }

  toggleKeepAwake(): void {
    this.setKeepAwake(!this.keepAwakeEnabled);
  }

  stop(): void {
    this.stopPlayback('Спряно', false);
  }

  updateSettings(partial: Partial<UiSettings>): void {
    const voice = resolveVoice(
      partial.voice ?? this.snapshot.settings.voice,
      this.snapshot.availableVoices,
    );
    const rawSpeed = partial.speed ?? this.snapshot.settings.speed;
    const speed = Number.isFinite(rawSpeed) && rawSpeed > 0 ? rawSpeed : 1;

    const nextSettings: UiSettings = { voice, speed };
    writeStorage(VOICE_STORAGE_KEY, voice);
    writeStorage(SPEED_STORAGE_KEY, String(speed));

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
    const expectedCacheKey = getCacheKey(settings, rawText);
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

  private enterEditMode(doc: ParsedDocument, targetIndex: number | null): void {
    this.stopPlayback(null, targetIndex !== null);
    this.cursorSentenceIndex =
      targetIndex !== null && doc.sentences.length > 0
        ? Math.max(0, Math.min(targetIndex, doc.sentences.length - 1))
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
  }

  private getStepTarget(delta: -1 | 1, total: number): number | null {
    if (total === 0) {
      return null;
    }
    const base =
      this.activeSentenceIndex ??
      this.cursorSentenceIndex ??
      (delta > 0 ? -1 : 0);
    const nextIndex = base + delta;
    if (nextIndex < 0 || nextIndex >= total) {
      return null;
    }
    return nextIndex;
  }

  private makeSentenceRun(index: number, paused: boolean): RunState | null {
    const total = this.currentDoc.sentences.length;
    if (total === 0) {
      return null;
    }
    return {
      message: formatSentenceStatus(index, total, paused),
      current: index + 1,
      total,
      indeterminate: false,
    };
  }

  private makeLoadingUpdate(
    index: number,
    message: string,
  ): Pick<TtsSessionSnapshot, 'activeSentence' | 'cursorSentenceIndex' | 'run'> {
    const total = this.currentDoc.sentences.length;
    return {
      activeSentence: {
        index,
        loading: true,
        scrollSeq: ++this.scrollSeq,
      },
      cursorSentenceIndex: index,
      run: {
        message,
        current: index + 1,
        total,
        indeterminate: true,
      },
    };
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
      this.requestPersistentStorage();

      const voices = loadedEngine.voices;
      const constrainedVoice = resolveVoice(
        this.snapshot.settings.voice,
        voices,
      );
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

  private requestPersistentStorage(): void {
    if (
      typeof navigator === 'undefined' ||
      !navigator.storage ||
      typeof navigator.storage.persist !== 'function'
    ) {
      return;
    }

    void (async () => {
      try {
        if (typeof navigator.storage.persisted === 'function') {
          const alreadyPersisted = await navigator.storage.persisted();
          if (alreadyPersisted) {
            return;
          }
        }
        await navigator.storage.persist();
      } catch {
        // Ignore storage persistence errors or browser denials.
      }
    })();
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
    const nextCacheKey = getCacheKey(settings, rawText);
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
      ...(isUncachedStart
        ? this.makeLoadingUpdate(start, 'Поставям ударения…')
        : {}),
      controls: this.computeControls(),
    });

    await this.player.start();
    if (gen !== this.playbackGeneration || controller.signal.aborted) {
      return;
    }

    try {
      for (let i = start; i < doc.sentences.length; i++) {
        await this.player.waitForQueueSpace(
          MIN_PREFETCH_SECONDS,
          MAX_PREFETCH_SENTENCES,
          controller.signal,
        );
        if (gen !== this.playbackGeneration || controller.signal.aborted) {
          break;
        }

        const cached = this.audioCache.get(i);
        if (cached) {
          this.synthesizingIndex = null;
          this.player.enqueue(i, cached.pcm, cached.sampleRate);
          continue;
        }

        this.synthesizingIndex = i;
        this.synthesizingPhase = 'stress';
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
            this.synthesizingPhase = phase;
            if (
              this.player.currentSentenceIndex === null ||
              this.player.isStarved
            ) {
              const message = this.formatSynthesizingMessage(phase);
              const needsLoadingUpdate =
                this.snapshot.activeSentence?.index !== i ||
                !this.snapshot.activeSentence.loading;
              if (needsLoadingUpdate) {
                this.activeSentenceIndex = i;
                this.cursorSentenceIndex = i;
                this.updateSnapshot(this.makeLoadingUpdate(i, message));
              } else {
                this.updateSnapshot({
                  run: {
                    message,
                    current: i + 1,
                    total: doc.sentences.length,
                    indeterminate: true,
                  },
                });
              }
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
        this.synthesizingIndex = null;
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
        this.synthesizingIndex = null;
      }
      this.updateSnapshot({ controls: this.computeControls() });
    }
  }

  private formatSynthesizingMessage(phase: 'stress' | 'synth'): string {
    return phase === 'stress' ? 'Поставям ударения…' : 'Синтезирам…';
  }

  private stopPlayback(runLabel: string | null, preserveCursor: boolean): void {
    this.pendingResumeIndex = null;
    this.activeSentenceIndex = null;
    this.synthesizingIndex = null;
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
      this.synthesizingIndex = null;
      this.player.stop();
      this.pendingResumeIndex = resumeIdx;
      this.activeSentenceIndex = resumeIdx;
      this.cursorSentenceIndex = resumeIdx;
      this.activeSettingsKey = nextKey;

      this.updateSnapshot({
        activeSentence: {
          index: resumeIdx,
          loading: false,
          scrollSeq: this.scrollSeq,
        },
        cursorSentenceIndex: resumeIdx,
        run: this.makeSentenceRun(resumeIdx, true) ?? this.snapshot.run,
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
    const isSynthesizing = this.abortController !== null;
    const isPaused = this.player.isPaused || this.pendingResumeIndex !== null;

    return {
      isReady: this.engine !== null,
      isSynthesizing,
      isBuffering:
        isSynthesizing &&
        !this.player.hasQueuedAudio &&
        this.pendingResumeIndex === null,
      isStreaming: this.player.isActive || this.pendingResumeIndex !== null,
      isPaused,
      isExporting: this.exportAbortController !== null,
      canStepBackward: this.getStepTarget(-1, total) !== null,
      canStepForward: this.getStepTarget(1, total) !== null,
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

  private syncStatusAfterPauseToggle(): void {
    const idx = this.player.currentSentenceIndex ?? this.activeSentenceIndex;
    const nextRun =
      idx !== null ? this.makeSentenceRun(idx, this.player.isPaused) : null;
    if (nextRun) {
      this.updateSnapshot({
        run: nextRun,
        controls: this.computeControls(),
      });
      return;
    }
    this.updateSnapshot({ controls: this.computeControls() });
  }

  private initMediaSession(): void {
    if (typeof navigator === 'undefined' || !('mediaSession' in navigator)) {
      return;
    }

    const bind = (
      action: MediaSessionAction,
      handler: MediaSessionActionHandler,
    ): void => {
      try {
        navigator.mediaSession.setActionHandler(action, handler);
      } catch {
        // Ignore unsupported actions.
      }
    };

    bind('play', () => {
      if (this.player.isPaused || this.pendingResumeIndex !== null) {
        this.togglePause();
        return;
      }
      if (!this.player.isActive && this.abortController === null) {
        this.togglePlay();
      }
    });
    bind('pause', () => {
      if (this.player.isActive && !this.player.isPaused) {
        this.togglePause();
      }
    });
    bind('stop', () => {
      this.stop();
    });
    bind('previoustrack', () => {
      this.stepSentence(-1);
    });
    bind('nexttrack', () => {
      this.stepSentence(1);
    });
  }

  private getMediaArtwork(): MediaImage[] | undefined {
    if (typeof window === 'undefined') {
      return undefined;
    }
    if (this.cachedMediaArtwork && this.cachedMediaArtworkBase === this.baseUrl) {
      return this.cachedMediaArtwork;
    }
    this.cachedMediaArtworkBase = this.baseUrl;
    this.cachedMediaArtwork = [
      {
        src: new URL(
          `${this.baseUrl}icons/pwa-192x192.png`,
          window.location.href,
        ).href,
        sizes: '192x192',
        type: 'image/png',
      },
      {
        src: new URL(
          `${this.baseUrl}icons/pwa-512x512.png`,
          window.location.href,
        ).href,
        sizes: '512x512',
        type: 'image/png',
      },
    ];
    return this.cachedMediaArtwork;
  }

  private syncPlaybackEnvironment(): void {
    this.syncMediaSession();
    this.syncWakeLock();
  }

  private syncMediaSession(): void {
    if (typeof navigator === 'undefined' || !('mediaSession' in navigator)) {
      return;
    }

    let playbackState: MediaSessionPlaybackState = 'none';
    if (this.player.isPaused || this.pendingResumeIndex !== null) {
      playbackState = 'paused';
    } else if (this.player.isActive || this.abortController !== null) {
      playbackState = 'playing';
    }

    if (this.lastMediaPlaybackState !== playbackState) {
      navigator.mediaSession.playbackState = playbackState;
      this.lastMediaPlaybackState = playbackState;
    }

    if (playbackState === 'none') {
      if (this.lastMediaMetadataKey !== '') {
        navigator.mediaSession.metadata = null;
        this.lastMediaMetadataKey = '';
      }
      return;
    }

    if (typeof MediaMetadata === 'undefined') {
      return;
    }

    const idx =
      this.player.currentSentenceIndex ??
      this.activeSentenceIndex ??
      this.cursorSentenceIndex;
    const total = this.currentDoc.sentences.length;
    const sentence =
      idx !== null && idx >= 0 && idx < total
        ? this.currentDoc.sentences[idx]
        : null;
    const title = sentence ? truncateMediaTitle(sentence.displayText) : 'Вестител';
    const artist =
      total > 0 && idx !== null
        ? `Вестител · Изречение ${idx + 1} от ${total}`
        : 'Вестител';
    const voice = sentence?.voice ?? this.snapshot.settings.voice;
    const album = voice === 'man' ? 'Мъжки глас' : 'Женски глас';
    const metadataKey = `${title}\0${artist}\0${album}`;

    if (metadataKey !== this.lastMediaMetadataKey) {
      navigator.mediaSession.metadata = new MediaMetadata({
        title,
        artist,
        album,
        artwork: this.getMediaArtwork(),
      });
      this.lastMediaMetadataKey = metadataKey;
    }
  }

  private syncWakeLock(): void {
    const shouldHold =
      this.keepAwakeEnabled &&
      (this.abortController !== null ||
        (this.player.isActive && !this.player.isPaused));
    this.wakeLock.setDesired(shouldHold);
  }

  private updateSnapshot(partial: Partial<TtsSessionSnapshot>): void {
    this.snapshot = {
      ...this.snapshot,
      ...partial,
    };
    this.syncPlaybackEnvironment();
    for (const listener of this.listeners) {
      listener();
    }
  }
}
