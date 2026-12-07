import type { VoiceId } from "@/tts-engine";
import type { ControlsState, UiSettings } from "@/tts-session";

export interface PlaybackControlsProps {
  controls: ControlsState;
  settings: UiSettings;
  availableVoices: readonly VoiceId[];
  onSynthesize: () => void;
  onTogglePause: () => void;
  onStop: () => void;
  onSettingsChange: (partial: Partial<UiSettings>) => void;
}
