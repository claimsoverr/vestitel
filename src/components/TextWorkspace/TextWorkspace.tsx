import { useMemo } from "react";
import { TextEditor } from "./TextEditor";
import { TextReader } from "./TextReader";
import styles from "./TextWorkspace.module.css";
import type { TextWorkspaceProps } from "./TextWorkspace.types";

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
  const sentenceTotal = parsedDoc.sentences.length;

  const statsSummary = useMemo(() => {
    const trimmed = text.trim();
    const words = trimmed.length > 0 ? trimmed.split(/\s+/).length : 0;
    const wordLabel = words === 1 ? "дума" : "думи";
    const sentLabel = sentenceTotal === 1 ? "изречение" : "изречения";
    const duration = estimateReadingLabel(words, speed);
    if (words === 0) {
      return "";
    }
    return duration
      ? `${words} ${wordLabel} · ${sentenceTotal} ${sentLabel} · ${duration}`
      : `${words} ${wordLabel} · ${sentenceTotal} ${sentLabel}`;
  }, [text, sentenceTotal, speed]);

  return (
    <section
      className={styles.canvas}
      aria-label={mode === "edit" ? "Редактор на текст" : "Четец"}
    >
      {mode === "edit" ? (
        <TextEditor
          text={text}
          statsSummary={statsSummary}
          cursorSentenceIndex={cursorSentenceIndex}
          pendingEditorSelection={pendingEditorSelection}
          textareaRef={textareaRef}
          onTextChange={onTextChange}
          onClearWithUndo={onClearWithUndo}
          onClearBookmark={onClearBookmark}
          onClipboardError={onClipboardError}
          onSynthesize={onSynthesize}
        />
      ) : (
        <TextReader
          document={parsedDoc}
          statsSummary={statsSummary}
          activeSentence={activeSentence}
          cursorSentenceIndex={cursorSentenceIndex}
          isPaused={isPaused}
          readerRegionRef={readerRegionRef}
          onTogglePlay={onTogglePlay}
          onStepSentence={onStepSentence}
          onSpeedStep={onSpeedStep}
          onSelectSentence={onSelectSentence}
          onEditSentence={onEditSentence}
        />
      )}
    </section>
  );
}
