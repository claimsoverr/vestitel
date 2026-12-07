import { clsx } from "clsx";
import styles from "./Progress.module.css";
import type { ProgressProps } from "./Progress.types";

export function Progress({
  value,
  max = 1,
  className,
  ...rest
}: ProgressProps) {
  const safeMax = Number.isFinite(max) && max > 0 ? max : 1;
  const clampedValue =
    value !== undefined && Number.isFinite(value)
      ? Math.max(0, Math.min(value, safeMax))
      : undefined;

  return (
    <progress
      className={clsx(styles.progress, className)}
      max={safeMax}
      {...(clampedValue !== undefined ? { value: clampedValue } : {})}
      {...rest}
    />
  );
}
