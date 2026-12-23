import * as ort from 'onnxruntime-web/wasm';
import { Lexicon } from './phonemizer/g2p/lexicon.js';
import { createG2P, parseEnLex } from './phonemizer/g2p/text.js';
import { aloneText } from './phonemizer/g2p/normalize.js';
import { createStress } from './phonemizer/stress.js';
import { fitSentencePause, timeStretchWsola } from './dsp';
import {
  DEFAULT_VOICE,
  resolveVoice,
  type VoiceId,
  type WorkerEvent,
  type WorkerRequest,
} from './types';

type G2P = ReturnType<typeof createG2P>;
type StressEngine = ReturnType<typeof createStress>;

const SAMPLE_RATE = 24000;
const PUNCTUATION_CHARS = '.,!?;:—…"\'«»“”–()';

const MODEL_PATHS = {
  text: 'models/mv5000/text.int8.onnx',
  textExpectedBytes: 1978180,
  decoder: 'models/mv5000/decoder.int8.onnx',
  decoderExpectedBytes: 9818014,
  voices: 'models/mv5000/voices.json',
};

let baseUrl = '';

let g2p: G2P | null = null;
let lexicon: Lexicon | null = null;
let symbolsMap = new Map<string, number>();
let punctuationIds = new Set<number>();
let spaceTokenId: number | undefined;

let textSession: ort.InferenceSession | null = null;
let decoderSession: ort.InferenceSession | null = null;
let voices: VoiceId[] = [DEFAULT_VOICE];
let hasVoiceInput = false;

let stressSession: ort.InferenceSession | null = null;
let stressEngine: StressEngine | null = null;
let stressPromise: Promise<void> | null = null;
let cachedVocabText = '';

const cancelledRunIds = new Set<number>();
let workQueue: Promise<void> = Promise.resolve();

function enqueueWork(task: () => Promise<void>): void {
  workQueue = workQueue.then(task, task).catch(() => {
    // Task errors are handled and emitted inside task wrappers.
  });
}

function emit(event: WorkerEvent, transfer: Transferable[] = []): void {
  self.postMessage(event, transfer);
}

function resolveLocalBaseUrl(modelPath: string): string {
  const resolved = new URL(modelPath, self.location.origin);
  if (resolved.origin !== self.location.origin) {
    throw new Error('Поддържат се само локални файлове за модела.');
  }
  if (resolved.href.endsWith('/')) {
    return resolved.href;
  }
  return `${resolved.href}/`;
}

function concatChunks(chunks: Uint8Array[]): Uint8Array {
  let totalLength = 0;
  for (const chunk of chunks) {
    totalLength += chunk.length;
  }
  const merged = new Uint8Array(totalLength);
  let offset = 0;
  for (const chunk of chunks) {
    merged.set(chunk, offset);
    offset += chunk.length;
  }
  return merged;
}

async function fetchBytes(
  relativePath: string,
  onProgress?: (loadedBytes: number) => void
): Promise<Uint8Array> {
  const requestUrl = new URL(relativePath, baseUrl);
  const response = await fetch(requestUrl);
  if (!response.ok) {
    throw new Error(`HTTP ${response.status} при зареждане на ${relativePath}`);
  }
  if (!response.body || !onProgress) {
    const buffer = new Uint8Array(await response.arrayBuffer());
    if (onProgress) {
      onProgress(buffer.length);
    }
    return buffer;
  }

  const reader = response.body.getReader();
  const chunks: Uint8Array[] = [];
  let loaded = 0;

  while (true) {
    const { done, value } = await reader.read();
    if (done) {
      break;
    }
    chunks.push(value);
    loaded += value.length;
    if (onProgress) {
      onProgress(loaded);
    }
  }

  return concatChunks(chunks);
}

async function fetchJson<T>(relativePath: string): Promise<T> {
  const bytes = await fetchBytes(relativePath);
  return JSON.parse(new TextDecoder().decode(bytes)) as T;
}

async function gunzipBytes(bytes: Uint8Array): Promise<Uint8Array> {
  const isGzip = bytes.length >= 2 && bytes[0] === 0x1f && bytes[1] === 0x8b;
  if (!isGzip) {
    return bytes;
  }
  const blobInput = new Uint8Array(bytes);
  const stream = new Blob([blobInput])
    .stream()
    .pipeThrough(new DecompressionStream('gzip'));
  const buffer = await new Response(stream).arrayBuffer();
  return new Uint8Array(buffer);
}

function int64Tensor(values: number[] | number[][], dims: number[]): ort.Tensor {
  const flat = values.flat();
  return new ort.Tensor('int64', BigInt64Array.from(flat, BigInt), dims);
}

