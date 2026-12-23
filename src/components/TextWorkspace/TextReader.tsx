import {
  type KeyboardEvent,
  type MouseEvent,
  type RefObject,
  useEffect,
  useMemo,
  useRef,
} from "react";
import { clsx } from "clsx";
import { Pencil } from "lucide-react";
import { Button, Flex } from "@/components/ui";
import type { ParsedDocument, ReaderSentence, VoiceId } from "@/tts-engine";
import type { ActiveSentenceState } from "@/tts-session";
import styles from "./TextWorkspace.module.css";

interface ReaderBlock {
  key: string;
  paragraphIndex: number;
  voice: VoiceId;
  sentences: ReaderSentence[];
}

interface TextReaderProps {
  document: ParsedDocument;
  statsSummary: string;
  activeSentence: ActiveSentenceState | null;
  cursorSentenceIndex: number | null;
  isPaused: boolean;
  readerRegionRef: RefObject<HTMLDivElement | null>;
  onTogglePlay: () => void;
  onStepSentence: (delta: -1 | 1) => void;
  onSpeedStep: (delta: -1 | 1) => void;
  onSelectSentence: (index: number) => void;
  onEditSentence: (index: number) => void;
}

const DOUBLE_CLICK_GUARD_MS = 180;

export function TextReader({
  document: parsedDoc,
  statsSummary,
  activeSentence,
  cursorSentenceIndex,
  isPaused,
  readerRegionRef,
  onTogglePlay,
  onStepSentence,
  onSpeedStep,
  onSelectSentence,
  onEditSentence,
}: TextReaderProps) {
  const sentenceElsRef = useRef<Map<number, HTMLSpanElement>>(new Map());
  const lastScrolledSeqRef = useRef(0);
  const clickTimerRef = useRef<number | null>(null);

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
    if (parsedDoc.hasVoiceTags) {
      return true;
    }
    const voices = new Set(parsedDoc.sentences.map((s) => s.voice));
    return voices.size > 1;
  }, [parsedDoc]);

  useEffect(() => {
    return () => {
      if (clickTimerRef.current !== null) {
        window.clearTimeout(clickTimerRef.current);
      }
    };
  }, []);

  useEffect(() => {
    if (!activeSentence) {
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

    const targetTop = window.scrollY + rect.top - window.innerHeight * 0.38;
    window.scrollTo({ top: Math.max(0, targetTop) });
  }, [activeSentence]);

  useEffect(() => {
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

      if (
        event.key === "e" ||
        event.key === "E" ||
        event.key === "е" ||
        event.key === "Е"
      ) {
        event.preventDefault();
        onEditSentence(activeSentence?.index ?? cursorSentenceIndex ?? 0);
      }
    };

    window.addEventListener("keydown", handleReaderKeyDown);
    return () => {
      window.removeEventListener("keydown", handleReaderKeyDown);
    };
  }, [
    activeSentence?.index,
    cursorSentenceIndex,
    onTogglePlay,
    onStepSentence,
    onSpeedStep,
    onEditSentence,
  ]);

  const clearPendingClick = () => {
    if (clickTimerRef.current !== null) {
      window.clearTimeout(clickTimerRef.current);
      clickTimerRef.current = null;
    }
  };

  const handleSentenceClick = (
    event: MouseEvent<HTMLSpanElement>,
    index: number,
  ) => {
    if (event.detail > 1) {
      clearPendingClick();
      return;
    }
    clearPendingClick();
    clickTimerRef.current = window.setTimeout(() => {
      clickTimerRef.current = null;
      onSelectSentence(index);
    }, DOUBLE_CLICK_GUARD_MS);
  };

  const handleSentenceDoubleClick = (
    event: MouseEvent<HTMLSpanElement>,
    index: number,
  ) => {
    clearPendingClick();
    event.preventDefault();
    onEditSentence(index);
  };

  const handleSentenceKeyDown = (
    event: KeyboardEvent<HTMLSpanElement>,
    index: number,
  ) => {
    if (event.key === "Enter" || event.key === " ") {
      event.preventDefault();
      clearPendingClick();
      onSelectSentence(index);
    }
  };

  const sentenceTotal = parsedDoc.sentences.length;
  const isSpotlighting = activeSentence !== null && !isPaused;

  return (
    <div
      ref={readerRegionRef}
      tabIndex={-1}
      className={clsx(styles.reader, isSpotlighting && styles.isSpotlighting)}
      role="region"
      aria-label="Четец"
    >
      <Flex
        wrap
        align="baseline"
        justify="between"
        gap={2}
        className={styles.readerHeader}
      >
        <span className={styles.stats} aria-live="polite">
          {activeSentence !== null && sentenceTotal > 0
            ? `Изречение ${activeSentence.index + 1} от ${sentenceTotal}`
            : statsSummary}
        </span>
      </Flex>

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
                <Flex
                  align="center"
                  justify="between"
                  gap={2}
                  className={styles.blockMetaRow}
                >
                  <span
                    className={clsx(
                      styles.speakerTag,
                      block.voice === "man" && styles.speakerAlt,
                    )}
                  >
                    {block.voice === "man" ? "МЪЖ" : "ЖЕНА"}
                  </span>
                  <Button
                    variant="ghost"
                    size="sm"
                    iconOnly
                    className={styles.editInlineBtn}
                    aria-label={`Редактирай от изречение ${block.sentences[0].index + 1}`}
                    title="Редактирай оттук"
                    onClick={() => {
                      onEditSentence(block.sentences[0].index);
                    }}
                  >
                    <Pencil size={14} aria-hidden="true" />
                  </Button>
                </Flex>
              ) : null}

              <Flex align="start" gap={2}>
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
                            isBookmarked && styles.sentenceBookmark,
                          )}
                          onClick={(event) => {
                            handleSentenceClick(event, sentence.index);
                          }}
                          onDoubleClick={(event) => {
                            handleSentenceDoubleClick(event, sentence.index);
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
                  <Button
                    variant="ghost"
                    size="sm"
                    iconOnly
                    className={styles.editInlineBtn}
                    aria-label={`Редактирай от изречение ${block.sentences[0].index + 1}`}
                    title="Редактирай оттук"
                    onClick={() => {
                      onEditSentence(block.sentences[0].index);
                    }}
                  >
                    <Pencil size={14} aria-hidden="true" />
                  </Button>
                ) : null}
              </Flex>
            </div>
          );
        })}
      </div>
    </div>
  );
}
