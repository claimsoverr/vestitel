import { type ReactNode, useId } from "react";
import { clsx } from "clsx";
import {
  Download,
  Gauge,
  Lightbulb,
  Minus,
  Pause,
  Play,
  Plus,
  RotateCcw,
  SkipBack,
  SkipForward,
  SlidersHorizontal,
  Square,
} from "lucide-react";
import {
  Button,
  Flex,
  Popover,
  Progress,
  SegmentedControl,
  Spinner,
  type ButtonVariant,
  type SegmentedOption,
} from "@/components/ui";
import type { VoiceId } from "@/tts-engine";
import { SPEED_PRESETS } from "@/tts-session";
import type { AudioDockProps } from "./AudioDock.types";
import styles from "./AudioDock.module.css";

const VOICE_OPTIONS: readonly SegmentedOption<VoiceId>[] = [
  { value: "woman", label: "Жена" },
  { value: "man", label: "Мъж" },
];

function formatSpeed(value: number): string {
  if (Number.isInteger(value)) {
    return `${value},0`;
  }
  return String(value).replace(".", ",");
}

interface DockProgressState {
  active: boolean;
  value?: number;
  max: number;
  label: string;
}

function getProgressState(
  modelPhase: AudioDockProps["modelPhase"],
  modelStatus: AudioDockProps["modelStatus"],
  run: AudioDockProps["run"],
  exportState: AudioDockProps["exportState"],
): DockProgressState {
  if (exportState) {
    return {
      active: true,
      value: exportState.current,
      max: Math.max(1, exportState.total),
      label: "Експорт на WAV аудио",
    };
  }
  if (modelPhase === "loading" && modelStatus) {
    return {
      active: true,
      value: modelStatus.progress,
      max: 1,
      label: modelStatus.message,
    };
  }
  if (run && run.current !== undefined && run.total !== undefined) {
    return {
      active: true,
      value: run.current,
      max: Math.max(1, run.total),
      label: run.message,
    };
  }
  if (run?.indeterminate) {
    return {
      active: true,
      value: undefined,
      max: 1,
      label: run.message,
    };
  }
  return {
    active: false,
    value: 0,
    max: 1,
    label: "Готовност",
  };
}

function getActiveStatusText(
  modelPhase: AudioDockProps["modelPhase"],
  modelStatus: AudioDockProps["modelStatus"],
  run: AudioDockProps["run"],
  exportState: AudioDockProps["exportState"],
): string | null {
  if (exportState) {
    return `Експорт WAV · ${exportState.current} / ${exportState.total}`;
  }
  if (modelPhase === "error") {
    return "Грешка при зареждане на модела";
  }
  if (modelPhase === "loading" && modelStatus) {
    return modelStatus.message;
  }
  if (run) {
    return run.message;
  }
  return null;
}

interface PrimaryButtonConfig {
  variant: ButtonVariant;
  icon: ReactNode;
  label: string;
  disabled?: boolean;
  isLoading?: boolean;
  onClick?: () => void;
}

