import {
  type ChangeEvent,
  type KeyboardEvent,
  type MouseEvent,
  type RefObject,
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
  Sparkles,
  Trash2,
  Type,
  UserRound,
  X,
} from "lucide-react";
import { Button, Flex, Popover } from "@/components/ui";
import type { PendingEditorSelection } from "@/tts-session";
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

interface TextEditorProps {
  text: string;
  statsSummary: string;
  cursorSentenceIndex: number | null;
  pendingEditorSelection: PendingEditorSelection | null;
  textareaRef: RefObject<HTMLTextAreaElement | null>;
  onTextChange: (nextText: string) => void;
  onClearWithUndo: (previousText: string) => void;
  onClearBookmark: () => void;
  onClipboardError: (message: string) => void;
  onSynthesize: () => void;
}

function preventFocusLoss(event: MouseEvent): void {
  event.preventDefault();
}

export function TextEditor({
  text,
  statsSummary,
  cursorSentenceIndex,
  pendingEditorSelection,
  textareaRef,
  onTextChange,
  onClearWithUndo,
  onClearBookmark,
  onClipboardError,
  onSynthesize,
}: TextEditorProps) {
  const textareaId = useId();
  const helpPopoverId = useId();
  const markupPanelId = useId();
  const toolbarRef = useRef<HTMLDivElement | null>(null);
  const localTextareaRef = useRef<HTMLTextAreaElement | null>(null);
  const pendingSelectionRef = useRef<{ start: number; end: number } | null>(
    null,
  );
  const lastSelectionSeqRef = useRef<number>(0);
  const [isMarkupOpen, setIsMarkupOpen] = useState(false);
  const [caret, setCaret] = useState<{ start: number; end: number }>({
    start: 0,
    end: 0,
  });

  const activeWord = useMemo(() => {
    return findActiveWordAtCursor(text, caret.start);
  }, [text, caret.start]);

  const hasLatinSelection = useMemo(() => {
    if (caret.end <= caret.start) {
      return false;
    }
    const selected = text.slice(caret.start, caret.end);
    const inner = selected.replace(/^\[en\]/i, "").replace(/\[\/en\]$/i, "");
    return /[A-Za-z]/.test(inner);
  }, [text, caret.start, caret.end]);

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
    if (!pendingEditorSelection) {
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
    el.scrollIntoView({ block: "center" });
  }, [pendingEditorSelection]);

  useEffect(() => {
    if (!isMarkupOpen) {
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
      if (
        event.target instanceof HTMLButtonElement &&
        bar.contains(event.target)
      ) {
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
        nextIdx = (currentIdx + (rtl ? -1 : 1) + items.length) % items.length;
      } else if (event.key === "ArrowLeft") {
        nextIdx = (currentIdx + (rtl ? 1 : -1) + items.length) % items.length;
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
  }, [isMarkupOpen, hasLatinSelection]);

  const setCombinedTextareaRef = (node: HTMLTextAreaElement | null) => {
    localTextareaRef.current = node;
    textareaRef.current = node;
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

  const handleContainerKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    if (
      event.key === "Escape" &&
      isMarkupOpen &&
      !document.querySelector(":popover-open")
    ) {
      setIsMarkupOpen(false);
    }
  };

  const handleTextareaKeyDown = (event: KeyboardEvent<HTMLTextAreaElement>) => {
    if (
      event.key === "Enter" &&
      (event.ctrlKey || event.metaKey) &&
      !event.nativeEvent.isComposing
    ) {
      event.preventDefault();
      onSynthesize();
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
      if (
        !navigator.clipboard ||
        typeof navigator.clipboard.readText !== "function"
      ) {
        onClipboardError(
          "Браузърът не поддържа директно поставяне от клипборда.",
        );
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

  const isEmpty = text.trim().length === 0;

  return (
    <div className={styles.editorRoot} onKeyDown={handleContainerKeyDown}>
      <div className={styles.editorChrome}>
        <Flex
          align="center"
          justify="between"
          wrap
          gap={2}
          className={styles.editorBar}
        >
          <Button
            variant="ghost"
            size="sm"
            className={styles.markupToggleBtn}
            aria-expanded={isMarkupOpen}
            aria-controls={markupPanelId}
            title={
              hasLatinSelection && !isMarkupOpen
                ? "Отвори инструментите за маркиране (избран е латински текст)"
                : "Ударение и гласови маркери"
            }
            onMouseDown={preventFocusLoss}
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
          </Button>

          {!isEmpty ? (
            <Button
              variant="ghost"
              size="sm"
              className={styles.clearBtn}
              aria-label="Изчисти текста"
              title="Изчисти текста"
              onClick={() => {
                onClearWithUndo(text);
              }}
            >
              <Trash2 size={14} aria-hidden="true" />
              <span>Изчисти</span>
            </Button>
          ) : null}
        </Flex>

        {isMarkupOpen ? (
          <div id={markupPanelId} className={styles.markupPanel}>
            <Flex
              ref={toolbarRef}
              align="center"
              gap={1}
              className={styles.markupToolbar}
              role="toolbar"
              aria-label="Инструменти за маркиране"
              aria-controls={textareaId}
            >
              <div className={styles.toolbarScroll}>
                <Flex
                  inline
                  align="center"
                  gap={1}
                  className={styles.toolGroup}
                  role="group"
                  aria-label="Смяна на глас"
                >
                  <Button
                    variant="ghost"
                    size="sm"
                    className={styles.toolBtn}
                    title="Вмъкни маркер за женски глас"
                    onMouseDown={preventFocusLoss}
                    onClick={() => {
                      handleInsertSpeaker("[жена]");
                    }}
                  >
                    <UserRound size={14} aria-hidden="true" />
                    <span>+ Жена</span>
                  </Button>
                  <Button
                    variant="ghost"
                    size="sm"
                    className={styles.toolBtn}
                    title="Вмъкни маркер за мъжки глас"
                    onMouseDown={preventFocusLoss}
                    onClick={() => {
                      handleInsertSpeaker("[мъж]");
                    }}
                  >
                    <UserRound size={14} aria-hidden="true" />
                    <span>+ Мъж</span>
                  </Button>
                  {hasLatinSelection ? (
                    <Button
                      variant="ghost"
                      size="sm"
                      className={styles.toolBtn}
                      aria-pressed={isEnWrapped}
                      title="Пропусни българската нормализация за избрания английски текст"
                      onMouseDown={preventFocusLoss}
                      onClick={handleToggleEnglish}
                    >
                      <Languages size={14} aria-hidden="true" />
                      <span>
                        {isEnWrapped ? "Премахни [en]" : "Английско четене"}
                      </span>
                    </Button>
                  ) : null}
                </Flex>
              </div>

              <span
                className={styles.separator}
                role="separator"
                aria-orientation="vertical"
              />

              <Button
                variant="ghost"
                size="sm"
                className={clsx(styles.toolBtn, styles.helpBtn)}
                popoverTarget={helpPopoverId}
                aria-label="Помощ за ударение и маркери"
                title="Справочник за маркери"
              >
                <HelpCircle size={14} aria-hidden="true" />
                <span className={styles.helpLabel}>Помощ</span>
              </Button>
            </Flex>

            <Flex
              align="center"
              wrap
              gap={2}
              className={styles.stressBar}
              role="group"
              aria-label="Ударение на избраната дума"
            >
              <span className={styles.stressLabel}>Ударение:</span>
              {activeWord ? (
                <Flex
                  as="span"
                  inline
                  align="center"
                  wrap
                  className={styles.wordChips}
                >
                  {activeWord.units.map((unit, idx) =>
                    unit.isVowel ? (
                      <button
                        key={`${activeWord.wordStart}-${idx}`}
                        type="button"
                        className={styles.vowelChip}
                        aria-pressed={unit.isStressed}
                        aria-label={`Ударение на „${unit.char}“`}
                        onMouseDown={preventFocusLoss}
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
                </Flex>
              ) : (
                <span className={styles.stressHint}>
                  Поставете курсора в дума нуждаеща се от ударение
                </span>
              )}
            </Flex>
          </div>
        ) : null}
      </div>

      <Popover
        id={helpPopoverId}
        label="Справочник за маркери"
        title="Бързи маркери в текста"
        placement="bottom-end"
        mobileSheet
        showClose
        width="22rem"
      >
        <ul className={styles.helpList}>
          <li>
            <code>[жена]</code> / <code>[мъж]</code> — превключва гласа от това
            място нататък.
          </li>
          <li>
            <code>+а</code> или клик върху дума — поставя или премества
            ударението (<code>а́</code>).
          </li>
          <li>
            Латиницата се чете на английски автоматично;{" "}
            <code>[en]Apple II[/en]</code> пропуска българската нормализация
            (римски цифри, съкращения).
          </li>
          <li>
            <code>Ctrl+Enter</code> — стартира прослушването директно от
            редактора.
          </li>
          <li>
            В Четец: <code>Space</code> пауза · <code>←</code>/<code>→</code>{" "}
            изречения · <code>[</code>/<code>]</code> скорост ·{" "}
            <code>E</code> или двоен клик за редакция.
          </li>
        </ul>
      </Popover>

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
          <Flex wrap gap={2} className={styles.emptyActions}>
            <Button
              variant="secondary"
              size="md"
              shape="pill"
              className={styles.emptyChip}
              onClick={() => {
                onTextChange(SAMPLE_DIALOGUE_TEXT);
                localTextareaRef.current?.focus();
              }}
            >
              <Sparkles size={15} aria-hidden="true" />
              <span>Пробвай примерен диалог</span>
            </Button>
            <Button
              variant="secondary"
              size="md"
              shape="pill"
              className={styles.emptyChip}
              onClick={() => {
                void handlePasteClipboard();
              }}
            >
              <ClipboardPaste size={15} aria-hidden="true" />
              <span>Постави от клипборда</span>
            </Button>
          </Flex>
          <p className={styles.privacyNote}>
            100% локално в браузъра — текстът не напуска устройството Ви.
          </p>
        </div>
      ) : null}

      {statsSummary || (cursorSentenceIndex !== null && cursorSentenceIndex > 0) ? (
        <Flex
          wrap
          align="center"
          justify="between"
          gap={2}
          className={styles.editorMeta}
        >
          {statsSummary ? (
            <span className={styles.stats} aria-live="polite">
              {statsSummary}
            </span>
          ) : null}

          {cursorSentenceIndex !== null && cursorSentenceIndex > 0 ? (
            <Flex
              as="span"
              inline
              align="center"
              gap={1}
              className={styles.bookmarkPill}
            >
              <span>Продължава от изречение №{cursorSentenceIndex + 1}</span>
              <Button
                variant="ghost"
                size="xs"
                shape="pill"
                iconOnly
                className={styles.bookmarkClear}
                aria-label="Изчисти отметката и започни отначало"
                title="Започни отначало"
                onClick={onClearBookmark}
              >
                <X size={13} aria-hidden="true" />
              </Button>
            </Flex>
          ) : null}
        </Flex>
      ) : null}
    </div>
  );
}
