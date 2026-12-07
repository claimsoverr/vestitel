import { Pause, Play, RotateCcw, Square } from "lucide-react";
import { Button, Card, Flex, Select, Spinner } from "@/components/ui";
import type { SelectOption } from "@/components/ui";
import type { VoiceId } from "@/tts-engine";
import styles from "./PlaybackControls.module.css";
import type { PlaybackControlsProps } from "./PlaybackControls.types";

const VOICE_OPTIONS: readonly SelectOption[] = [
  { value: "woman", label: "Женски" },
  { value: "man", label: "Мъжки" },
];

const SPEED_OPTIONS: readonly SelectOption[] = [
  { value: "0.75", label: "0,75×" },
  { value: "0.9", label: "0,9×" },
  { value: "1", label: "1,0×" },
  { value: "1.1", label: "1,1×" },
  { value: "1.25", label: "1,25×" },
  { value: "1.5", label: "1,5×" },
  { value: "1.75", label: "1,75×" },
  { value: "2", label: "2,0×" },
  { value: "2.5", label: "2,5×" },
];

export function PlaybackControls({
  controls,
  settings,
  availableVoices,
  onSynthesize,
  onTogglePause,
  onStop,
  onSettingsChange,
}: PlaybackControlsProps) {
  const isRunning = controls.isSynthesizing || controls.isStreaming;
  const singleVoice = availableVoices.length < 2;

  return (
    <section className={styles.wrapper} aria-label="Управление на възпроизвеждането">
      <Flex wrap align="center" gap={3}>
        <Button
          variant="primary"
          disabled={!controls.isReady}
          onClick={onSynthesize}
        >
          {!controls.isReady ? (
            <Spinner size="1em" />
          ) : isRunning ? (
            <RotateCcw aria-hidden="true" size={16} />
          ) : (
            <Play aria-hidden="true" size={16} />
          )}
          <span>
            {!controls.isReady
              ? "Зарежда се…"
              : isRunning
                ? "Отначало"
                : "Синтезирай"}
          </span>
        </Button>

        <Button
          variant="secondary"
          disabled={!controls.isStreaming}
          onClick={onTogglePause}
        >
          {controls.isPaused ? (
            <Play aria-hidden="true" size={16} />
          ) : (
            <Pause aria-hidden="true" size={16} />
          )}
          <span>{controls.isPaused ? "Продължи" : "Пауза"}</span>
        </Button>

        <Button
          variant="secondary"
          disabled={!controls.isSynthesizing && !controls.isStreaming}
          onClick={onStop}
        >
          <Square aria-hidden="true" size={16} />
          <span>Спри</span>
        </Button>
      </Flex>

      <Card as="div" className={styles.settingsCard}>
        <Flex wrap align="center" gap={5}>
          <Select
            label="Глас"
            layout="inline"
            disabled={singleVoice}
            value={settings.voice}
            options={VOICE_OPTIONS}
            onChange={(event) => {
              const voice: VoiceId =
                event.currentTarget.value === "man" ? "man" : "woman";
              onSettingsChange({ voice });
            }}
          />

          <Select
            label="Скорост"
            layout="inline"
            value={String(settings.speed)}
            options={SPEED_OPTIONS}
            onChange={(event) => {
              const parsed = Number(event.currentTarget.value);
              onSettingsChange({ speed: Number.isFinite(parsed) ? parsed : 1 });
            }}
          />
        </Flex>
      </Card>
    </section>
  );
}
