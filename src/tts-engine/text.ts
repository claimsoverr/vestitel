import type { ParsedDocument, ReaderSentence, VoiceId } from './types';

const VOICE_TAG_EXACT_RE = /^\[\s*(мъжки|мъж|man|женски|жена|woman)\s*\]$/i;
const VOICE_TAG_GLOBAL_RE = /\[\s*(мъжки|мъж|man|женски|жена|woman)\s*\]/gi;
const EN_TAG_EXACT_RE = /^\[\/?en\]$/i;

const BRACKET_ANNOTATION_RE = /\[[^[\]\n]{1,60}\]/g;
const FALLBACK_SENTENCE_SPLIT_RE = /(?<=[.!?…]["»“”')]*)\s+/u;
const LIST_NUMBER_RE = /^\d{1,3}\.$/;
const NON_TERMINAL_ABBR_RE =
  /(?:^|[\s(„“"«—–-])(?:проф|доц|инж|акад|арх|д-р|ген|полк|подполк|майор|кап|лейт|св|г-н|г-жа|г-ца|ул|бул|пл|ж\.\s*к|кв|гр|с|обл|общ|стр|чл|ал|бл|вх|ет|ап|тел|факс|фиг|табл|гл|напр|вкл|т\.\s*е|т\.\s*нар|пр\.\s*н\.\s*е|сл\.\s*хр|пр\.\s*хр|к\.\s*к|н\.\s*е|ок|прибл)\.$/iu;
const INITIAL_RE = /(?:^|[\s(„“"«—–-])\p{Lu}\.$/u;
const UNIT_BEFORE_LETTER_RE =
  /(?:^|[\s(„“"«—–-])(?:вх|бл|ет|ап|клас|група|сектор|корпус|зона)\.?\s+\p{Lu}\.$/iu;

const sentenceSegmenter =
  typeof Intl !== 'undefined' && typeof Intl.Segmenter === 'function'
    ? new Intl.Segmenter('bg', { granularity: 'sentence' })
    : null;

export interface VoiceSegment {
  voice: VoiceId;
  text: string;
}

function normalizeVoiceTag(tagValue: string): VoiceId {
  if (/^(мъжки|мъж|man)$/i.test(tagValue)) {
    return 'man';
  }
  return 'woman';
}

function sanitizeInputText(raw: string): string {
  const cleaned = raw.replace(BRACKET_ANNOTATION_RE, (token) => {
    if (VOICE_TAG_EXACT_RE.test(token) || EN_TAG_EXACT_RE.test(token)) {
      return token;
    }
    return ' ';
  });
  return cleaned.trim();
}

function splitParagraphByVoiceTags(
  paragraph: string,
  initialVoice: VoiceId
): { segments: VoiceSegment[]; nextVoice: VoiceId } {
  const segments: VoiceSegment[] = [];
  let currentVoice: VoiceId = initialVoice;
  let lastIndex = 0;

  const pushSegment = (voice: VoiceId, rawSlice: string): void => {
    const trimmed = rawSlice.trim();
    if (trimmed.length > 0) {
      segments.push({ voice, text: trimmed });
    }
  };

  for (const match of paragraph.matchAll(VOICE_TAG_GLOBAL_RE)) {
    const matchIndex = match.index ?? 0;
    pushSegment(currentVoice, paragraph.slice(lastIndex, matchIndex));
    currentVoice = normalizeVoiceTag(match[1]);
    lastIndex = matchIndex + match[0].length;
  }

  pushSegment(currentVoice, paragraph.slice(lastIndex));
  return {
    segments,
    nextVoice: currentVoice,
  };
}

export function parseDocument(rawText: string, defaultVoice: VoiceId): ParsedDocument {
  const cleaned = sanitizeInputText(rawText);
  if (cleaned.length === 0) {
    return {
      sentences: [],
      paragraphCount: 0,
    };
  }

  const rawParagraphs = cleaned.split(/\r?\n+/);
  let currentVoice: VoiceId = defaultVoice;
  let paragraphIndex = 0;
  const sentences: ReaderSentence[] = [];

  for (const rawParagraph of rawParagraphs) {
    const { segments, nextVoice } = splitParagraphByVoiceTags(rawParagraph, currentVoice);
    currentVoice = nextVoice;
    const beforeCount = sentences.length;

    for (const segment of segments) {
      const split = splitIntoSentences(segment.text);
      for (const sentence of split) {
        const stripped = sentence.replace(/\[\/?en\]/gi, '').replace(/\s+/g, ' ').trim();
        const displayText = stripped.length > 0 ? stripped : sentence;
        sentences.push({
          index: sentences.length,
          paragraphIndex,
          voice: segment.voice,
          displayText,
          synthText: sentence,
        });
      }
    }

    if (sentences.length > beforeCount) {
      paragraphIndex++;
    }
  }

  return {
    sentences,
    paragraphCount: paragraphIndex,
  };
}

function shouldMergeWithNext(prev: string): boolean {
  if (LIST_NUMBER_RE.test(prev)) {
    return true;
  }
  if (NON_TERMINAL_ABBR_RE.test(prev)) {
    return true;
  }
  if (INITIAL_RE.test(prev) && !UNIT_BEFORE_LETTER_RE.test(prev)) {
    return true;
  }
  return false;
}

export function splitIntoSentences(text: string): string[] {
  const normalized = text.replace(/\s+/g, ' ').trim();
  if (normalized.length === 0) {
    return [];
  }

  const rawSegments: string[] = [];
  if (sentenceSegmenter) {
    for (const part of sentenceSegmenter.segment(normalized)) {
      const trimmed = part.segment.trim();
      if (trimmed.length > 0) {
        rawSegments.push(trimmed);
      }
    }
  } else {
    for (const part of normalized.split(FALLBACK_SENTENCE_SPLIT_RE)) {
      const trimmed = part.trim();
      if (trimmed.length > 0) {
        rawSegments.push(trimmed);
      }
    }
  }

  const sentences: string[] = [];
  for (const part of rawSegments) {
    if (sentences.length > 0 && shouldMergeWithNext(sentences[sentences.length - 1])) {
      sentences[sentences.length - 1] = `${sentences[sentences.length - 1]} ${part}`;
    } else {
      sentences.push(part);
    }
  }

  return sentences;
}

export interface TextSpan {
  start: number;
  end: number;
}

export function findSentenceSpanInRawText(
  rawText: string,
  sentences: readonly ReaderSentence[],
  targetIndex: number
): TextSpan | null {
  if (targetIndex < 0 || targetIndex >= sentences.length || rawText.length === 0) {
    return null;
  }

  const searchableRaw = rawText.replace(BRACKET_ANNOTATION_RE, (token) => {
    if (EN_TAG_EXACT_RE.test(token)) {
      return token;
    }
    return ' '.repeat(token.length);
  });

  let searchFrom = 0;

  for (let i = 0; i <= targetIndex; i++) {
    const sentence = sentences[i];
    const tokens = sentence.synthText.trim().split(/\s+/).filter(Boolean);

    if (tokens.length === 0) {
      if (i === targetIndex) {
        return { start: searchFrom, end: searchFrom };
      }
      continue;
    }

    const firstPos = searchableRaw.indexOf(tokens[0], searchFrom);
    if (firstPos === -1) {
      if (i === targetIndex) {
        const fallbackStart = searchableRaw.indexOf(sentence.displayText, searchFrom);
        if (fallbackStart !== -1) {
          return {
            start: fallbackStart,
            end: fallbackStart + sentence.displayText.length,
          };
        }
        return null;
      }
      continue;
    }

    let cursor = firstPos + tokens[0].length;
    for (let t = 1; t < tokens.length; t++) {
      const nextPos = searchableRaw.indexOf(tokens[t], cursor);
      if (nextPos !== -1) {
        cursor = nextPos + tokens[t].length;
      }
    }

    if (i === targetIndex) {
      return { start: firstPos, end: cursor };
    }
    searchFrom = cursor;
  }

  return null;
}