async function initModels(
  modelPath: string,
  threads: number,
  wasmPaths?: string
): Promise<void> {
  baseUrl = resolveLocalBaseUrl(modelPath);

  if (wasmPaths) {
    const normalizedWasm = wasmPaths.endsWith('/') ? wasmPaths : `${wasmPaths}/`;
    ort.env.wasm.wasmPaths = new URL(normalizedWasm, self.location.origin).href;
  }
  ort.env.wasm.numThreads = threads;

  emit({ type: 'status', message: 'Зареждам речниците…', progress: 0.05 });

  const totalModelBytes = MODEL_PATHS.textExpectedBytes + MODEL_PATHS.decoderExpectedBytes;
  let loadedTextBytes = 0;
  let loadedDecoderBytes = 0;
  let dictionariesReady = false;

  const reportModelProgress = (): void => {
    const ratio = Math.min(1, (loadedTextBytes + loadedDecoderBytes) / totalModelBytes);
    emit({
      type: 'status',
      message: 'Зареждам гласовия модел…',
      progress: 0.1 + ratio * 0.8,
    });
  };

  const modelDownloads = Promise.all([
    fetchBytes(MODEL_PATHS.text, (loaded) => {
      loadedTextBytes = loaded;
      if (dictionariesReady) {
        reportModelProgress();
      }
    }),
    fetchBytes(MODEL_PATHS.decoder, (loaded) => {
      loadedDecoderBytes = loaded;
      if (dictionariesReady) {
        reportModelProgress();
      }
    }),
    fetchJson<VoiceId[]>(MODEL_PATHS.voices),
  ]);

  const [numStressBytes, acronymsBytes, enBgGzBytes, vocabBytes, symbolsJson] =
    await Promise.all([
      fetchBytes('g2p/num_stress.json'),
      fetchBytes('g2p/acronyms.json'),
      fetchBytes('g2p/en_bg.tsv.gz'),
      fetchBytes('stress/vocab.txt'),
      fetchJson<string[]>('models/symbols.json'),
    ]);

  symbolsMap = new Map(symbolsJson.map((sym, index) => [sym, index]));
  spaceTokenId = symbolsMap.get(' ');
  punctuationIds = new Set(
    [...PUNCTUATION_CHARS]
      .map((ch) => symbolsMap.get(ch))
      .filter((id): id is number => id !== undefined)
  );

  const decoder = new TextDecoder();
  const fixedStress = JSON.parse(decoder.decode(numStressBytes)) as Record<string, number>;
  cachedVocabText = decoder.decode(vocabBytes);
  lexicon = new Lexicon(fixedStress, cachedVocabText);

  const acronymsJson = JSON.parse(decoder.decode(acronymsBytes)) as {
    bg: Record<string, string>;
    latin: Record<string, string>;
  };
  const enBgText = decoder.decode(await gunzipBytes(enBgGzBytes));
  const enLex = parseEnLex(enBgText);

  g2p = createG2P({
    lex: lexicon,
    en: enLex,
    acr: {
      bg: new Map(Object.entries(acronymsJson.bg)),
      latin: new Map(Object.entries(acronymsJson.latin)),
    },
  });
  g2p.textToIpa('Проба.');

  dictionariesReady = true;
  reportModelProgress();

  const [textModelBytes, decoderModelBytes, voicesJson] = await modelDownloads;

  emit({ type: 'status', message: 'Подготвям ONNX сесиите…', progress: 0.94 });

  if (textSession) {
    await textSession.release();
  }
  if (decoderSession) {
    await decoderSession.release();
  }

  [textSession, decoderSession] = await Promise.all([
    ort.InferenceSession.create(textModelBytes),
    ort.InferenceSession.create(decoderModelBytes),
  ]);

  hasVoiceInput = textSession.inputNames.includes('voice');
  const fallbackVoice: VoiceId = voicesJson[0] ?? DEFAULT_VOICE;
  voices = hasVoiceInput && voicesJson.length > 0 ? voicesJson : [fallbackVoice];

  emit({
    type: 'ready',
    voices,
  });
}

