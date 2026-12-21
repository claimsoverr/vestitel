import { useId } from "react";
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
  X,
} from "lucide-react";
import { Spinner } from "@/components/ui";
import { SPEED_PRESETS, type AudioDockProps } from "./AudioDock.types";
import styles from "./AudioDock.module.css";

function formatSpeed(value: number): string {
  if (Number.isInteger(value)) {
    return `${value},0`;
  }
  return String(value).replace(".", ",");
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
  onSettingsChange,
  onExportWav,
  onCancelExport,
  onToggleKeepAwake,
}: AudioDockProps) {
  const speedPopoverId = useId();
  const mobileSheetId = useId();
  const singleVoice = availableVoices.length < 2;

  const progressProps = (() => {
    if (exportState) {
      return {
        active: true,
        value: exportState.current,
        max: Math.max(1, exportState.total),
        label: "Експорт на WAV аудио",
      };
    }
    if (modelPhase === "loading" && modelStatus) {
      if (modelStatus.progress !== undefined) {
        return {
          active: true,
          value: modelStatus.progress,
          max: 1,
          label: modelStatus.message,
        };
      }
      return {
        active: true,
        value: undefined,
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
  })();

  const statusText = (() => {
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
    if (sentenceCount > 0) {
      const label = sentenceCount === 1 ? "изречение" : "изречения";
      return `${sentenceCount} ${label}`;
    }
    return "Готово за слушане";
  })();

  const canStop =
    controls.isSynthesizing ||
    controls.isStreaming ||
    (cursorSentenceIndex !== null && cursorSentenceIndex > 0);

  const currentSpeedIndex = SPEED_PRESETS.indexOf(
    settings.speed as (typeof SPEED_PRESETS)[number],
  );

  const stepSpeed = (delta: -1 | 1) => {
    if (currentSpeedIndex === -1) {
      onSettingsChange({ speed: 1 });
      return;
    }
    const nextIdx = Math.max(
      0,
      Math.min(SPEED_PRESETS.length - 1, currentSpeedIndex + delta),
    );
    onSettingsChange({ speed: SPEED_PRESETS[nextIdx] });
  };

  const renderPrimaryButton = () => {
    if (modelPhase === "loading") {
      const pct =
        modelStatus?.progress !== undefined
          ? ` ${Math.round(modelStatus.progress * 100)}%`
          : "";
      return (
        <button
          type="button"
          className={clsx(styles.primaryBtn, styles.isMuted)}
          disabled
        >
          <Spinner size="1em" />
          <span>Зареждам{pct}</span>
        </button>
      );
    }

    if (modelPhase === "error") {
      return (
        <button
          type="button"
          className={clsx(styles.primaryBtn, styles.isDanger)}
          onClick={onRetryInit}
        >
          <RotateCcw size={16} aria-hidden="true" />
          <span>Опитай отново</span>
        </button>
      );
    }

    if (controls.isStreaming && !controls.isPaused) {
      return (
        <button
          type="button"
          className={styles.primaryBtn}
          onClick={onTogglePlay}
        >
          <Pause size={16} aria-hidden="true" />
          <span>Пауза</span>
        </button>
      );
    }

    if (controls.isPaused) {
      return (
        <button
          type="button"
          className={styles.primaryBtn}
          onClick={onTogglePlay}
        >
          <Play size={16} aria-hidden="true" />
          <span>Продължи</span>
        </button>
      );
    }

    if (controls.isSynthesizing) {
      return (
        <button
          type="button"
          className={styles.primaryBtn}
          onClick={onTogglePlay}
        >
          <Spinner size="1em" />
          <span>Синтезирам…</span>
        </button>
      );
    }

    const label =
      cursorSentenceIndex !== null && cursorSentenceIndex > 0
        ? `От №${cursorSentenceIndex + 1}`
        : "Слушай";

    return (
      <button
        type="button"
        className={styles.primaryBtn}
        disabled={sentenceCount === 0}
        onClick={onTogglePlay}
      >
        <Play size={16} aria-hidden="true" />
        <span>{label}</span>
      </button>
    );
  };

  const renderVoiceSwitch = () => (
    <div className={styles.voiceSwitch} role="group" aria-label="Глас">
      <button
        type="button"
        className={styles.voiceBtn}
        aria-pressed={settings.voice === "woman"}
        disabled={singleVoice}
        onClick={() => {
          onSettingsChange({ voice: "woman" });
        }}
      >
        Жена
      </button>
      <button
        type="button"
        className={styles.voiceBtn}
        aria-pressed={settings.voice === "man"}
        disabled={singleVoice}
        onClick={() => {
          onSettingsChange({ voice: "man" });
        }}
      >
        Мъж
      </button>
    </div>
  );

  const renderSpeedControls = () => (
    <>
      <div className={styles.speedHeader}>
        <button
          type="button"
          className={styles.stepBtn}
          aria-label="По-бавно"
          disabled={currentSpeedIndex === 0}
          onClick={() => {
            stepSpeed(-1);
          }}
        >
          <Minus size={14} aria-hidden="true" />
        </button>
        <span className={styles.speedReadout}>
          {formatSpeed(settings.speed)}×
        </span>
        <button
          type="button"
          className={styles.stepBtn}
          aria-label="По-бързо"
          disabled={currentSpeedIndex === SPEED_PRESETS.length - 1}
          onClick={() => {
            stepSpeed(1);
          }}
        >
          <Plus size={14} aria-hidden="true" />
        </button>
      </div>

      <div
        className={styles.speedGrid}
        role="group"
        aria-label="Стойности за скорост"
      >
        {SPEED_PRESETS.map((preset) => (
          <button
            key={preset}
            type="button"
            className={styles.speedChip}
            aria-pressed={settings.speed === preset}
            onClick={() => {
              onSettingsChange({ speed: preset });
            }}
          >
            {formatSpeed(preset)}×
          </button>
        ))}
      </div>
    </>
  );

  const renderExportButton = (fullLabel: boolean) => {
    if (controls.isExporting) {
      return (
        <button
          type="button"
          className={clsx(
            styles.exportBtn,
            styles.isExporting,
            fullLabel && styles.sheetActionBtn,
          )}
          aria-label="Откажи експорта на WAV"
          title="Откажи експорта"
          onClick={onCancelExport}
        >
          <Spinner size="1em" />
          <span>{fullLabel ? "Откажи експорта" : "Отказ"}</span>
        </button>
      );
    }

    return (
      <button
        type="button"
        className={clsx(styles.exportBtn, fullLabel && styles.sheetActionBtn)}
        disabled={!controls.isReady || sentenceCount === 0}
        aria-label="Изтегли аудио като WAV"
        title="Изтегли аудио като WAV"
        onClick={onExportWav}
      >
        <Download size={15} aria-hidden="true" />
        <span>{fullLabel ? "Изтегли WAV" : "WAV"}</span>
      </button>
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
        <button
          type="button"
          className={styles.mobileAwakeBtn}
          aria-pressed={keepAwake.enabled}
          aria-label={ariaLabel}
          title={title}
          onClick={onToggleKeepAwake}
        >
          <Lightbulb size={16} aria-hidden="true" />
        </button>
      );
    }

    if (variant === "mobileSheet") {
      return (
        <button
          type="button"
          className={styles.sheetToggleBtn}
          aria-pressed={keepAwake.enabled}
          aria-label={ariaLabel}
          title={title}
          onClick={onToggleKeepAwake}
        >
          <span className={styles.sheetToggleLabel}>
            <Lightbulb size={15} aria-hidden="true" />
            <span>Активен екран при слушане</span>
          </span>
          <span className={styles.sheetToggleState}>
            {keepAwake.enabled ? "Вкл." : "Изкл."}
          </span>
        </button>
      );
    }

    return (
      <button
        type="button"
        className={styles.keepAwakeBtn}
        aria-pressed={keepAwake.enabled}
        aria-label={ariaLabel}
        title={title}
        onClick={onToggleKeepAwake}
      >
        <Lightbulb size={14} aria-hidden="true" />
        <span>Екран</span>
      </button>
    );
  };

  return (
    <aside
      className={styles.dockWrapper}
      aria-label="Аудио управление"
    >
      <div className={styles.dock}>
        <div className={styles.razorTrack}>
          {progressProps.active ? (
            <progress
              className={styles.razorProgress}
              value={progressProps.value}
              max={progressProps.max}
              aria-label={progressProps.label}
            />
          ) : (
            <div className={styles.razorIdle} aria-hidden="true" />
          )}
        </div>

        <div className={styles.statusSlot} aria-live="polite">
          <span className={styles.statusText} title={statusText}>
            {statusText}
          </span>
        </div>

        <div className={styles.dockBody}>
          <div className={styles.transport}>
            <button
              type="button"
              className={styles.iconBtn}
              disabled={!controls.canStepBackward}
              aria-label="Предишно изречение"
              title="Предишно изречение (←)"
              onClick={() => {
                onStepSentence(-1);
              }}
            >
              <SkipBack size={16} aria-hidden="true" />
            </button>

            {renderPrimaryButton()}

            <button
              type="button"
              className={styles.iconBtn}
              disabled={!controls.canStepForward}
              aria-label="Следващо изречение"
              title="Следващо изречение (→)"
              onClick={() => {
                onStepSentence(1);
              }}
            >
              <SkipForward size={16} aria-hidden="true" />
            </button>

            <button
              type="button"
              className={clsx(styles.iconBtn, styles.desktopOnly)}
              disabled={!canStop}
              aria-label="Спри и върни в началото"
              title="Спри и върни в началото"
              onClick={onStop}
            >
              <Square size={14} aria-hidden="true" />
            </button>
          </div>

          <div className={styles.settingsCluster}>
            {renderVoiceSwitch()}

            <button
              type="button"
              className={styles.speedBtn}
              popoverTarget={speedPopoverId}
              aria-label={`Скорост на речта: ${formatSpeed(settings.speed)}×`}
              title="Скорост на речта"
            >
              <Gauge size={14} aria-hidden="true" />
              <span className={styles.tabular}>{formatSpeed(settings.speed)}×</span>
            </button>

            <div
              id={speedPopoverId}
              popover="auto"
              className={styles.speedPopover}
              role="region"
              aria-label="Скорост на речта"
            >
              {renderSpeedControls()}
            </div>

            {renderKeepAwakeButton("desktop")}

            {renderExportButton(false)}
          </div>

          <div className={styles.mobileCluster}>
            {renderKeepAwakeButton("mobileDock")}

            <button
              type="button"
              className={styles.mobileOptionsBtn}
              popoverTarget={mobileSheetId}
              aria-label="Настройки на звука и експорт"
              title="Настройки на звука и експорт"
            >
              {controls.isExporting ? (
                <Spinner size="0.9em" />
              ) : (
                <SlidersHorizontal size={14} aria-hidden="true" />
              )}
              <span className={styles.tabular}>{formatSpeed(settings.speed)}×</span>
            </button>
          </div>
        </div>
      </div>

      <div
        id={mobileSheetId}
        popover="auto"
        className={styles.mobileSheet}
        role="region"
        aria-label="Настройки на възпроизвеждането"
      >
        <div className={styles.sheetHeader}>
          <span className={styles.sheetStatus} aria-live="polite" title={statusText}>
            {statusText}
          </span>
          <button
            type="button"
            className={styles.sheetClose}
            popoverTarget={mobileSheetId}
            popoverTargetAction="hide"
            aria-label="Затвори"
          >
            <X size={16} aria-hidden="true" />
          </button>
        </div>

        <div className={styles.sheetSection}>
          <span className={styles.sheetLabel}>Глас</span>
          {renderVoiceSwitch()}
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

        <div className={styles.sheetActions}>
          <button
            type="button"
            className={clsx(styles.exportBtn, styles.sheetActionBtn)}
            disabled={!canStop}
            onClick={onStop}
          >
            <Square size={14} aria-hidden="true" />
            <span>Спри и отначало</span>
          </button>
          {renderExportButton(true)}
        </div>
      </div>
    </aside>
  );
}
