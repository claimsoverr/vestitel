import type { RefObject } from "react";
import type { ParsedDocument } from "@/tts-engine";
import type { ActiveSentenceState, UiMode } from "@/tts-session";

export interface TextWorkspaceProps {
  mode: UiMode;
  text: string;
  document: ParsedDocument | null;
  activeSentence: ActiveSentenceState | null;
  textareaRef?: RefObject<HTMLTextAreaElement | null>;
  onTextChange: (nextText: string) => void;
  onModeChange: (mode: UiMode) => void;
  onSynthesize: () => void;
  onSelectSentence: (index: number) => void;
}
