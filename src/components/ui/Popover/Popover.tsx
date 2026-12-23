import type { CSSProperties } from "react";
import { clsx } from "clsx";
import { X } from "lucide-react";
import { Button } from "../Button";
import { Flex } from "../Flex";
import styles from "./Popover.module.css";
import type { PopoverPlacement, PopoverProps } from "./Popover.types";

const PLACEMENT_CLASSES: Record<PopoverPlacement, string> = {
  top: styles.placementTop,
  "bottom-start": styles.placementBottomStart,
  "bottom-end": styles.placementBottomEnd,
  sheet: styles.placementSheet,
};

export function Popover({
  id,
  label,
  title,
  titleTooltip,
  showClose = false,
  closeLabel = "Затвори",
  placement = "bottom-start",
  mobileSheet = false,
  width,
  className,
  children,
}: PopoverProps) {
  const style = width
    ? ({ "--popover-width": width } as CSSProperties)
    : undefined;

  return (
    <div
      id={id}
      popover="auto"
      role="region"
      aria-label={label}
      style={style}
      className={clsx(
        styles.popover,
        PLACEMENT_CLASSES[placement],
        mobileSheet && styles.mobileSheet,
        className,
      )}
    >
      {title || showClose ? (
        <Flex align="start" justify="between" gap={3} className={styles.header}>
          {title ? (
            <span className={styles.title} title={titleTooltip}>
              {title}
            </span>
          ) : (
            <span />
          )}
          {showClose ? (
            <Button
              variant="subtle"
              size="sm"
              shape="pill"
              iconOnly
              popoverTarget={id}
              popoverTargetAction="hide"
              aria-label={closeLabel}
            >
              <X size={16} aria-hidden="true" />
            </Button>
          ) : null}
        </Flex>
      ) : null}
      {children}
    </div>
  );
}
