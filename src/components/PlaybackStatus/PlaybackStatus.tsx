import { Card, Progress } from "@/components/ui";
import styles from "./PlaybackStatus.module.css";
import type { PlaybackStatusProps } from "./PlaybackStatus.types";

export function PlaybackStatus({ run }: PlaybackStatusProps) {
  if (!run) {
    return null;
  }

  const hasDeterminateProgress =
    run.current !== undefined && run.total !== undefined;
  const showProgress = run.indeterminate || hasDeterminateProgress;

  return (
    <Card className={styles.card}>
      <div className={styles.header}>
        <span className={styles.status}>{run.message}</span>
      </div>
      {showProgress ? (
        hasDeterminateProgress ? (
          <Progress
            value={run.current}
            max={Math.max(1, run.total ?? 1)}
            aria-label={run.message}
          />
        ) : (
          <Progress aria-label={run.message} />
        )
      ) : null}
    </Card>
  );
}
