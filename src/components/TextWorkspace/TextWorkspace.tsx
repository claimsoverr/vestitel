import {
  type ChangeEvent,
  type KeyboardEvent,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
} from "react";
import { clsx } from "clsx";
import { BookOpen, Pencil } from "lucide-react";
import { Card } from "@/components/ui";
import type { ReaderSentence } from "@/tts-engine";
import styles from "./TextWorkspace.module.css";
import type { TextWorkspaceProps } from "./TextWorkspace.types";

const PLUS_VOWEL_RE = /\+([аъоуеияюАЪОУЕИЯЮ])/g;

function applyStressShortcut(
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
    .replace(PLUS_VOWEL_RE, "$1\u0301");
  const after = value.slice(cursorPosition).replace(PLUS_VOWEL_RE, "$1\u0301");
  return {
    value: before + after,
    cursorPosition: before.length,
  };
}

interface ReaderParagraph {
  paragraphIndex: number;
  sentences: ReaderSentence[];
}

export function TextWorkspace({
  mode,
  text,
  document,
  activeSentence,
  textareaRef,
  onTextChange,
  onModeChange,
  onSynthesize,
  onSelectSentence,
}: TextWorkspaceProps) {
  const localTextareaRef = useRef<HTMLTextAreaElement | null>(null);
  const pendingCursorRef = useRef<number | null>(null);
  const readerRef = useRef<HTMLDivElement>(null);
  const sentenceElsRef = useRef<Map<number, HTMLSpanElement>>(new Map());
  const lastScrolledSeqRef = useRef(0);

  const paragraphs = useMemo<ReaderParagraph[]>(() => {
    if (!document) {
      return [];
    }
    const grouped: ReaderParagraph[] = [];
    for (const sentence of document.sentences) {
      const current = grouped[grouped.length - 1];
      if (!current || current.paragraphIndex !== sentence.paragraphIndex) {
        grouped.push({
          paragraphIndex: sentence.paragraphIndex,
          sentences: [sentence],
        });
      } else {
        current.sentences.push(sentence);
      }
    }
    return grouped;
  }, [document]);

  useLayoutEffect(() => {
    const pos = pendingCursorRef.current;
    const el = localTextareaRef.current;
    if (pos !== null && el) {
      pendingCursorRef.current = null;
      el.setSelectionRange(pos, pos);
    }
  }, [text]);

  useEffect(() => {
    if (mode !== "reader" || !activeSentence) {
      return;
    }
    if (activeSentence.scrollSeq === lastScrolledSeqRef.current) {
      return;
    }
    lastScrolledSeqRef.current = activeSentence.scrollSeq;

    const container = readerRef.current;
    const sentenceEl = sentenceElsRef.current.get(activeSentence.index);
    if (!container || !sentenceEl) {
      return;
    }

    const containerRect = container.getBoundingClientRect();
    if (containerRect.height <= 0) {
      return;
    }

    const elRect = sentenceEl.getBoundingClientRect();
    const margin = Math.min(48, containerRect.height * 0.2);
    const isAbove = elRect.top < containerRect.top + margin;
    const isBelow = elRect.bottom > containerRect.bottom - margin;
    if (!isAbove && !isBelow) {
      return;
    }

    const targetTop =
      container.scrollTop +
      (elRect.top - containerRect.top) -
      containerRect.height / 2 +
      elRect.height / 2;

    const prefersReducedMotion = window.matchMedia(
      "(prefers-reduced-motion: reduce)",
    ).matches;

    container.scrollTo({
      top: Math.max(0, targetTop),
      behavior: prefersReducedMotion ? "auto" : "smooth",
    });
  }, [mode, activeSentence]);

  const setCombinedTextareaRef = (node: HTMLTextAreaElement | null) => {
    localTextareaRef.current = node;
    if (textareaRef) {
      textareaRef.current = node;
    }
  };

  const handleTextareaChange = (event: ChangeEvent<HTMLTextAreaElement>) => {
    const target = event.currentTarget;
    const shortcut = applyStressShortcut(target.value, target.selectionStart);
    if (shortcut) {
      pendingCursorRef.current = shortcut.cursorPosition;
      onTextChange(shortcut.value);
      return;
    }
    onTextChange(target.value);
  };

  const handleTextareaKeyDown = (event: KeyboardEvent<HTMLTextAreaElement>) => {
    if (event.key === "Enter" && (event.ctrlKey || event.metaKey)) {
      event.preventDefault();
      onSynthesize();
    }
  };

  const handleSentenceKeyDown = (
    event: KeyboardEvent<HTMLSpanElement>,
    index: number,
  ) => {
    if (event.key === "Enter" || event.key === " ") {
      event.preventDefault();
      onSelectSentence(index);
    }
  };

  const sentenceTotal = document?.sentences.length ?? 0;
  const statsText = useMemo(() => {
    if (mode === "reader") {
      if (activeSentence !== null && sentenceTotal > 0) {
        return `Изречение ${activeSentence.index + 1} от ${sentenceTotal}`;
      }
      const label = sentenceTotal === 1 ? "изречение" : "изречения";
      return `${sentenceTotal} ${label}`;
    }

    const trimmed = text.trim();
    const words = trimmed.length > 0 ? trimmed.split(/\s+/).length : 0;
    const chars = text.length;
    const wordLabel = words === 1 ? "дума" : "думи";
    const charLabel = chars === 1 ? "знак" : "знака";
    return `${words} ${wordLabel} · ${chars} ${charLabel}`;
  }, [mode, activeSentence, sentenceTotal, text]);

  return (
    <Card className={styles.card}>
      <div className={styles.toolbar}>
        <div
          className={styles.modeSwitch}
          role="group"
          aria-label="Режим на текста"
        >
          <button
            type="button"
            className={clsx(
              styles.modeButton,
              mode === "edit" && styles.isActive,
            )}
            aria-pressed={mode === "edit"}
            onClick={() => onModeChange("edit")}
          >
            <Pencil aria-hidden="true" size={14} />
            <span>Редактор</span>
          </button>
          <button
            type="button"
            className={clsx(
              styles.modeButton,
              mode === "reader" && styles.isActive,
            )}
            aria-pressed={mode === "reader"}
            onClick={() => onModeChange("reader")}
          >
            <BookOpen aria-hidden="true" size={14} />
            <span>Четец</span>
          </button>
        </div>
      </div>

      {mode === "edit" ? (
        <textarea
          ref={setCombinedTextareaRef}
          className={styles.textarea}
          aria-label="Текст за синтез"
          placeholder="Въведете или поставете дълъг текст на български…"
          value={text}
          onChange={handleTextareaChange}
          onKeyDown={handleTextareaKeyDown}
        />
      ) : (
        <div
          ref={readerRef}
          className={styles.reader}
          role="region"
          aria-label="Четец"
        >
          {paragraphs.map((paragraph) => {
            const hasActive =
              activeSentence !== null &&
              paragraph.sentences.some(
                (sentence) => sentence.index === activeSentence.index,
              );

            return (
              <p
                key={paragraph.paragraphIndex}
                className={clsx(
                  styles.readerParagraph,
                  hasActive && styles.hasActive,
                )}
              >
                {paragraph.sentences.map((sentence, idx) => {
                  const isActive =
                    activeSentence !== null &&
                    activeSentence.index === sentence.index;
                  const isLoading = isActive && activeSentence.loading;

                  return (
                    <span key={sentence.index}>
                      {idx > 0 ? " " : null}
                      <span
                        ref={(node) => {
                          if (node) {
                            sentenceElsRef.current.set(sentence.index, node);
                          } else {
                            sentenceElsRef.current.delete(sentence.index);
                          }
                        }}
                        role="button"
                        tabIndex={0}
                        aria-current={isActive ? "true" : undefined}
                        className={clsx(
                          styles.readerSentence,
                          isActive &&
                            (isLoading
                              ? styles.sentenceLoading
                              : styles.sentenceActive),
                        )}
                        onClick={() => onSelectSentence(sentence.index)}
                        onKeyDown={(event) =>
                          handleSentenceKeyDown(event, sentence.index)
                        }
                      >
                        {sentence.displayText}
                      </span>
                    </span>
                  );
                })}
              </p>
            );
          })}
        </div>
      )}

      <div className={styles.footer}>
        <span className={styles.hint}>
          {mode === "reader" ? (
            "Кликнете върху изречение, за да прескочите директно към него"
          ) : (
            <>
              Смяна на глас: <code>[жена]</code> / <code>[мъж]</code> ·
              Ударение: <code>+а</code> · <code>Ctrl+Enter</code> за синтез
            </>
          )}
        </span>
        <span className={styles.stats} aria-live="polite">
          {statsText}
        </span>
      </div>
    </Card>
  );
}
