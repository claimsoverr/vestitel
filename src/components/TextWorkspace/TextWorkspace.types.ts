import type { RefObject } from "react";
import type { ParsedDocument } from "@/tts-engine";
import type {
  ActiveSentenceState,
  PendingEditorSelection,
  UiMode,
} from "@/tts-session";

export interface TextWorkspaceProps {
  mode: UiMode;
  text: string;
  document: ParsedDocument;
  speed: number;
  activeSentence: ActiveSentenceState | null;
  cursorSentenceIndex: number | null;
  pendingEditorSelection: PendingEditorSelection | null;
  isPaused: boolean;
  textareaRef: RefObject<HTMLTextAreaElement | null>;
  readerRegionRef: RefObject<HTMLDivElement | null>;
  onTextChange: (nextText: string) => void;
  onClearWithUndo: (previousText: string) => void;
  onClearBookmark: () => void;
  onClipboardError: (message: string) => void;
  onSynthesize: () => void;
  onTogglePlay: () => void;
  onStepSentence: (delta: -1 | 1) => void;
  onSpeedStep: (delta: -1 | 1) => void;
  onSelectSentence: (index: number) => void;
  onEditSentence: (index: number) => void;
}