function getPrimaryButtonConfig(props: {
  modelPhase: AudioDockProps["modelPhase"];
  modelStatus: AudioDockProps["modelStatus"];
  controls: AudioDockProps["controls"];
  sentenceCount: number;
  cursorSentenceIndex: number | null;
  onTogglePlay: () => void;
  onRetryInit: () => void;
}): PrimaryButtonConfig {
  const {
    modelPhase,
    modelStatus,
    controls,
    sentenceCount,
    cursorSentenceIndex,
    onTogglePlay,
    onRetryInit,
  } = props;

  if (modelPhase === "loading") {
    const pct =
      modelStatus?.progress !== undefined
        ? ` ${Math.round(modelStatus.progress * 100)}%`
        : "";
    return {
      variant: "subtle",
      icon: null,
      label: `Зареждам${pct}`,
      disabled: true,
      isLoading: true,
    };
  }

  if (modelPhase === "error") {
    return {
      variant: "danger",
      icon: <RotateCcw size={16} aria-hidden="true" />,
      label: "Опитай отново",
      onClick: onRetryInit,
    };
  }

  if (controls.isPaused) {
    return {
      variant: "primary",
      icon: <Play size={16} aria-hidden="true" />,
      label: "Продължи",
      onClick: onTogglePlay,
    };
  }

  if (controls.isBuffering) {
    return {
      variant: "primary",
      icon: <Spinner size="1em" />,
      label: "Синтезирам…",
      onClick: onTogglePlay,
    };
  }

  if (controls.isStreaming) {
    return {
      variant: "primary",
      icon: <Pause size={16} aria-hidden="true" />,
      label: "Пауза",
      onClick: onTogglePlay,
    };
  }

  const label =
    cursorSentenceIndex !== null && cursorSentenceIndex > 0
      ? `От №${cursorSentenceIndex + 1}`
      : "Слушай";

  return {
    variant: "primary",
    icon: <Play size={16} aria-hidden="true" />,
    label,
    disabled: sentenceCount === 0,
    onClick: onTogglePlay,
  };
}

