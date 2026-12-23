import { useEffect, useRef, useState } from "react";
import { flushSync } from "react-dom";
import { RefreshCw } from "lucide-react";
import { AudioDock, SPEED_PRESETS } from "@/components/AudioDock";
import { StudioHeader } from "@/components/StudioHeader";
import { TextWorkspace } from "@/components/TextWorkspace";
import { usePwa } from "@/hooks/usePwa";
import { useTtsSession } from "@/hooks/useTtsSession";
import { useNotifications } from "@/notifications";
import type { UiMode } from "@/tts-session";
import styles from "./App.module.css";

function transitionMode(action: () => void, afterFocus: () => void): void {
  const prefersReducedMotion = window.matchMedia(
    "(prefers-reduced-motion: reduce)",
  ).matches;
  const startTransition = document.startViewTransition?.bind(document);

  if (!startTransition || prefersReducedMotion) {
    flushSync(action);
    requestAnimationFrame(afterFocus);
    return;
  }

  const transition = startTransition(() => {
    flushSync(action);
  });
  void transition.finished.finally(afterFocus);
}

export function App() {
  const { snapshot, session } = useTtsSession();
  const { needRefresh, updateApp, canInstall, promptInstall, isOffline } =
    usePwa();
  const { notifyError, notifyInfo, notifySuccess } = useNotifications();
  const textareaRef = useRef<HTMLTextAreaElement | null>(null);
  const readerRegionRef = useRef<HTMLDivElement | null>(null);
  const lastErrorIdRef = useRef<number | null>(null);
  const hasNotifiedOfflineRef = useRef(false);
  const [isUpdating, setIsUpdating] = useState(false);

  useEffect(() => {
    if (!isOffline) {
      hasNotifiedOfflineRef.current = false;
      return;
    }
    if (hasNotifiedOfflineRef.current) {
      return;
    }
    hasNotifiedOfflineRef.current = true;
    notifyInfo("Няма интернет връзка — работите офлайн.");
  }, [isOffline, notifyInfo]);

  const handleUpdateApp = () => {
    if (isUpdating) {
      return;
    }
    setIsUpdating(true);
    void updateApp().catch(() => {
      setIsUpdating(false);
    });
  };

  useEffect(() => {
    const errorEvent = snapshot.errorEvent;
    if (!errorEvent || errorEvent.id === lastErrorIdRef.current) {
      return;
    }
    lastErrorIdRef.current = errorEvent.id;

    if (errorEvent.kind === "model-load") {
      notifyError(errorEvent.message, {
        action: {
          label: "Опитай отново",
          onClick: () => {
            session.retryInit();
          },
        },
      });
      return;
    }

    notifyError(errorEvent.message);
    if (errorEvent.kind === "validation" && snapshot.mode === "edit") {
      textareaRef.current?.focus();
    }
  }, [snapshot.errorEvent, snapshot.mode, notifyError, session]);

  const handleModeChange = (nextMode: UiMode) => {
    if (nextMode === snapshot.mode) {
      return;
    }

    if (nextMode === "reader" && snapshot.document.sentences.length === 0) {
      session.setMode("reader");
      return;
    }

    transitionMode(
      () => {
        session.setMode(nextMode);
      },
      () => {
        if (nextMode === "edit") {
          textareaRef.current?.focus();
        } else {
          readerRegionRef.current?.focus({ preventScroll: true });
        }
      },
    );
  };

  const handleEditSentence = (index: number) => {
    transitionMode(
      () => {
        session.editSentence(index);
      },
      () => {
        textareaRef.current?.focus();
      },
    );
  };

  const handleClearWithUndo = (previousText: string) => {
    session.setText("");
    textareaRef.current?.focus();
    notifyInfo("Текстът е изчистен.", {
      action: {
        label: "Върни",
        onClick: () => {
          session.setText(previousText);
          requestAnimationFrame(() => {
            textareaRef.current?.focus();
          });
        },
      },
    });
  };

  const handleSpeedStep = (delta: -1 | 1) => {
    const idx = SPEED_PRESETS.indexOf(
      snapshot.settings.speed as (typeof SPEED_PRESETS)[number],
    );
    const currentIdx = idx === -1 ? 2 : idx;
    const nextIdx = Math.max(
      0,
      Math.min(SPEED_PRESETS.length - 1, currentIdx + delta),
    );
    session.updateSettings({ speed: SPEED_PRESETS[nextIdx] });
  };

  const handleExportWav = async () => {
    const result = await session.exportWav();
    if (!result) {
      return;
    }

    const url = URL.createObjectURL(result.blob);
    const anchor = document.createElement("a");
    anchor.href = url;
    anchor.download = result.filename;
    document.body.append(anchor);
    anchor.click();
    anchor.remove();
    window.setTimeout(() => {
      URL.revokeObjectURL(url);
    }, 1000);

    notifySuccess("WAV аудиото е изтеглено.");
  };

  return (
    <div className={styles.page}>
      <StudioHeader
        mode={snapshot.mode}
        canOpenReader={snapshot.document.sentences.length > 0}
        onModeChange={handleModeChange}
        canInstall={canInstall}
        onInstall={() => {
          void promptInstall();
        }}
        isOffline={isOffline}
      />

      {needRefresh ? (
        <div className={styles.updateBanner} role="status" aria-live="polite">
          <span className={styles.updateText}>
            <RefreshCw size={14} aria-hidden="true" />
            <span>Налична е нова версия.</span>
          </span>
          <button
            type="button"
            className={styles.updateButton}
            disabled={isUpdating}
            onClick={handleUpdateApp}
          >
            {isUpdating ? "Обновяване…" : "Обнови"}
          </button>
        </div>
      ) : null}

      <main className={styles.mainContent}>
        <TextWorkspace
          mode={snapshot.mode}
          text={snapshot.text}
          document={snapshot.document}
          speed={snapshot.settings.speed}
          activeSentence={snapshot.activeSentence}
          cursorSentenceIndex={snapshot.cursorSentenceIndex}
          pendingEditorSelection={snapshot.pendingEditorSelection}
          isPaused={snapshot.controls.isPaused}
          textareaRef={textareaRef}
          readerRegionRef={readerRegionRef}
          onTextChange={(nextText) => {
            session.setText(nextText);
          }}
          onClearWithUndo={handleClearWithUndo}
          onClearBookmark={() => {
            session.clearResumeBookmark();
          }}
          onClipboardError={(message) => {
            notifyError(message);
          }}
          onSynthesize={() => {
            session.synthesize();
          }}
          onTogglePlay={() => {
            session.togglePlay();
          }}
          onStepSentence={(delta) => {
            session.stepSentence(delta);
          }}
          onSpeedStep={handleSpeedStep}
          onSelectSentence={(index) => {
            session.selectSentence(index);
          }}
          onEditSentence={handleEditSentence}
        />
      </main>

      <AudioDock
        modelPhase={snapshot.modelPhase}
        modelStatus={snapshot.modelStatus}
        controls={snapshot.controls}
        keepAwake={snapshot.keepAwake}
        settings={snapshot.settings}
        availableVoices={snapshot.availableVoices}
        run={snapshot.run}
        exportState={snapshot.exportState}
        sentenceCount={snapshot.document.sentences.length}
        cursorSentenceIndex={snapshot.cursorSentenceIndex}
        onTogglePlay={() => {
          session.togglePlay();
        }}
        onRetryInit={() => {
          session.retryInit();
        }}
        onStop={() => {
          session.stop();
        }}
        onStepSentence={(delta) => {
          session.stepSentence(delta);
        }}
        onSettingsChange={(partial) => {
          session.updateSettings(partial);
        }}
        onExportWav={() => {
          void handleExportWav();
        }}
        onCancelExport={() => {
          session.cancelExport();
        }}
        onToggleKeepAwake={() => {
          session.toggleKeepAwake();
        }}
      />
    </div>
  );
}

export default App;