async function ensureStressModel(): Promise<void> {
  if (stressSession && stressEngine) {
    return;
  }
  if (stressPromise) {
    return stressPromise;
  }

  stressPromise = (async () => {
    const manifest = await fetchJson<{
      small: { parts: number; bytes: number };
    }>('stress/models.json');

    const meta = manifest.small;
    const loadedPerPart = new Array<number>(meta.parts).fill(0);
    const parts = new Array<Uint8Array>(meta.parts);
    const mb = Math.round(meta.bytes / 1e6);
    let totalLoaded = 0;

    for (let i = 0; i < meta.parts; i += 4) {
      const batchSize = Math.min(4, meta.parts - i);
      const batchIndices = Array.from({ length: batchSize }, (_, k) => i + k);
      await Promise.all(
        batchIndices.map(async (partIndex) => {
          const padded = String(partIndex).padStart(2, '0');
          const partPath = `stress/small.onnx.part${padded}`;
          parts[partIndex] = await fetchBytes(partPath, (loaded) => {
            totalLoaded += loaded - loadedPerPart[partIndex];
            loadedPerPart[partIndex] = loaded;
            const progress = Math.min(0.95, totalLoaded / meta.bytes);
            emit({
              type: 'status',
              message: `Зареждам модела за ударения (${mb} MB)…`,
              progress,
            });
          });
        })
      );
    }

    const vocabText =
      cachedVocabText || new TextDecoder().decode(await fetchBytes('stress/vocab.txt'));
    cachedVocabText = vocabText;

    emit({
      type: 'status',
      message: 'Подготвям модела за ударения…',
      progress: 0.98,
    });

    const modelBytes = concatChunks(parts);
    parts.length = 0;

    if (!lexicon || !g2p) {
      throw new Error('Речниците не са инициализирани.');
    }

    stressSession = await ort.InferenceSession.create(modelBytes);
    stressEngine = createStress({
      vocabText,
      lex: lexicon,
      g2p,
      names: null,
    });

    emit({
      type: 'stress-ready',
    });
  })();

  try {
    await stressPromise;
  } catch (error) {
    stressPromise = null;
    throw error;
  }
}

async function applyNeuralStress(text: string): Promise<string> {
  await ensureStressModel();
  if (!stressEngine || !stressSession) {
    throw new Error('Моделът за ударения не е зареден.');
  }

  const { feats, state } = stressEngine.prepare(text, { noLex: false });
  const predictions: Array<Array<[number, number]> | null> = [];

  for (const feat of feats) {
    if (!feat) {
      predictions.push(null);
      continue;
    }

    const tokenCount = feat.ids.length;
    const { Nw, V, L } = feat;
    const outputs = await stressSession.run({
      ids: int64Tensor(feat.ids, [1, tokenCount]),
      att: int64Tensor(new Array<number>(tokenCount).fill(1), [1, tokenCount]),
      tok_word: int64Tensor(feat.tok_word, [1, tokenCount]),
      chars: int64Tensor(feat.chars, [Nw, L]),
      vpos: int64Tensor(feat.vpos, [Nw, V]),
      vmask: new ort.Tensor('bool', Uint8Array.from(feat.vmask.flat()), [Nw, V]),
      cap: new ort.Tensor('float32', Float32Array.from(feat.cap), [Nw]),
    });

    const logits = outputs.logits.data as Float32Array;
    const wordPreds: Array<[number, number]> = [];

    for (let w = 0; w < Nw; w++) {
      let maxLogit = -Infinity;
      let bestIndex = 0;
      for (let v = 0; v < V; v++) {
        const val = logits[w * V + v];
        if (val > maxLogit) {
          maxLogit = val;
          bestIndex = v;
        }
      }

      let expSum = 0;
      for (let v = 0; v < V; v++) {
        expSum += Math.exp(logits[w * V + v] - maxLogit);
      }

      wordPreds.push([bestIndex, 1 / expSum]);
    }

    predictions.push(wordPreds);
  }

  return stressEngine.finish(state, predictions).text;
}

function roundHalfToEven(value: number): number {
  const floored = Math.floor(value);
  const frac = value - floored;
  if (frac > 0.5) {
    return floored + 1;
  }
  if (frac < 0.5 || floored % 2 === 0) {
    return floored;
  }
  return floored + 1;
}

function computeFrames(ids: number[], durations: Float32Array, speed: number): number[] {
  const length = ids.length;
  const frames = new Array<number>(length);
  let cumulative = 0;
  let previous = 0;

  for (let i = 0; i < length; i++) {
    cumulative += durations[i] / speed;
    const rounded = roundHalfToEven(cumulative);
    frames[i] = Math.max(1, rounded - previous);
    previous = rounded;
  }

  frames[0] = Math.min(frames[0], 4);

  for (let i = 1; i < length; i++) {
    const isSpace = ids[i] === spaceTokenId;
    const prevNotPunct = !punctuationIds.has(ids[i - 1]);
    const nextNotPunct = i + 1 >= length || !punctuationIds.has(ids[i + 1]);
    if (isSpace && prevNotPunct && nextNotPunct) {
      frames[i] = Math.min(frames[i], 1);
    }
  }

  return frames;
}

