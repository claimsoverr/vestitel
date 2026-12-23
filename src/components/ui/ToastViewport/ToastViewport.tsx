import { type FocusEvent, useEffect, useRef } from "react";
import { clsx } from "clsx";
import { CheckCircle2, Info, X, XCircle } from "lucide-react";
import { Button } from "../Button";
import { Flex } from "../Flex";
import styles from "./ToastViewport.module.css";
import type { ToastTone, ToastViewportProps } from "./ToastViewport.types";

const TONE_CLASSES: Record<ToastTone, string> = {
  info: styles.info,
  success: styles.success,
  error: styles.error,
};

const TONE_LABELS: Record<ToastTone, string> = {
  info: "Информация",
  success: "Успех",
  error: "Грешка",
};

function hasAriaNotify(): boolean {
  if (typeof document === "undefined") {
    return false;
  }
  const docWithNotify = document as Document & {
    ariaNotify?: (message: string) => void;
  };
  return typeof docWithNotify.ariaNotify === "function";
}

function ToastToneIcon({ tone }: { tone: ToastTone }) {
  const iconProps = {
    "aria-hidden": true as const,
    size: 18,
    className: styles.icon,
  };

  switch (tone) {
    case "success": {
      return <CheckCircle2 {...iconProps} />;
    }
    case "error": {
      return <XCircle {...iconProps} />;
    }
    case "info": {
      return <Info {...iconProps} />;
    }
  }
}

export function ToastViewport({
  toasts,
  onDismiss,
  onPauseTimers,
  onResumeTimers,
  regionLabel = "Известия",
  dismissLabel = "Затвори известието",
  srAnnouncementLabel = "Съобщения за екранни четци",
}: ToastViewportProps) {
  const regionRef = useRef<HTMLDivElement>(null);
  const closeButtonRefs = useRef<Map<string, HTMLButtonElement>>(new Map());
  const previousFocusRef = useRef<HTMLElement | null>(null);
  const lastPromotedIdRef = useRef<string | undefined>(undefined);
  const isHoveredRef = useRef(false);
  const isFocusedRef = useRef(false);
  const supportsAriaNotify = hasAriaNotify();
  const latestToast = toasts[toasts.length - 1];
  const announcement = latestToast
    ? latestToast.action
      ? `${latestToast.message} Има налични действия.`
      : latestToast.message
    : "";

  useEffect(() => {
    const el = regionRef.current;
    if (!el || typeof el.showPopover !== "function") {
      return;
    }

    try {
      if (toasts.length > 0) {
        const isOpen = el.matches(":popover-open");
        const isNewToast = latestToast?.id !== lastPromotedIdRef.current;
        if (!isOpen || isNewToast) {
          if (isOpen) {
            el.hidePopover();
          }
          el.showPopover();
        }
        lastPromotedIdRef.current = latestToast?.id;
      } else {
        lastPromotedIdRef.current = undefined;
        isHoveredRef.current = false;
        isFocusedRef.current = false;
        if (el.matches(":popover-open")) {
          el.hidePopover();
        }
      }
    } catch {
      // Ignore popover state transitions when DOM is detaching
    }
  }, [toasts.length, latestToast?.id]);

  useEffect(() => {
    if (!announcement || !supportsAriaNotify) {
      return;
    }

    const docWithNotify = document as Document & {
      ariaNotify?: (message: string) => void;
    };
    docWithNotify.ariaNotify?.(announcement);
  }, [latestToast?.id, announcement, supportsAriaNotify]);

  const handleRegionFocusCapture = (event: FocusEvent<HTMLDivElement>) => {
    const region = regionRef.current;
    const related = event.relatedTarget;
    if (
      region &&
      related instanceof HTMLElement &&
      !region.contains(related)
    ) {
      previousFocusRef.current = related;
    }
    isFocusedRef.current = true;
    onPauseTimers?.();
  };

  const handleRegionBlurCapture = (event: FocusEvent<HTMLDivElement>) => {
    const region = regionRef.current;
    const nextTarget = event.relatedTarget;
    if (region && nextTarget instanceof Node && region.contains(nextTarget)) {
      return;
    }
    isFocusedRef.current = false;
    if (!isHoveredRef.current) {
      onResumeTimers?.();
    }
  };

  const handleMouseEnter = () => {
    isHoveredRef.current = true;
    onPauseTimers?.();
  };

  const handleMouseLeave = () => {
    isHoveredRef.current = false;
    if (!isFocusedRef.current) {
      onResumeTimers?.();
    }
  };

  const handleManualDismiss = (id: string, index: number) => {
    const remaining = toasts.filter((item) => item.id !== id);
    onDismiss(id);

    requestAnimationFrame(() => {
      if (remaining.length > 0) {
        const nextToast =
          remaining[Math.min(index, remaining.length - 1)] ?? remaining[0];
        const nextButton = closeButtonRefs.current.get(nextToast.id);
        if (nextButton) {
          nextButton.focus();
        }
        return;
      }

      const priorFocus = previousFocusRef.current;
      previousFocusRef.current = null;
      if (priorFocus && priorFocus.isConnected) {
        priorFocus.focus();
      }
    });
  };

  return (
    <>
      {!supportsAriaNotify ? (
        <>
          <p className="visually-hidden">{srAnnouncementLabel}</p>
          <div
            className="visually-hidden"
            aria-live={latestToast?.tone === "error" ? "assertive" : "polite"}
          >
            {announcement}
          </div>
        </>
      ) : null}

      <div
        ref={regionRef}
        popover="manual"
        role="region"
        aria-label={regionLabel}
        className={styles.region}
        onFocusCapture={handleRegionFocusCapture}
        onBlurCapture={handleRegionBlurCapture}
        onMouseEnter={handleMouseEnter}
        onMouseLeave={handleMouseLeave}
      >
        {toasts.map((item, index) => (
          <Flex
            key={item.id}
            id={`toast-${item.id}`}
            align="center"
            justify="between"
            gap={3}
            className={clsx(styles.toast, TONE_CLASSES[item.tone])}
          >
            <Flex align="center" wrap gap={2} className={styles.body}>
              <Flex align="start" gap={2} className={styles.content}>
                <ToastToneIcon tone={item.tone} />
                <span className="visually-hidden">
                  {TONE_LABELS[item.tone]}:{" "}
                </span>
                <span className={styles.message}>{item.message}</span>
              </Flex>

              {item.action ? (
                <Button
                  variant="secondary"
                  size="sm"
                  onClick={() => {
                    item.action?.onClick();
                    onDismiss(item.id);
                  }}
                >
                  {item.action.label}
                </Button>
              ) : null}
            </Flex>

            <Button
              ref={(node) => {
                if (node) {
                  closeButtonRefs.current.set(item.id, node);
                } else {
                  closeButtonRefs.current.delete(item.id);
                }
              }}
              variant="ghost"
              size="sm"
              iconOnly
              className={styles.close}
              aria-label={dismissLabel}
              onClick={() => {
                handleManualDismiss(item.id, index);
              }}
            >
              <X aria-hidden="true" size={16} />
            </Button>
          </Flex>
        ))}
      </div>
    </>
  );
}
