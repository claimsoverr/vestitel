import {
  type ChangeEvent,
  type KeyboardEvent,
  useEffect,
  useId,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { clsx } from "clsx";
import {
  ChevronDown,
  ClipboardPaste,
  HelpCircle,
  Languages,
  Pencil,
  Sparkles,
  Trash2,
  Type,
  UserRound,
  X,
} from "lucide-react";
import type { ReaderSentence, VoiceId } from "@/tts-engine";
import { SAMPLE_DIALOGUE_TEXT } from "./sampleText";
import {
  applyStressShortcut,
  findActiveWordAtCursor,
  insertVoiceMarker,
  isSelectionWrappedInEn,
  toggleEnglishMarker,
  toggleVowelStress,
} from "./stressHelper";
import styles from "./TextWorkspace.module.css";
import type { TextWorkspaceProps } from "./TextWorkspace.types";

interface ReaderBlock {
  key: string;
  paragraphIndex: number;
  voice: VoiceId;
  sentences: ReaderSentence[];
}

function estimateReadingLabel(wordCount: number, speed: number): string {
  if (wordCount === 0) {
    return "";
  }
  const seconds = Math.max(
    1,
    Math.round((wordCount / (135 * Math.max(0.5, speed))) * 60),
  );
  if (seconds < 50) {
    return `~${seconds} сек`;
  }
  const minutes = Math.max(1, Math.round(seconds / 60));
  return `~${minutes} мин`;
}

export function TextWorkspace({
  mode,
  text,
  document: parsedDoc,
  speed,
  activeSentence,
  cursorSentenceIndex,
  pendingEditorSelection,
  isPaused,
  textareaRef,
  readerRegionRef,
  onTextChange,
  onClearWithUndo,
  onClearBookmark,
  onClipboardError,
  onSynthesize,
  onTogglePlay,
  onStepSentence,
  onSpeedStep,
  onSelectSentence,
  onEditSentence,
}: TextWorkspaceProps) {
  const textareaId = useId();
  const helpPopoverId = useId();
  const markupPanelId = useId();
  const toolbarRef = useRef<HTMLDivElement | null>(null);
  const localTextareaRef = useRef<HTMLTextAreaElement | null>(null);
  const pendingSelectionRef = useRef<{ start: number; end: number } | null>(
    null,
  );
  const lastSelectionSeqRef = useRef<number>(0);
  const sentenceElsRef = useRef<Map<number, HTMLSpanElement>>(new Map());
  const lastScrolledSeqRef = useRef(0);
  const [isMarkupOpen, setIsMarkupOpen] = useState(false);
  const [caret, setCaret] = useState<{ start: number; end: number }>({
    start: 0,
    end: 0,
  });

  const blocks = useMemo<ReaderBlock[]>(() => {
    const grouped: ReaderBlock[] = [];
    for (const sentence of parsedDoc.sentences) {
      const current = grouped[grouped.length - 1];
      if (
        !current ||
        current.paragraphIndex !== sentence.paragraphIndex ||
        current.voice !== sentence.voice
      ) {
        grouped.push({
          key: `${sentence.paragraphIndex}-${sentence.voice}-${sentence.index}`,
          paragraphIndex: sentence.paragraphIndex,
          voice: sentence.voice,
          sentences: [sentence],
        });
      } else {
        current.sentences.push(sentence);
      }
    }
    return grouped;
  }, [parsedDoc]);

  const isMultiVoice = useMemo(() => {
    const voices = new Set(parsedDoc.sentences.map((s) => s.voice));
    if (voices.size > 1) {
      return true;
    }
    return /\[\s*(мъжки|мъж|man|женски|жена|woman)\s*\]/i.test(text);
  }, [parsedDoc, text]);

  const activeWord = useMemo(() => {
    if (mode !== "edit") {
      return null;
    }
    return findActiveWordAtCursor(text, caret.start);
  }, [mode, text, caret.start]);

  const hasLatinSelection = useMemo(() => {
    if (mode !== "edit" || caret.end <= caret.start) {
      return false;
    }
    const selected = text.slice(caret.start, caret.end);
    const inner = selected.replace(/^\[en\]/i, "").replace(/\[\/en\]$/i, "");
    return /[A-Za-z]/.test(inner);
  }, [mode, text, caret.start, caret.end]);

  const isEnWrapped = useMemo(() => {
    if (!hasLatinSelection) {
      return false;
    }
    return isSelectionWrappedInEn(text, caret.start, caret.end);
  }, [hasLatinSelection, text, caret.start, caret.end]);

  useLayoutEffect(() => {
    const pending = pendingSelectionRef.current;
    const el = localTextareaRef.current;
    if (pending && el) {
      pendingSelectionRef.current = null;
      el.setSelectionRange(pending.start, pending.end);
      setCaret(pending);
    }
  }, [text]);

  useEffect(() => {
    if (mode !== "edit" || !pendingEditorSelection) {
      return;
    }
    if (pendingEditorSelection.seq === lastSelectionSeqRef.current) {
      return;
    }
    lastSelectionSeqRef.current = pendingEditorSelection.seq;

    const el = localTextareaRef.current;
    if (!el) {
      return;
    }

    el.focus();
    el.setSelectionRange(
      pendingEditorSelection.start,
      pendingEditorSelection.end,
    );
    setCaret({
      start: pendingEditorSelection.start,
      end: pendingEditorSelection.end,
    });
    el.scrollIntoView({ block: "center", behavior: "smooth" });
  }, [mode, pendingEditorSelection]);

  useEffect(() => {
    if (mode !== "edit" || !isMarkupOpen) {
      return;
    }
    const bar = toolbarRef.current;
    if (!bar) {
      return;
    }

    const getItems = () =>
      Array.from(
        bar.querySelectorAll<HTMLButtonElement>("button:not([disabled])"),
      );

    const syncTabIndices = (activeEl: HTMLButtonElement | null) => {
      const items = getItems();
      for (let i = 0; i < items.length; i++) {
        const item = items[i];
        const shouldBeZero = activeEl ? item === activeEl : i === 0;
        item.tabIndex = shouldBeZero ? 0 : -1;
      }
    };

    syncTabIndices(null);

    const handleFocusIn = (event: FocusEvent) => {
      if (event.target instanceof HTMLButtonElement && bar.contains(event.target)) {
        syncTabIndices(event.target);
      }
    };

    const handleKeyDown = (event: globalThis.KeyboardEvent) => {
      const items = getItems();
      if (items.length === 0) {
        return;
      }
      const currentIdx = items.indexOf(
        document.activeElement as HTMLButtonElement,
      );
      if (currentIdx === -1) {
        return;
      }

      const rtl = getComputedStyle(bar).direction === "rtl";
      let nextIdx: number | null = null;

      if (event.key === "ArrowRight") {
        nextIdx =
          (currentIdx + (rtl ? -1 : 1) + items.length) % items.length;
      } else if (event.key === "ArrowLeft") {
        nextIdx =
          (currentIdx + (rtl ? 1 : -1) + items.length) % items.length;
      } else if (event.key === "Home") {
        nextIdx = 0;
      } else if (event.key === "End") {
        nextIdx = items.length - 1;
      }

      if (nextIdx !== null) {
        event.preventDefault();
        syncTabIndices(items[nextIdx]);
        items[nextIdx].focus();
      }
    };

    bar.addEventListener("focusin", handleFocusIn);
    bar.addEventListener("keydown", handleKeyDown);
    return () => {
      bar.removeEventListener("focusin", handleFocusIn);
      bar.removeEventListener("keydown", handleKeyDown);
    };
  }, [mode, isMarkupOpen, hasLatinSelection]);

  useEffect(() => {
    if (mode !== "reader" || !activeSentence) {
      return;
    }
    if (activeSentence.scrollSeq === lastScrolledSeqRef.current) {
      return;
    }
    lastScrolledSeqRef.current = activeSentence.scrollSeq;

    const sentenceEl = sentenceElsRef.current.get(activeSentence.index);
    if (!sentenceEl) {
      return;
    }

    const rect = sentenceEl.getBoundingClientRect();
    const topSafe = 88;
    const bottomSafe = window.innerHeight - 148;
    if (rect.top >= topSafe && rect.bottom <= bottomSafe) {
      return;
    }

    const prefersReducedMotion = window.matchMedia(
      "(prefers-reduced-motion: reduce)",
    ).matches;
    const targetTop =
      window.scrollY + rect.top - window.innerHeight * 0.38;

    window.scrollTo({
      top: Math.max(0, targetTop),
      behavior: prefersReducedMotion ? "auto" : "smooth",
    });
  }, [mode, activeSentence]);

  useEffect(() => {
    if (mode !== "reader") {
      return;
    }

    const handleReaderKeyDown = (event: globalThis.KeyboardEvent) => {
      if (event.ctrlKey || event.metaKey || event.altKey) {
        return;
      }
      const target = event.target;
      if (target instanceof HTMLElement) {
        const tag = target.tagName;
        if (
          tag === "INPUT" ||
          tag === "TEXTAREA" ||
          tag === "SELECT" ||
          target.isContentEditable ||
          target.closest(":popover-open")
        ) {
          return;
        }
      }

      if (event.key === " ") {
        if (
          target instanceof HTMLElement &&
          (target.tagName === "BUTTON" ||
            target.tagName === "A" ||
            target.getAttribute("role") === "button")
        ) {
          return;
        }
        event.preventDefault();
        onTogglePlay();
        return;
      }

      if (event.key === "ArrowLeft") {
        event.preventDefault();
        onStepSentence(-1);
        return;
      }

      if (event.key === "ArrowRight") {
        event.preventDefault();
        onStepSentence(1);
        return;
      }

      if (event.key === "[") {
        event.preventDefault();
        onSpeedStep(-1);
        return;
      }

      if (event.key === "]") {
        event.preventDefault();
        onSpeedStep(1);
        return;
      }

      if (event.key === "e" || event.key === "E" || event.key === "е" || event.key === "Е") {
        event.preventDefault();
        onEditSentence(activeSentence?.index ?? cursorSentenceIndex ?? 0);
      }
    };

    window.addEventListener("keydown", handleReaderKeyDown);
    return () => {
      window.removeEventListener("keydown", handleReaderKeyDown);
    };
  }, [
    mode,
    activeSentence?.index,
    cursorSentenceIndex,
    onTogglePlay,
    onStepSentence,
    onSpeedStep,
    onEditSentence,
  ]);

  const setCombinedTextareaRef = (node: HTMLTextAreaElement | null) => {
    localTextareaRef.current = node;
    if (textareaRef) {
      textareaRef.current = node;
    }
  };

  const syncCaretFromTextarea = () => {
    const el = localTextareaRef.current;
    if (!el) {
      return;
    }
    setCaret({
      start: el.selectionStart ?? 0,
      end: el.selectionEnd ?? 0,
    });
  };

  const handleTextareaChange = (event: ChangeEvent<HTMLTextAreaElement>) => {
    const target = event.currentTarget;
    const cursorPos = target.selectionStart ?? target.value.length;
    const shortcut = applyStressShortcut(target.value, cursorPos);
    if (shortcut) {
      pendingSelectionRef.current = {
        start: shortcut.cursorPosition,
        end: shortcut.cursorPosition,
      };
      onTextChange(shortcut.value);
      return;
    }
    setCaret({
      start: cursorPos,
      end: target.selectionEnd ?? cursorPos,
    });
    onTextChange(target.value);
  };

  const handleTextareaKeyDown = (event: KeyboardEvent<HTMLTextAreaElement>) => {
    if (event.key === "Enter" && (event.ctrlKey || event.metaKey)) {
      event.preventDefault();
      onSynthesize();
      return;
    }
    if (
      event.key === "Escape" &&
      isMarkupOpen &&
      !document.querySelector(":popover-open")
    ) {
      setIsMarkupOpen(false);
    }
  };

  const handleEditorChromeKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    if (
      event.key === "Escape" &&
      isMarkupOpen &&
      !document.querySelector(":popover-open")
    ) {
      setIsMarkupOpen(false);
    }
  };

  const handleInsertSpeaker = (marker: "[жена]" | "[мъж]") => {
    const el = localTextareaRef.current;
    const selStart = el?.selectionStart ?? caret.start;
    const selEnd = el?.selectionEnd ?? caret.end;
    const result = insertVoiceMarker(text, selStart, selEnd, marker);
    pendingSelectionRef.current = {
      start: result.nextCursor,
      end: result.nextCursor,
    };
    onTextChange(result.nextText);
    el?.focus({ preventScroll: true });
  };

  const handleToggleEnglish = () => {
    const el = localTextareaRef.current;
    const selStart = el?.selectionStart ?? caret.start;
    const selEnd = el?.selectionEnd ?? caret.end;
    const result = toggleEnglishMarker(text, selStart, selEnd);
    pendingSelectionRef.current = {
      start: result.selStart,
      end: result.selEnd,
    };
    onTextChange(result.nextText);
    el?.focus({ preventScroll: true });
  };

  const handleToggleVowel = (unitIndex: number) => {
    if (!activeWord) {
      return;
    }
    const result = toggleVowelStress(text, activeWord, unitIndex);
    pendingSelectionRef.current = {
      start: result.nextCursor,
      end: result.nextCursor,
    };
    onTextChange(result.nextText);
    localTextareaRef.current?.focus({ preventScroll: true });
  };

  const handlePasteClipboard = async () => {
    try {
      if (!navigator.clipboard || typeof navigator.clipboard.readText !== "function") {
        onClipboardError("Браузърът не поддържа директно поставяне от клипборда.");
        return;
      }
      const clipText = await navigator.clipboard.readText();
      if (!clipText.trim()) {
        onClipboardError("Клипбордът е празен.");
        return;
      }
      onTextChange(clipText);
      localTextareaRef.current?.focus();
    } catch {
      onClipboardError("Няма достъп до клипборда. Използвайте Ctrl+V в полето.");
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

  const sentenceTotal = parsedDoc.sentences.length;
  const statsSummary = useMemo(() => {
    const trimmed = text.trim();
    const words = trimmed.length > 0 ? trimmed.split(/\s+/).length : 0;
    const wordLabel = words === 1 ? "дума" : "думи";
    const sentLabel = sentenceTotal === 1 ? "изречение" : "изречения";
    const duration = estimateReadingLabel(words, speed);
    if (words === 0) {
      return "Готово за текст";
    }
    return duration
      ? `${words} ${wordLabel} · ${sentenceTotal} ${sentLabel} · ${duration}`
      : `${words} ${wordLabel} · ${sentenceTotal} ${sentLabel}`;
  }, [text, sentenceTotal, speed]);

  const isEmpty = text.trim().length === 0;
  const isSpotlighting = activeSentence !== null && !isPaused;

  return (
    <section
      className={styles.canvas}
      aria-label={mode === "edit" ? "Редактор на текст" : "Четец"}
    >
      {mode === "edit" ? (
        <>
          <div
            className={styles.editorChrome}
            onKeyDown={handleEditorChromeKeyDown}
          >
            <div className={styles.editorBar}>
              <button
                type="button"
                className={styles.markupToggleBtn}
                aria-expanded={isMarkupOpen}
                aria-controls={markupPanelId}
                title={
                  hasLatinSelection && !isMarkupOpen
                    ? "Отвори инструментите за маркиране (избран е латински текст)"
                    : "Ударение и гласови маркери"
                }
                onMouseDown={(event) => {
                  event.preventDefault();
                }}
                onClick={() => {
                  setIsMarkupOpen((prev) => !prev);
                }}
              >
                <Type size={14} aria-hidden="true" />
                <span>Ударение и гласове</span>
                {!isMarkupOpen && hasLatinSelection ? (
                  <span className={styles.cueDot} aria-hidden="true" />
                ) : null}
                <ChevronDown
                  size={14}
                  className={styles.chevron}
                  aria-hidden="true"
                />
              </button>

              {!isEmpty ? (
                <button
                  type="button"
                  className={clsx(styles.toolBtn, styles.clearBtn)}
                  aria-label="Изчисти текста"
                  title="Изчисти текста"
                  onClick={() => {
                    onClearWithUndo(text);
                  }}
                >
                  <Trash2 size={14} aria-hidden="true" />
                  <span>Изчисти</span>
                </button>
              ) : null}
            </div>

            {isMarkupOpen ? (
              <div id={markupPanelId} className={styles.markupPanel}>
                <div
                  ref={toolbarRef}
                  className={styles.markupToolbar}
                  role="toolbar"
                  aria-label="Инструменти за маркиране"
                  aria-controls={textareaId}
                >
                  <div className={styles.toolbarScroll}>
                    <div
                      className={styles.toolGroup}
                      role="group"
                      aria-label="Смяна на глас"
                    >
                      <button
                        type="button"
                        className={styles.toolBtn}
                        title="Вмъкни маркер за женски глас"
                        onMouseDown={(event) => {
                          event.preventDefault();
                        }}
                        onClick={() => {
                          handleInsertSpeaker("[жена]");
                        }}
                      >
                        <UserRound size={14} aria-hidden="true" />
                        <span>+ Жена</span>
                      </button>
                      <button
                        type="button"
                        className={styles.toolBtn}
                        title="Вмъкни маркер за мъжки глас"
                        onMouseDown={(event) => {
                          event.preventDefault();
                        }}
                        onClick={() => {
                          handleInsertSpeaker("[мъж]");
                        }}
                      >
                        <UserRound size={14} aria-hidden="true" />
                        <span>+ Мъж</span>
                      </button>
                      {hasLatinSelection ? (
                        <button
                          type="button"
                          className={styles.toolBtn}
                          aria-pressed={isEnWrapped}
                          title="Пропусни българската нормализация за избрания английски текст"
                          onMouseDown={(event) => {
                            event.preventDefault();
                          }}
                          onClick={handleToggleEnglish}
                        >
                          <Languages size={14} aria-hidden="true" />
                          <span>
                            {isEnWrapped ? "Премахни [en]" : "Английско четене"}
                          </span>
                        </button>
                      ) : null}
                    </div>

                    <span
                      className={styles.separator}
                      role="separator"
                      aria-orientation="vertical"
                    />

                    <button
                      type="button"
                      className={styles.helpBtn}
                      popoverTarget={helpPopoverId}
                      aria-label="Помощ за ударение и маркери"
                      title="Справочник за маркери"
                    >
                      <HelpCircle size={14} aria-hidden="true" />
                      <span className={styles.helpLabel}>Помощ</span>
                    </button>
                  </div>
                </div>

                <div
                  className={styles.stressBar}
                  role="group"
                  aria-label="Ударение на избраната дума"
                >
                  <span className={styles.stressLabel}>Ударение:</span>
                  {activeWord ? (
                    <span className={styles.wordChips}>
                      {activeWord.units.map((unit, idx) =>
                        unit.isVowel ? (
                          <button
                            key={`${activeWord.wordStart}-${idx}`}
                            type="button"
                            className={styles.vowelChip}
                            aria-pressed={unit.isStressed}
                            aria-label={`Ударение на „${unit.char}“`}
                            onMouseDown={(event) => {
                              event.preventDefault();
                            }}
                            onClick={() => {
                              handleToggleVowel(idx);
                            }}
                          >
                            {unit.char}
                            {unit.isStressed ? "\u0301" : ""}
                          </button>
                        ) : (
                          <span
                            key={`${activeWord.wordStart}-${idx}`}
                            className={styles.consonantChar}
                            aria-hidden="true"
                          >
                            {unit.char}
                          </span>
                        ),
                      )}
                    </span>
                  ) : (
                    <span className={styles.stressHint}>
                      Поставете курсора в дума нуждаеща се от ударение
                    </span>
                  )}
                </div>
              </div>
            ) : null}
          </div>

          <div
            id={helpPopoverId}
            popover="auto"
            className={styles.helpPopover}
            role="region"
            aria-label="Справочник за маркери"
          >
            <div className={styles.helpHeader}>
              <p className={styles.helpTitle}>Бързи маркери в текста</p>
              <button
                type="button"
                className={styles.helpClose}
                popoverTarget={helpPopoverId}
                popoverTargetAction="hide"
                aria-label="Затвори"
              >
                <X size={16} aria-hidden="true" />
              </button>
            </div>
            <ul className={styles.helpList}>
              <li>
                <code>[жена]</code> / <code>[мъж]</code> — превключва гласа от
                това място нататък.
              </li>
              <li>
                <code>+а</code> или клик върху дума — поставя или премества
                ударението (<code>а́</code>).
              </li>
              <li>
                Латиницата се чете на английски автоматично;{" "}
                <code>[en]Apple II[/en]</code> пропуска българската
                нормализация (римски цифри, съкращения).
              </li>
              <li>
                <code>Ctrl+Enter</code> — стартира прослушването директно от
                редактора.
              </li>
            </ul>
          </div>

          <textarea
            id={textareaId}
            ref={setCombinedTextareaRef}
            className={styles.textarea}
            aria-label="Текст за синтез"
            placeholder="Напишете или поставете текст на български, за да го чуете…"
            value={text}
            onChange={handleTextareaChange}
            onKeyDown={handleTextareaKeyDown}
            onSelect={syncCaretFromTextarea}
            onClick={syncCaretFromTextarea}
            onKeyUp={syncCaretFromTextarea}
          />

          {isEmpty ? (
            <div className={styles.emptyGuide}>
              <div className={styles.emptyActions}>
                <button
                  type="button"
                  className={styles.emptyChip}
                  onClick={() => {
                    onTextChange(SAMPLE_DIALOGUE_TEXT);
                    localTextareaRef.current?.focus();
                  }}
                >
                  <Sparkles size={15} aria-hidden="true" />
                  <span>Пробвай примерен диалог</span>
                </button>
                <button
                  type="button"
                  className={styles.emptyChip}
                  onClick={() => {
                    void handlePasteClipboard();
                  }}
                >
                  <ClipboardPaste size={15} aria-hidden="true" />
                  <span>Постави от клипборда</span>
                </button>
              </div>
              <p className={styles.privacyNote}>
                100% локално в браузъра — гласовият синтез се изпълнява на вашето
                устройство и текстът не се изпраща никъде.
              </p>
            </div>
          ) : null}

          <div className={styles.editorMeta}>
            <span className={styles.stats} aria-live="polite">
              {statsSummary}
            </span>

            {cursorSentenceIndex !== null && cursorSentenceIndex > 0 ? (
              <span className={styles.bookmarkPill}>
                <span>Продължава от изречение №{cursorSentenceIndex + 1}</span>
                <button
                  type="button"
                  className={styles.bookmarkClear}
                  aria-label="Изчисти отметката и започни отначало"
                  title="Започни отначало"
                  onClick={onClearBookmark}
                >
                  <X size={13} aria-hidden="true" />
                </button>
              </span>
            ) : null}
          </div>
        </>
      ) : (
        <div
          ref={readerRegionRef}
          tabIndex={-1}
          className={clsx(
            styles.reader,
            isSpotlighting && styles.isSpotlighting,
          )}
          role="region"
          aria-label="Четец"
        >
          <div className={styles.readerHeader}>
            <span className={styles.stats} aria-live="polite">
              {activeSentence !== null && sentenceTotal > 0
                ? `Изречение ${activeSentence.index + 1} от ${sentenceTotal}`
                : statsSummary}
            </span>
            <span className={styles.readerShortcutsDesktop}>
              Кликнете изречение за скок · Двоен клик за редакция ·{" "}
              <code>Space</code> пауза · <code>←</code>/<code>→</code> навигация
            </span>
            <span className={styles.readerShortcutsTouch}>
              Докоснете изречение за скок · Двойно докосване за редакция
            </span>
          </div>

          <div className={styles.readerBody}>
            {blocks.map((block, blockIdx) => {
              const showSpeaker =
                isMultiVoice &&
                (blockIdx === 0 || blocks[blockIdx - 1].voice !== block.voice);
              const hasActive =
                activeSentence !== null &&
                block.sentences.some(
                  (sentence) => sentence.index === activeSentence.index,
                );
              const hasBookmark =
                activeSentence === null &&
                cursorSentenceIndex !== null &&
                block.sentences.some(
                  (sentence) => sentence.index === cursorSentenceIndex,
                );

              return (
                <div
                  key={block.key}
                  className={clsx(
                    styles.readerBlock,
                    (hasActive || hasBookmark) && styles.hasActive,
                  )}
                >
                  {showSpeaker ? (
                    <div className={styles.blockMetaRow}>
                      <span
                        className={clsx(
                          styles.speakerTag,
                          block.voice === "man" && styles.speakerAlt,
                        )}
                      >
                        {block.voice === "man" ? "МЪЖ" : "ЖЕНА"}
                      </span>
                      <button
                        type="button"
                        className={styles.editInlineBtn}
                        aria-label={`Редактирай от изречение ${block.sentences[0].index + 1}`}
                        title="Редактирай оттук"
                        onClick={() => {
                          onEditSentence(block.sentences[0].index);
                        }}
                      >
                        <Pencil size={14} aria-hidden="true" />
                      </button>
                    </div>
                  ) : null}

                  <div className={styles.paragraphRow}>
                    <p className={styles.readerParagraph}>
                      {block.sentences.map((sentence, idx) => {
                        const isActive =
                          activeSentence !== null &&
                          activeSentence.index === sentence.index;
                        const isLoading = isActive && activeSentence.loading;
                        const isBookmarked =
                          activeSentence === null &&
                          cursorSentenceIndex === sentence.index;

                        return (
                          <span key={sentence.index}>
                            {idx > 0 ? " " : null}
                            <span
                              ref={(node) => {
                                if (node) {
                                  sentenceElsRef.current.set(
                                    sentence.index,
                                    node,
                                  );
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
                                isBookmarked && styles.sentenceBookmark,
                              )}
                              onClick={() => {
                                onSelectSentence(sentence.index);
                              }}
                              onDoubleClick={(event) => {
                                event.preventDefault();
                                onEditSentence(sentence.index);
                              }}
                              onKeyDown={(event) => {
                                handleSentenceKeyDown(event, sentence.index);
                              }}
                            >
                              {sentence.displayText}
                            </span>
                          </span>
                        );
                      })}
                    </p>

                    {!showSpeaker ? (
                      <button
                        type="button"
                        className={clsx(styles.editInlineBtn, styles.gutterEditBtn)}
                        aria-label={`Редактирай от изречение ${block.sentences[0].index + 1}`}
                        title="Редактирай оттук"
                        onClick={() => {
                          onEditSentence(block.sentences[0].index);
                        }}
                      >
                        <Pencil size={14} aria-hidden="true" />
                      </button>
                    ) : null}
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}
    </section>
  );
}
