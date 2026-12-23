import type { ParsedDocument, ReaderSentence, VoiceId } from './types';

const VOICE_TAG_EXACT_RE = /^\[\s*(мъжки|мъж|man|женски|жена|woman)\s*\]$/i;
const VOICE_TAG_GLOBAL_RE = /\[\s*(мъжки|мъж|man|женски|жена|woman)\s*\]/gi;
const EN_TAG_EXACT_RE = /^\[\/?en\]$/i;
const EN_BLOCK_RE = /\[en\][\s\S]*?\[\/en\]/gi;

const MAX_SENTENCE_CHARS = 240;
const MIN_CLAUSE_CHARS = 40;
const STRONG_CLAUSE_SPLIT_RE = /[;:—–]\s+/g;
const COMMA_CLAUSE_SPLIT_RE = /,\s+/g;
const WHITESPACE_SPLIT_RE = /\s+/g;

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
): { segments: VoiceSegment[]; nextVoice: VoiceId; foundVoiceTag: boolean } {
  const segments: VoiceSegment[] = [];
  let currentVoice: VoiceId = initialVoice;
  let lastIndex = 0;
  let foundVoiceTag = false;

  const pushSegment = (voice: VoiceId, rawSlice: string): void => {
    const trimmed = rawSlice.trim();
    if (trimmed.length > 0) {
      segments.push({ voice, text: trimmed });
    }
  };

  for (const match of paragraph.matchAll(VOICE_TAG_GLOBAL_RE)) {
    foundVoiceTag = true;
    const matchIndex = match.index ?? 0;
    pushSegment(currentVoice, paragraph.slice(lastIndex, matchIndex));
    currentVoice = normalizeVoiceTag(match[1]);
    lastIndex = matchIndex + match[0].length;
  }

  pushSegment(currentVoice, paragraph.slice(lastIndex));
  return {
    segments,
    nextVoice: currentVoice,
    foundVoiceTag,
  };
}

export function parseDocument(rawText: string, defaultVoice: VoiceId): ParsedDocument {
  const cleaned = sanitizeInputText(rawText);
  if (cleaned.length === 0) {
    return {
      sentences: [],
      paragraphCount: 0,
      hasVoiceTags: false,
    };
  }

  const rawParagraphs = cleaned.split(/\r?\n+/);
  let currentVoice: VoiceId = defaultVoice;
  let paragraphIndex = 0;
  let hasVoiceTags = false;
  const sentences: ReaderSentence[] = [];

  for (const rawParagraph of rawParagraphs) {
    const { segments, nextVoice, foundVoiceTag } = splitParagraphByVoiceTags(
      rawParagraph,
      currentVoice
    );
    currentVoice = nextVoice;
    if (foundVoiceTag) {
      hasVoiceTags = true;
    }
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
    hasVoiceTags,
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

function findBestSplitIndex(
  text: string,
  pattern: RegExp,
  offsetFromMatch: number,
  minPos: number,
  maxPos: number,
  target: number,
  protectedRanges: ReadonlyArray<readonly [number, number]>
): number | null {
  let best: number | null = null;
  let bestDist = Infinity;

  const isProtected = (pos: number): boolean =>
    protectedRanges.some(([start, end]) => pos > start && pos < end);

  pattern.lastIndex = 0;
  for (const match of text.matchAll(pattern)) {
    const matchIndex = match.index ?? 0;
    const splitPos = matchIndex + offsetFromMatch;
    if (splitPos < minPos || splitPos > maxPos) {
      continue;
    }
    if (isProtected(splitPos)) {
      continue;
    }
    const dist = Math.abs(splitPos - target);
    if (dist < bestDist) {
      bestDist = dist;
      best = splitPos;
    }
  }

  return best;
}

function splitLongSentence(sentence: string): string[] {
  if (sentence.length <= MAX_SENTENCE_CHARS) {
    return [sentence];
  }

  const parts: string[] = [];
  let remaining = sentence;

  while (remaining.length > MAX_SENTENCE_CHARS) {
    const protectedRanges: Array<[number, number]> = [];
    EN_BLOCK_RE.lastIndex = 0;
    for (const match of remaining.matchAll(EN_BLOCK_RE)) {
      const start = match.index ?? 0;
      protectedRanges.push([start, start + match[0].length]);
    }

    const partsNeeded = Math.ceil(remaining.length / MAX_SENTENCE_CHARS);
    const target = Math.min(
      MAX_SENTENCE_CHARS,
      Math.ceil(remaining.length / partsNeeded)
    );
    const maxBalanced = Math.min(
      MAX_SENTENCE_CHARS,
      remaining.length - MIN_CLAUSE_CHARS
    );

    const searchLimits =
      maxBalanced < MAX_SENTENCE_CHARS
        ? [maxBalanced, MAX_SENTENCE_CHARS]
        : [MAX_SENTENCE_CHARS];

    let splitPos: number | null = null;
    for (const maxPos of searchLimits) {
      splitPos =
        findBestSplitIndex(
          remaining,
          STRONG_CLAUSE_SPLIT_RE,
          1,
          MIN_CLAUSE_CHARS,
          maxPos,
          target,
          protectedRanges
        ) ??
        findBestSplitIndex(
          remaining,
          COMMA_CLAUSE_SPLIT_RE,
          1,
          MIN_CLAUSE_CHARS,
          maxPos,
          target,
          protectedRanges
        ) ??
        findBestSplitIndex(
          remaining,
          WHITESPACE_SPLIT_RE,
          0,
          MIN_CLAUSE_CHARS,
          maxPos,
          target,
          protectedRanges
        );
      if (splitPos !== null) {
        break;
      }
    }

    if (splitPos === null) {
      parts.push(remaining);
      remaining = '';
      break;
    }

    const left = remaining.slice(0, splitPos).trim();
    const right = remaining.slice(splitPos).trim();
    if (left.length === 0 || right.length >= remaining.length) {
      parts.push(remaining);
      remaining = '';
      break;
    }

    parts.push(left);
    remaining = right;
  }

  if (remaining.length > 0) {
    parts.push(remaining);
  }

  return parts;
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

  const merged: string[] = [];
  for (const part of rawSegments) {
    if (merged.length > 0 && shouldMergeWithNext(merged[merged.length - 1])) {
      merged[merged.length - 1] = `${merged[merged.length - 1]} ${part}`;
    } else {
      merged.push(part);
    }
  }

  const sentences: string[] = [];
  for (const sentence of merged) {
    sentences.push(...splitLongSentence(sentence));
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
