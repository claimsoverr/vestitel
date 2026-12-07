import './style.css';
import {
  registerTtsApp,
  type SelectSentenceDetail,
  type SynthesizeRequestDetail,
  type TtsAppElement,
  type UiMode,
  type UiSettings,
} from './app';
import { StreamPlayer } from './player';
import {
  parseDocument,
  TtsEngine,
  type ParsedDocument,
  type VoiceId,
} from './tts-engine';

registerTtsApp();

const MAX_PREFETCH = 3;

const app = document.querySelector('tts-app') as TtsAppElement;
const player = new StreamPlayer();

let engine: TtsEngine | null = null;
let abortController: AbortController | null = null;
let currentDoc: ParsedDocument | null = null;
let currentDocKey = '';
let renderedTextKey = '';
let cacheKey = '';
const audioCache = new Map<number, { pcm: Float32Array; sampleRate: number }>();
let playbackGeneration = 0;
let activeSentenceIndex: number | null = null;
let activeSettingsKey = '';
let pendingResumeIndex: number | null = null;

function getSettingsKey(settings: UiSettings): string {
  return `${settings.voice}|${settings.speed}|${settings.useStress}`;
}

function syncControls(): void {
  app.setControlsState({
    isReady: engine !== null,
    isSynthesizing: abortController !== null,
    isStreaming: player.isActive || pendingResumeIndex !== null,
    isPaused: player.isPaused || pendingResumeIndex !== null,
  });
}

function ensureDocument(rawText: string, defaultVoice: VoiceId): ParsedDocument | null {
  const nextDocKey = `${defaultVoice}\0${rawText}`;
  if (nextDocKey !== currentDocKey || !currentDoc) {
    currentDoc = parseDocument(rawText, defaultVoice);
    currentDocKey = nextDocKey;
    if (rawText !== renderedTextKey) {
      renderedTextKey = rawText;
      app.renderDocument(currentDoc);
    }
  }
  return currentDoc;
}

function formatSentenceStatus(index: number, total: number, paused: boolean): string {
  const stateLabel = paused ? 'на пауза' : 'свири…';
  return `Изречение ${index + 1} от ${total} · ${stateLabel}`;
}

async function preloadStress(): Promise<void> {
  if (!engine) {
    return;
  }
  try {
    await engine.preloadStress();
    app.setModelStatus('Готово');
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    app.setModelStatus('Готово');
    app.showError(`Моделът за ударения не се зареди: ${message}`);
  }
}

async function playFrom(
  startIndex: number,
  rawText: string,
  settings: UiSettings
): Promise<void> {
  if (!engine) {
    return;
  }

  const doc = ensureDocument(rawText, settings.voice);
  if (!doc || doc.sentences.length === 0) {
    app.showError('Въведете текст за синтез.');
    return;
  }

  const start = Math.max(0, Math.min(startIndex, doc.sentences.length - 1));
  const nextCacheKey = `${getSettingsKey(settings)}\0${rawText}`;
  if (nextCacheKey !== cacheKey) {
    audioCache.clear();
    cacheKey = nextCacheKey;
  }

  app.showError(null);
  app.setMode('reader');

  pendingResumeIndex = null;
  activeSentenceIndex = start;
  activeSettingsKey = getSettingsKey(settings);

  const gen = ++playbackGeneration;
  abortController?.abort();
  player.stop();

  const controller = new AbortController();
  abortController = controller;
  syncControls();

  if (!audioCache.has(start)) {
    app.setActiveSentence(start, { loading: true, scroll: true });
    app.setRun(settings.useStress ? 'Поставям ударения…' : 'Синтезирам…');
  }

  await player.start();
  if (gen !== playbackGeneration || controller.signal.aborted) {
    return;
  }

  try {
    for (let i = start; i < doc.sentences.length; i++) {
      await player.waitForQueueSpace(MAX_PREFETCH, controller.signal);
      if (gen !== playbackGeneration || controller.signal.aborted) {
        break;
      }

      const cached = audioCache.get(i);
      if (cached) {
        player.enqueue(i, cached.pcm, cached.sampleRate);
        continue;
      }

      const item = doc.sentences[i];
      const result = await engine.synthesizeOne(item.synthText, {
        voice: item.voice,
        speed: settings.speed,
        useStress: settings.useStress,
        signal: controller.signal,
        onPhase: (phase) => {
          if (gen !== playbackGeneration || controller.signal.aborted) {
            return;
          }
          if (player.currentSentenceIndex === null) {
            app.setRun(phase === 'stress' ? 'Поставям ударения…' : 'Синтезирам…');
          }
        },
      });

      if (gen !== playbackGeneration || controller.signal.aborted || !result) {
        break;
      }

      const entry = {
        pcm: result.pcm,
        sampleRate: result.sampleRate,
      };
      audioCache.set(i, entry);
      player.enqueue(i, entry.pcm, entry.sampleRate);
    }

    if (gen !== playbackGeneration) {
      return;
    }

    if (controller.signal.aborted) {
      player.stop();
      app.setActiveSentence(null);
      app.setRun('Спряно');
      return;
    }

    player.finish();
  } catch (error) {
    if (gen !== playbackGeneration) {
      return;
    }
    player.stop();
    app.setActiveSentence(null);
    app.setRun(null);
    const message = error instanceof Error ? error.message : String(error);
    app.showError(`Грешка при синтез: ${message}`);
  } finally {
    if (abortController === controller) {
      abortController = null;
    }
    syncControls();
  }
}

