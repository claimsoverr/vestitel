const ACUTE = "\u0301";
const CYRILLIC_LETTER_RE = /[\u0400-\u04FF]/;
const BG_VOWEL_RE = /[аъоуеияюАЪОУЕИЯЮ]/;
export const PLUS_VOWEL_RE = /\+([аъоуеияюАЪОУЕИЯЮ])/g;

function isWordChar(ch: string): boolean {
  return ch === ACUTE || CYRILLIC_LETTER_RE.test(ch);
}

export interface WordUnit {
  char: string;
  isVowel: boolean;
  isStressed: boolean;
  rawStart: number;
  rawEnd: number;
}

export interface ActiveWordStress {
  wordStart: number;
  wordEnd: number;
  units: WordUnit[];
}

export function applyStressShortcut(
  value: string,
  cursorPosition: number,
): { value: string; cursorPosition: number } | null {
  PLUS_VOWEL_RE.lastIndex = 0;
  if (!PLUS_VOWEL_RE.test(value)) {
    return null;
  }
  PLUS_VOWEL_RE.lastIndex = 0;
  const before = value
    .slice(0, cursorPosition)
    .replace(PLUS_VOWEL_RE, `$1${ACUTE}`);
  const after = value
    .slice(cursorPosition)
    .replace(PLUS_VOWEL_RE, `$1${ACUTE}`);
  return {
    value: before + after,
    cursorPosition: before.length,
  };
}

export function findActiveWordAtCursor(
  text: string,
  cursorPos: number,
): ActiveWordStress | null {
  if (text.length === 0) {
    return null;
  }

  let anchor = Math.max(0, Math.min(cursorPos, text.length));
  const atAnchor = anchor < text.length && isWordChar(text[anchor]);
  if (!atAnchor) {
    if (anchor > 0 && isWordChar(text[anchor - 1])) {
      anchor = anchor - 1;
    } else {
      return null;
    }
  }

  let wordStart = anchor;
  while (wordStart > 0 && isWordChar(text[wordStart - 1])) {
    wordStart--;
  }

  let wordEnd = anchor + 1;
  while (wordEnd < text.length && isWordChar(text[wordEnd])) {
    wordEnd++;
  }

  while (wordStart < wordEnd && text[wordStart] === ACUTE) {
    wordStart++;
  }

  const units: WordUnit[] = [];
  for (let i = wordStart; i < wordEnd; i++) {
    const ch = text[i];
    if (ch === ACUTE) {
      continue;
    }
    const hasAcute = i + 1 < wordEnd && text[i + 1] === ACUTE;
    const rawEnd = hasAcute ? i + 2 : i + 1;
    units.push({
      char: ch,
      isVowel: BG_VOWEL_RE.test(ch),
      isStressed: hasAcute,
      rawStart: i,
      rawEnd,
    });
  }

  if (units.length === 0 || !units.some((unit) => unit.isVowel)) {
    return null;
  }

  return {
    wordStart,
    wordEnd,
    units,
  };
}

export function toggleVowelStress(
  text: string,
  activeWord: ActiveWordStress,
  unitIndex: number,
): { nextText: string; nextCursor: number } {
  const target = activeWord.units[unitIndex];
  if (!target || !target.isVowel) {
    return {
      nextText: text,
      nextCursor: activeWord.wordEnd,
    };
  }

  const willStress = !target.isStressed;
  let rebuilt = "";
  for (let i = 0; i < activeWord.units.length; i++) {
    const unit = activeWord.units[i];
    rebuilt += unit.char;
    if (i === unitIndex && willStress) {
      rebuilt += ACUTE;
    }
  }

  const nextText =
    text.slice(0, activeWord.wordStart) +
    rebuilt +
    text.slice(activeWord.wordEnd);

  return {
    nextText,
    nextCursor: activeWord.wordStart + rebuilt.length,
  };
}

export function insertVoiceMarker(
  text: string,
  selStart: number,
  selEnd: number,
  marker: "[жена]" | "[мъж]",
): { nextText: string; nextCursor: number } {
  const before = text.slice(0, selStart);
  const after = text.slice(selEnd);

  let prefix = "";
  if (before.length > 0 && !before.endsWith("\n")) {
    prefix = before.endsWith("\n\n") ? "" : "\n\n";
  }

  const suffix = after.length > 0 && !/^\s/.test(after) ? " " : " ";
  const inserted = `${prefix}${marker}${suffix}`;
  const nextText = `${before}${inserted}${after}`;
  const nextCursor = before.length + inserted.length;

  return {
    nextText,
    nextCursor,
  };
}

export function isSelectionWrappedInEn(
  text: string,
  selStart: number,
  selEnd: number,
): boolean {
  if (selEnd <= selStart) {
    return false;
  }
  const selected = text.slice(selStart, selEnd);
  if (/^\[en\][\s\S]*\[\/en\]$/i.test(selected)) {
    return true;
  }
  return (
    selStart >= 4 &&
    text.slice(selStart - 4, selStart).toLowerCase() === "[en]" &&
    text.slice(selEnd, selEnd + 5).toLowerCase() === "[/en]"
  );
}

export function toggleEnglishMarker(
  text: string,
  selStart: number,
  selEnd: number,
): { nextText: string; selStart: number; selEnd: number } {
  if (selEnd <= selStart) {
    return { nextText: text, selStart, selEnd };
  }

  const selected = text.slice(selStart, selEnd);

  if (/^\[en\][\s\S]*\[\/en\]$/i.test(selected)) {
    const inner = selected.slice(4, -5);
    return {
      nextText: `${text.slice(0, selStart)}${inner}${text.slice(selEnd)}`,
      selStart,
      selEnd: selStart + inner.length,
    };
  }

  if (
    selStart >= 4 &&
    text.slice(selStart - 4, selStart).toLowerCase() === "[en]" &&
    text.slice(selEnd, selEnd + 5).toLowerCase() === "[/en]"
  ) {
    return {
      nextText: `${text.slice(0, selStart - 4)}${selected}${text.slice(selEnd + 5)}`,
      selStart: selStart - 4,
      selEnd: selStart - 4 + selected.length,
    };
  }

  const wrapped = `[en]${selected}[/en]`;
  return {
    nextText: `${text.slice(0, selStart)}${wrapped}${text.slice(selEnd)}`,
    selStart: selStart + 4,
    selEnd: selStart + 4 + selected.length,
  };
}
