import type { VoiceId } from "@/tts-engine";
import type {
  ControlsState,
  ExportState,
  KeepAwakeState,
  ModelLoadPhase,
  RunState,
  UiSettings,
} from "@/tts-session";

export const SPEED_PRESETS = [
  0.75,
  0.9,
  1,
  1.1,
  1.25,
  1.5,
  1.75,
  2,
  2.5,
] as const;

export interface AudioDockProps {
  modelPhase: ModelLoadPhase;
  modelStatus: { message: string; progress?: number } | null;
  controls: ControlsState;
  keepAwake: KeepAwakeState;
  settings: UiSettings;
  availableVoices: readonly VoiceId[];
  run: RunState | null;
  exportState: ExportState | null;
  sentenceCount: number;
  cursorSentenceIndex: number | null;
  onTogglePlay: () => void;
  onRetryInit: () => void;
  onStop: () => void;
  onStepSentence: (delta: -1 | 1) => void;
  onSettingsChange: (partial: Partial<UiSettings>) => void;
  onExportWav: () => void;
  onCancelExport: () => void;
  onToggleKeepAwake: () => void;
}
