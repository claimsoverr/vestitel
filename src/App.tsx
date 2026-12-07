import { useEffect, useRef } from "react";
import { PlaybackControls } from "@/components/PlaybackControls";
import { PlaybackStatus } from "@/components/PlaybackStatus";
import { TextWorkspace } from "@/components/TextWorkspace";
import { Progress } from "@/components/ui";
import { WorkspaceSkeleton } from "@/components/WorkspaceSkeleton";
import { useTtsSession } from "@/hooks/useTtsSession";
import { useNotifications } from "@/notifications";
import styles from "./App.module.css";

export function App() {
  const { snapshot, session } = useTtsSession();
  const { notifyError } = useNotifications();
  const textareaRef = useRef<HTMLTextAreaElement | null>(null);
  const lastErrorIdRef = useRef<number | null>(null);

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

  return (
    <main className={styles.page}>
      <header className={styles.header}>
        <div className={styles.headerTop}>
          <h1 className={styles.title}>Вестител</h1>
          {snapshot.modelStatus ? (
            <span className={styles.modelStatus}>
              {snapshot.modelStatus.message}
            </span>
          ) : null}
        </div>
        {snapshot.modelStatus ? (
          <Progress
            value={snapshot.modelStatus.progress}
            max={1}
            aria-label={snapshot.modelStatus.message}
          />
        ) : null}
      </header>

      {snapshot.modelPhase === "loading" ? <WorkspaceSkeleton /> : null}

      {snapshot.modelPhase === "ready" ? (
        <div className={styles.workspace}>
          <TextWorkspace
            mode={snapshot.mode}
            text={snapshot.text}
            document={snapshot.document}
            activeSentence={snapshot.activeSentence}
            textareaRef={textareaRef}
            onTextChange={(nextText) => session.setText(nextText)}
            onModeChange={(nextMode) => {
              session.setMode(nextMode);
            }}
            onSynthesize={() => {
              session.synthesize();
            }}
            onSelectSentence={(index) => {
              session.selectSentence(index);
            }}
          />

          <PlaybackControls
            controls={snapshot.controls}
            settings={snapshot.settings}
            availableVoices={snapshot.availableVoices}
            onSynthesize={() => {
              session.synthesize();
            }}
            onTogglePause={() => {
              session.togglePause();
            }}
            onStop={() => {
              session.stop();
            }}
            onSettingsChange={(partial) => {
              session.updateSettings(partial);
            }}
          />

          <PlaybackStatus run={snapshot.run} />
        </div>
      ) : null}
    </main>
  );
}

export default App;
