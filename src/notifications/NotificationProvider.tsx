import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { ToastViewport } from "@/components/ui";
import type { ToastItem, ToastTone } from "@/components/ui";
import type {
  NotificationContextValue,
  NotificationProviderProps,
  NotifyOptions,
} from "./types";

const NotificationContext = createContext<NotificationContextValue | null>(
  null,
);

const AUTO_DISMISS_MS = 5000;
const MIN_RESUME_MS = 1000;

interface ToastTimerEntry {
  timerId: number | null;
  remainingMs: number;
  startedAt: number;
}

export function NotificationProvider({ children }: NotificationProviderProps) {
  const [toasts, setToasts] = useState<ToastItem[]>([]);
  const timersRef = useRef<Map<string, ToastTimerEntry>>(new Map());
  const pausedRef = useRef(false);

  const dismiss = useCallback((id: string) => {
    const entry = timersRef.current.get(id);
    if (entry) {
      if (entry.timerId !== null) {
        window.clearTimeout(entry.timerId);
      }
      timersRef.current.delete(id);
    }

    setToasts((prev) => prev.filter((item) => item.id !== id));
  }, []);

  const scheduleTimer = useCallback(
    (id: string, delayMs: number) => {
      const timerId = window.setTimeout(() => {
        dismiss(id);
      }, delayMs);
      timersRef.current.set(id, {
        timerId,
        remainingMs: delayMs,
        startedAt: Date.now(),
      });
    },
    [dismiss],
  );

  const pauseTimers = useCallback(() => {
    pausedRef.current = true;
    const now = Date.now();
    for (const [id, entry] of timersRef.current.entries()) {
      if (entry.timerId !== null) {
        window.clearTimeout(entry.timerId);
        const elapsed = now - entry.startedAt;
        timersRef.current.set(id, {
          timerId: null,
          remainingMs: Math.max(MIN_RESUME_MS, entry.remainingMs - elapsed),
          startedAt: now,
        });
      }
    }
  }, []);

  const resumeTimers = useCallback(() => {
    pausedRef.current = false;
    for (const [id, entry] of timersRef.current.entries()) {
      if (entry.timerId === null) {
        scheduleTimer(id, entry.remainingMs);
      }
    }
  }, [scheduleTimer]);

  useEffect(() => {
    const timers = timersRef.current;
    return () => {
      for (const entry of timers.values()) {
        if (entry.timerId !== null) {
          window.clearTimeout(entry.timerId);
        }
      }
      timers.clear();
    };
  }, []);

  const notify = useCallback(
    (tone: ToastTone, message: string, options?: NotifyOptions): string => {
      const id = `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;

      setToasts((prev) => [
        ...prev,
        { id, tone, message, action: options?.action },
      ]);

      if (tone !== "error" && !options?.action) {
        if (pausedRef.current) {
          timersRef.current.set(id, {
            timerId: null,
            remainingMs: AUTO_DISMISS_MS,
            startedAt: Date.now(),
          });
        } else {
          scheduleTimer(id, AUTO_DISMISS_MS);
        }
      }

      return id;
    },
    [scheduleTimer],
  );

  const notifySuccess = useCallback(
    (message: string, options?: NotifyOptions) => {
      return notify("success", message, options);
    },
    [notify],
  );

  const notifyError = useCallback(
    (message: string, options?: NotifyOptions) => {
      return notify("error", message, options);
    },
    [notify],
  );

  const notifyInfo = useCallback(
    (message: string, options?: NotifyOptions) => {
      return notify("info", message, options);
    },
    [notify],
  );

  const notificationValue = useMemo<NotificationContextValue>(
    () => ({
      notify,
      notifySuccess,
      notifyError,
      notifyInfo,
      dismiss,
    }),
    [notify, notifySuccess, notifyError, notifyInfo, dismiss],
  );

  return (
    <NotificationContext value={notificationValue}>
      {children}
      <ToastViewport
        toasts={toasts}
        onDismiss={dismiss}
        onPauseTimers={pauseTimers}
        onResumeTimers={resumeTimers}
      />
    </NotificationContext>
  );
}

export function useNotifications(): NotificationContextValue {
  const context = useContext(NotificationContext);
  if (!context) {
    throw new Error(
      "useNotifications must be used within a NotificationProvider",
    );
  }
  return context;
}