player.onChange = () => {
  syncControls();
};

player.onActiveSentenceChange = (index) => {
  if (index !== null) {
    activeSentenceIndex = index;
  }
  app.setActiveSentence(index, { loading: false, scroll: true });
  if (index !== null && currentDoc) {
    app.setRun(
      formatSentenceStatus(index, currentDoc.sentences.length, player.isPaused),
      index + 1,
      currentDoc.sentences.length
    );
  }
};

player.onComplete = () => {
  pendingResumeIndex = null;
  activeSentenceIndex = null;
  activeSettingsKey = '';
  app.setActiveSentence(null);
  app.setRun('Готово');
  syncControls();
};

function stopPlayback(runLabel: string | null): void {
  pendingResumeIndex = null;
  activeSentenceIndex = null;
  activeSettingsKey = '';
  playbackGeneration++;
  abortController?.abort();
  player.stop();
  app.setActiveSentence(null);
  app.setRun(runLabel);
  syncControls();
}

function applyLiveSettings(settings: UiSettings): void {
  if (!engine) {
    return;
  }

  const nextKey = getSettingsKey(settings);
  if (nextKey === activeSettingsKey) {
    return;
  }

  if (player.isPaused || pendingResumeIndex !== null) {
    const resumeIdx = player.currentSentenceIndex ?? activeSentenceIndex ?? pendingResumeIndex;
    if (resumeIdx === null) {
      return;
    }
    playbackGeneration++;
    abortController?.abort();
    player.stop();
    pendingResumeIndex = resumeIdx;
    activeSentenceIndex = resumeIdx;
    activeSettingsKey = nextKey;
    app.setActiveSentence(resumeIdx, { loading: false, scroll: false });
    if (currentDoc) {
      app.setRun(
        formatSentenceStatus(resumeIdx, currentDoc.sentences.length, true),
        resumeIdx + 1,
        currentDoc.sentences.length
      );
    }
    syncControls();
    return;
  }

  if (player.isActive || abortController !== null) {
    const restartIdx = player.currentSentenceIndex ?? activeSentenceIndex ?? 0;
    void playFrom(restartIdx, app.getText(), settings);
  }
}

app.addEventListener('tts-synthesize', (event) => {
  const customEvent = event as CustomEvent<SynthesizeRequestDetail>;
  void playFrom(0, customEvent.detail.text, customEvent.detail.settings);
});

app.addEventListener('tts-select-sentence', (event) => {
  const customEvent = event as CustomEvent<SelectSentenceDetail>;
  void playFrom(
    customEvent.detail.index,
    customEvent.detail.text,
    customEvent.detail.settings
  );
});

app.addEventListener('tts-mode-change', (event) => {
  const customEvent = event as CustomEvent<{ mode: UiMode }>;
  const targetMode = customEvent.detail.mode;
  if (targetMode === 'edit') {
    stopPlayback(null);
    app.setMode('edit');
    return;
  }

  const doc = ensureDocument(app.getText(), app.getSettings().voice);
  if (!doc || doc.sentences.length === 0) {
    app.showError('Въведете текст за синтез.');
    return;
  }
  app.showError(null);
  app.setMode('reader');
});

app.addEventListener('tts-text-change', () => {
  pendingResumeIndex = null;
  activeSentenceIndex = null;
  activeSettingsKey = '';
  audioCache.clear();
  currentDoc = null;
  currentDocKey = '';
  renderedTextKey = '';
  cacheKey = '';
});

app.addEventListener('tts-pause-toggle', () => {
  if (pendingResumeIndex !== null) {
    const resumeIndex = pendingResumeIndex;
    pendingResumeIndex = null;
    void playFrom(resumeIndex, app.getText(), app.getSettings());
    return;
  }
  if (!player.isActive) {
    return;
  }
  const toggleAction = player.isPaused ? player.resume() : player.pause();
  void toggleAction.then(() => {
    const idx = player.currentSentenceIndex;
    if (idx !== null && currentDoc) {
      app.setRun(
        formatSentenceStatus(idx, currentDoc.sentences.length, player.isPaused),
        idx + 1,
        currentDoc.sentences.length
      );
    }
  });
});

app.addEventListener('tts-stop', () => {
  stopPlayback('Спряно');
});

app.addEventListener('tts-settings-change', (event) => {
  const customEvent = event as CustomEvent<UiSettings>;
  const settings = customEvent.detail;
  if (settings.useStress && engine) {
    void preloadStress();
  }
  applyLiveSettings(settings);
});

async function init(): Promise<void> {
  syncControls();
  try {
    engine = await TtsEngine.load(`${import.meta.env.BASE_URL}bgmtts`, {
      onStatus: ({ message, progress }) => {
        app.setModelStatus(message, progress);
      },
    });
    app.setModelReady(engine.voices);
    syncControls();

    if (app.getSettings().useStress) {
      void preloadStress();
    }
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    app.setModelStatus(`Грешка при зареждане: ${message}`, undefined, true);
    app.showError(message);
  }
}

void init();