async function synthesizeSentence(
  sentence: string,
  speed: number,
  voiceIndex: number
): Promise<Float32Array> {
  if (!g2p || !textSession || !decoderSession) {
    throw new Error('Гласовият модел не е зареден.');
  }

  const ipa = g2p.textToIpa(sentence);
  const ids = [0];
  for (const ch of ipa.replaceAll('-', ' ')) {
    const tokenId = symbolsMap.get(ch);
    if (tokenId !== undefined) {
      ids.push(tokenId);
    }
  }

  const hasPhoneme = ids.some(
    (id, idx) => idx > 0 && id !== spaceTokenId && !punctuationIds.has(id)
  );
  if (!hasPhoneme) {
    return new Float32Array(0);
  }

  const length = ids.length;
  const voiceFeed: Record<string, ort.Tensor> = hasVoiceInput
    ? { voice: int64Tensor([voiceIndex], [1]) }
    : {};

  const textOutput = await textSession.run({
    tokens: int64Tensor(ids, [1, length]),
    ...voiceFeed,
  });

  const durations = textOutput.dur.data as Float32Array;
  const frames = computeFrames(ids, durations, speed);

  let totalFrames = 0;
  for (let i = 0; i < length; i++) {
    totalFrames += frames[i];
  }

  const alignment = new Float32Array(length * totalFrames);
  let frameCursor = 0;
  for (let i = 0; i < length; i++) {
    for (let k = 0; k < frames[i]; k++) {
      alignment[i * totalFrames + frameCursor] = 1;
      frameCursor++;
    }
  }

  const decoderOutput = await decoderSession.run({
    h: textOutput.h,
    t_en: textOutput.t_en,
    aln: new ort.Tensor('float32', alignment, [1, length, totalFrames]),
    ...voiceFeed,
  });

  const rawWav = decoderOutput.wav.data as Float32Array;
  const trimmed = rawWav.subarray(0, Math.max(0, rawWav.length - 50));
  return fitSentencePause(trimmed, sentence, speed, SAMPLE_RATE);
}

async function synthesizeOneRun(
  request: Extract<WorkerRequest, { type: 'synthesize-one' }>
): Promise<void> {
  const { id, text, speed, useStress, voice } = request;
  const isCancelled = (): boolean => cancelledRunIds.has(id);

  try {
    if (isCancelled()) {
      emit({ type: 'done', id, stopped: true });
      return;
    }

    let prepared = aloneText(text) ?? text;

    if (useStress) {
      emit({ type: 'phase', id, phase: 'stress' });
      prepared = await applyNeuralStress(prepared);
      if (isCancelled()) {
        emit({ type: 'done', id, stopped: true });
        return;
      }
    }

    emit({ type: 'phase', id, phase: 'synth' });

    const resolvedVoice = resolveVoice(voice, voices);
    const voiceIndex = Math.max(0, voices.indexOf(resolvedVoice));
    const safeSpeed = Number.isFinite(speed) && speed > 0 ? speed : 1;
    const shouldTimeStretch = safeSpeed > 1.2;

    let pcm = await synthesizeSentence(
      prepared,
      shouldTimeStretch ? 1 : safeSpeed,
      voiceIndex
    );

    if (shouldTimeStretch) {
      pcm = timeStretchWsola(pcm, safeSpeed).slice();
    }

    if (isCancelled()) {
      emit({ type: 'done', id, stopped: true });
      return;
    }

    emit(
      {
        type: 'chunk',
        id,
        pcm,
        sampleRate: SAMPLE_RATE,
        voice: resolvedVoice,
      },
      [pcm.buffer]
    );
    emit({ type: 'done', id, stopped: false });
  } finally {
    cancelledRunIds.delete(id);
  }
}

if (!self.name?.startsWith('em-pthread')) {
  self.onmessage = async (event: MessageEvent<WorkerRequest>) => {
    const message = event.data;

    if (message.type === 'cancel') {
      cancelledRunIds.add(message.id);
      return;
    }

    if (message.type === 'synthesize-one') {
      enqueueWork(async () => {
        try {
          await synthesizeOneRun(message);
        } catch (error) {
          const errorMessage = error instanceof Error ? error.message : String(error);
          emit({
            type: 'error',
            id: message.id,
            scope: 'synthesize',
            message: errorMessage,
          });
        }
      });
      return;
    }

    try {
      if (message.type === 'init') {
        await initModels(message.modelPath, message.threads, message.wasmPaths);
        return;
      }
      if (message.type === 'preload-stress') {
        await ensureStressModel();
      }
    } catch (error) {
      const errorMessage = error instanceof Error ? error.message : String(error);
      const scope = message.type === 'init' ? 'init' : 'stress';

      emit({
        type: 'error',
        scope,
        message: errorMessage,
      });
    }
  };
}
