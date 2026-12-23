const ACUTE = "\u0301";
const CYRILLIC_LETTER_RE = /[\u0400-\u04FF]/;
const BG_VOWEL_RE = /[аъоуеияюАЪОУЕИЯЮ]/;
const PLUS_VOWEL_RE = /\+([аъоуеияюАЪОУЕИЯЮ])/g;
const EN_WRAPPED_INNER_RE = /^\[en\][\s\S]*\[\/en\]$/i;

function isWordChar(ch: string): boolean {
  return ch === ACUTE || CYRILLIC_LETTER_RE.test(ch);
}

export interface WordUnit {
  char: string;
  isVowel: boolean;
  isStressed: boolean;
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
  let replaced = false;
  let nextCursor = cursorPosition;

  const nextValue = value.replace(
    PLUS_VOWEL_RE,
    (_match, vowel: string, offset: number) => {
      replaced = true;
      if (cursorPosition === offset + 1) {
        nextCursor += 1;
      }
      return `${vowel}${ACUTE}`;
    },
  );

  if (!replaced) {
    return null;
  }

  return {
    value: nextValue,
    cursorPosition: Math.max(0, Math.min(nextCursor, nextValue.length)),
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
    units.push({
      char: ch,
      isVowel: BG_VOWEL_RE.test(ch),
      isStressed: hasAcute,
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
  if (before.length > 0) {
    if (before.endsWith("\n\n")) {
      prefix = "";
    } else if (before.endsWith("\n")) {
      prefix = "\n";
    } else {
      prefix = "\n\n";
    }
  }

  const startsWithInlineSpace = after.startsWith(" ") || after.startsWith("\t");
  const suffix = startsWithInlineSpace ? "" : " ";
  const inserted = `${prefix}${marker}${suffix}`;
  const nextText = `${before}${inserted}${after}`;
  const nextCursor = before.length + inserted.length;

  return {
    nextText,
    nextCursor,
  };
}

function getEnWrapMode(
  text: string,
  selStart: number,
  selEnd: number,
): "inner" | "outer" | null {
  if (selEnd <= selStart) {
    return null;
  }
  const selected = text.slice(selStart, selEnd);
  if (EN_WRAPPED_INNER_RE.test(selected)) {
    return "inner";
  }
  if (
    selStart >= 4 &&
    text.slice(selStart - 4, selStart).toLowerCase() === "[en]" &&
    text.slice(selEnd, selEnd + 5).toLowerCase() === "[/en]"
  ) {
    return "outer";
  }
  return null;
}

export function isSelectionWrappedInEn(
  text: string,
  selStart: number,
  selEnd: number,
): boolean {
  return getEnWrapMode(text, selStart, selEnd) !== null;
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
  const wrapMode = getEnWrapMode(text, selStart, selEnd);

  if (wrapMode === "inner") {
    const inner = selected.slice(4, -5);
    return {
      nextText: `${text.slice(0, selStart)}${inner}${text.slice(selEnd)}`,
      selStart,
      selEnd: selStart + inner.length,
    };
  }

  if (wrapMode === "outer") {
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
