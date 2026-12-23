import type { UiMode } from "@/tts-session";

export interface StudioHeaderProps {
  mode: UiMode;
  canOpenReader: boolean;
  onModeChange: (mode: UiMode) => void;
  canInstall?: boolean;
  onInstall?: () => void;
  isOffline?: boolean;
}