export function AudioDock({
  modelPhase,
  modelStatus,
  controls,
  keepAwake,
  settings,
  availableVoices,
  run,
  exportState,
  sentenceCount,
  cursorSentenceIndex,
  onTogglePlay,
  onRetryInit,
  onStop,
  onStepSentence,
  onStepSpeed,
  onSettingsChange,
  onExportWav,
  onCancelExport,
  onToggleKeepAwake,
}: AudioDockProps) {
  const speedPopoverId = useId();
  const mobileSheetId = useId();
  const singleVoice = availableVoices.length < 2;

  const progress = getProgressState(modelPhase, modelStatus, run, exportState);
  const activeStatus = getActiveStatusText(
    modelPhase,
    modelStatus,
    run,
    exportState,
  );
  const sheetTitle = activeStatus ?? "Настройки";
  const primary = getPrimaryButtonConfig({
    modelPhase,
    modelStatus,
    controls,
    sentenceCount,
    cursorSentenceIndex,
    onTogglePlay,
    onRetryInit,
  });

  const canStop =
    controls.isSynthesizing ||
    controls.isStreaming ||
    (cursorSentenceIndex !== null && cursorSentenceIndex > 0);

  const currentSpeedIndex = SPEED_PRESETS.indexOf(
    settings.speed as (typeof SPEED_PRESETS)[number],
  );

  const renderVoiceSwitch = (fullWidth: boolean) => (
    <SegmentedControl
      aria-label="Глас"
      value={settings.voice}
      options={VOICE_OPTIONS}
      disabled={singleVoice}
      shape="pill"
      fullWidth={fullWidth}
      onChange={(voice) => {
        onSettingsChange({ voice });
      }}
    />
  );

  const renderSpeedControls = () => (
    <>
      <Flex align="center" justify="between" gap={2}>
        <Button
          variant="subtle"
          size="sm"
          iconOnly
          aria-label="По-бавно"
          disabled={currentSpeedIndex === 0}
          onClick={() => {
            onStepSpeed(-1);
          }}
        >
          <Minus size={14} aria-hidden="true" />
        </Button>
        <span className={styles.speedReadout}>
          {formatSpeed(settings.speed)}×
        </span>
        <Button
          variant="subtle"
          size="sm"
          iconOnly
          aria-label="По-бързо"
          disabled={currentSpeedIndex === SPEED_PRESETS.length - 1}
          onClick={() => {
            onStepSpeed(1);
          }}
        >
          <Plus size={14} aria-hidden="true" />
        </Button>
      </Flex>

      <div
        className={styles.speedGrid}
        role="group"
        aria-label="Стойности за скорост"
      >
        {SPEED_PRESETS.map((preset) => (
          <Button
            key={preset}
            variant="subtle"
            size="xs"
            className={styles.speedChip}
            aria-pressed={settings.speed === preset}
            onClick={() => {
              onSettingsChange({ speed: preset });
            }}
          >
            {formatSpeed(preset)}×
          </Button>
        ))}
      </div>
    </>
  );

  const renderExportButton = (fullLabel: boolean) => {
    if (controls.isExporting) {
      return (
        <Button
          variant="danger-subtle"
          size={fullLabel ? "md" : "sm"}
          shape="pill"
          fullWidth={fullLabel}
          className={clsx(!fullLabel && styles.nowrapBtn)}
          aria-label="Откажи експорта на WAV"
          title="Откажи експорта"
          onClick={onCancelExport}
        >
          <Spinner size="1em" />
          <span>{fullLabel ? "Откажи експорта" : "Отказ"}</span>
        </Button>
      );
    }

    return (
      <Button
        variant="secondary"
        size={fullLabel ? "md" : "sm"}
        shape="pill"
        fullWidth={fullLabel}
        className={clsx(!fullLabel && styles.nowrapBtn)}
        disabled={!controls.isReady || sentenceCount === 0}
        aria-label="Изтегли аудио като WAV"
        title="Изтегли аудио като WAV"
        onClick={onExportWav}
      >
        <Download size={15} aria-hidden="true" />
        <span>{fullLabel ? "Изтегли WAV" : "WAV"}</span>
      </Button>
    );
  };

  const renderKeepAwakeButton = (
    variant: "desktop" | "mobileDock" | "mobileSheet",
  ) => {
    if (!keepAwake.supported) {
      return null;
    }

    const ariaLabel = keepAwake.enabled
      ? "Активен екран при слушане: включено"
      : "Активен екран при слушане: изключено";
    const title = keepAwake.enabled
      ? "Екранът остава активен при слушане (вкл.)"
      : "Задръж екрана активен при слушане";

    if (variant === "mobileDock") {
      return (
        <Button
          variant="secondary"
          size="md"
          shape="pill"
          iconOnly
          className={styles.mobileAwakeBtn}
          aria-pressed={keepAwake.enabled}
          aria-label={ariaLabel}
          title={title}
          onClick={onToggleKeepAwake}
        >
          <Lightbulb size={16} aria-hidden="true" />
        </Button>
      );
    }

    if (variant === "mobileSheet") {
      return (
        <Button
          variant="secondary"
          size="md"
          fullWidth
          className={styles.sheetToggleBtn}
          aria-pressed={keepAwake.enabled}
          aria-label={ariaLabel}
          title={title}
          onClick={onToggleKeepAwake}
        >
          <Flex
            as="span"
            inline
            align="center"
            gap={2}
            className={styles.sheetToggleLabel}
          >
            <Lightbulb size={15} aria-hidden="true" />
            <span>Активен екран при слушане</span>
          </Flex>
          <span className={styles.sheetToggleState}>
            {keepAwake.enabled ? "Вкл." : "Изкл."}
          </span>
        </Button>
      );
    }

    return (
      <Button
        variant="secondary"
        size="sm"
        shape="pill"
        className={styles.nowrapBtn}
        aria-pressed={keepAwake.enabled}
        aria-label={ariaLabel}
        title={title}
        onClick={onToggleKeepAwake}
      >
        <Lightbulb size={14} aria-hidden="true" />
        <span>Екран</span>
      </Button>
    );
  };

  return (
    <aside className={styles.dockWrapper} aria-label="Аудио управление">
      <div className={styles.dock}>
        <div className={styles.razorTrack}>
          {progress.active ? (
            <Progress
              variant="razor"
              value={progress.value}
              max={progress.max}
              aria-label={progress.label}
            />
          ) : (
            <div className={styles.razorIdle} aria-hidden="true" />
          )}
        </div>

        {activeStatus ? (
          <div className={styles.statusSlot} aria-live="polite">
            <span className={styles.statusText} title={activeStatus}>
              {activeStatus}
            </span>
          </div>
        ) : null}

        <Flex align="center" justify="between" gap={2} className={styles.dockBody}>
          <Flex align="center" gap={1} className={styles.transport}>
            <Button
              variant="ghost"
              size="md"
              shape="pill"
              iconOnly
              className={styles.transportIcon}
              disabled={!controls.canStepBackward}
              aria-label="Предишно изречение"
              title="Предишно изречение (←)"
              onClick={() => {
                onStepSentence(-1);
              }}
            >
              <SkipBack size={16} aria-hidden="true" />
            </Button>

            <Button
              variant={primary.variant}
              size="md"
              shape="pill"
              isLoading={primary.isLoading}
              disabled={primary.disabled}
              className={clsx(
                styles.primaryBtn,
                modelPhase === "loading" && styles.isMutedLoading,
              )}
              onClick={primary.onClick}
            >
              {primary.icon}
              <span>{primary.label}</span>
            </Button>

            <Button
              variant="ghost"
              size="md"
              shape="pill"
              iconOnly
              className={styles.transportIcon}
              disabled={!controls.canStepForward}
              aria-label="Следващо изречение"
              title="Следващо изречение (→)"
              onClick={() => {
                onStepSentence(1);
              }}
            >
              <SkipForward size={16} aria-hidden="true" />
            </Button>

            <Button
              variant="ghost"
              size="md"
              shape="pill"
              iconOnly
              className={styles.transportIcon}
              disabled={!canStop}
              aria-label="Спри и върни в началото"
              title="Спри и върни в началото"
              onClick={onStop}
            >
              <Square size={14} aria-hidden="true" />
            </Button>
          </Flex>

          <Flex align="center" gap={2} className={styles.settingsCluster}>
            {renderVoiceSwitch(false)}

            <Button
              variant="secondary"
              size="sm"
              shape="pill"
              className={styles.nowrapBtn}
              popoverTarget={speedPopoverId}
              aria-label={`Скорост на речта: ${formatSpeed(settings.speed)}×`}
              title="Скорост на речта"
            >
              <Gauge size={14} aria-hidden="true" />
              <span>{formatSpeed(settings.speed)}×</span>
            </Button>

            <Popover
              id={speedPopoverId}
              label="Скорост на речта"
              placement="top"
              width="17.5rem"
            >
              {renderSpeedControls()}
            </Popover>

            {renderKeepAwakeButton("desktop")}

            {renderExportButton(false)}
          </Flex>

          <Flex align="center" gap={1} className={styles.mobileCluster}>
            {renderKeepAwakeButton("mobileDock")}

            <Button
              variant="secondary"
              size="sm"
              shape="pill"
              className={styles.mobileOptionsBtn}
              popoverTarget={mobileSheetId}
              aria-label={`Настройки на звука и експорт (${formatSpeed(settings.speed)}×)`}
              title="Настройки на звука и експорт"
            >
              {controls.isExporting ? (
                <Spinner size="0.9em" />
              ) : (
                <SlidersHorizontal size={15} aria-hidden="true" />
              )}
              <span className={styles.mobileSpeedText}>
                {formatSpeed(settings.speed)}×
              </span>
            </Button>
          </Flex>
        </Flex>
      </div>

      <Popover
        id={mobileSheetId}
        label="Настройки на възпроизвеждането"
        title={sheetTitle}
        titleTooltip={activeStatus ?? undefined}
        placement="sheet"
        showClose
      >
        <div className={styles.sheetSection}>
          <span className={styles.sheetLabel}>Глас</span>
          {renderVoiceSwitch(true)}
        </div>

        <div className={styles.sheetSection}>
          <span className={styles.sheetLabel}>Скорост</span>
          {renderSpeedControls()}
        </div>

        {keepAwake.supported ? (
          <div className={styles.sheetSection}>
            <span className={styles.sheetLabel}>Екран</span>
            {renderKeepAwakeButton("mobileSheet")}
          </div>
        ) : null}

        {renderExportButton(true)}
      </Popover>
    </aside>
  );
}
