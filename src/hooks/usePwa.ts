import { useCallback, useEffect, useRef, useState } from "react";
import { registerSW } from "virtual:pwa-register";

const UPDATE_CHECK_INTERVAL_MS = 30 * 60 * 1000;

interface BeforeInstallPromptEvent extends Event {
  readonly platforms: string[];
  readonly userChoice: Promise<{
    outcome: "accepted" | "dismissed";
    platform: string;
  }>;
  prompt(): Promise<void>;
}

export interface PwaState {
  needRefresh: boolean;
  updateApp: () => Promise<void>;
  canInstall: boolean;
  promptInstall: () => Promise<void>;
  isOffline: boolean;
}

export function usePwa(): PwaState {
  const [needRefresh, setNeedRefresh] = useState(false);
  const [isOffline, setIsOffline] = useState<boolean>(() => {
    if (typeof navigator === "undefined") {
      return false;
    }
    return !navigator.onLine;
  });
  const [deferredPrompt, setDeferredPrompt] =
    useState<BeforeInstallPromptEvent | null>(null);
  const registrationRef = useRef<ServiceWorkerRegistration | null>(null);
  const lastUpdateCheckRef = useRef<number>(0);

  useEffect(() => {
    lastUpdateCheckRef.current = Date.now();
    registerSW({
      immediate: true,
      onNeedRefresh() {
        setNeedRefresh(true);
      },
      onRegisteredSW(_swUrl, registration) {
        registrationRef.current = registration ?? null;
      },
    });

    const handleVisibilityChange = () => {
      if (document.visibilityState !== "visible") {
        return;
      }
      if (!navigator.onLine) {
        return;
      }
      const registration = registrationRef.current;
      if (!registration) {
        return;
      }
      const now = Date.now();
      if (now - lastUpdateCheckRef.current < UPDATE_CHECK_INTERVAL_MS) {
        return;
      }
      lastUpdateCheckRef.current = now;
      void registration.update().catch(() => {
        // Ignore transient offline or network update check errors
      });
    };

    document.addEventListener("visibilitychange", handleVisibilityChange);
    return () => {
      document.removeEventListener("visibilitychange", handleVisibilityChange);
    };
  }, []);

  useEffect(() => {
    const handleOffline = () => {
      setIsOffline(true);
    };
    const handleOnline = () => {
      setIsOffline(false);
    };

    window.addEventListener("offline", handleOffline);
    window.addEventListener("online", handleOnline);
    return () => {
      window.removeEventListener("offline", handleOffline);
      window.removeEventListener("online", handleOnline);
    };
  }, []);

  useEffect(() => {
    const handleBeforeInstallPrompt = (event: Event) => {
      event.preventDefault();
      setDeferredPrompt(event as BeforeInstallPromptEvent);
    };

    const handleAppInstalled = () => {
      setDeferredPrompt(null);
    };

    window.addEventListener("beforeinstallprompt", handleBeforeInstallPrompt);
    window.addEventListener("appinstalled", handleAppInstalled);

    return () => {
      window.removeEventListener(
        "beforeinstallprompt",
        handleBeforeInstallPrompt,
      );
      window.removeEventListener("appinstalled", handleAppInstalled);
    };
  }, []);

  const updateApp = useCallback(async () => {
    const registration =
      registrationRef.current ??
      ("serviceWorker" in navigator
        ? await navigator.serviceWorker.getRegistration()
        : undefined);
    const waiting = registration?.waiting;
    if (!waiting) {
      window.location.reload();
      return;
    }

    let reloaded = false;
    const handleStateChange = () => {
      if (waiting.state === "activated" || waiting.state === "redundant") {
        reloadOnce();
      }
    };

    const reloadOnce = () => {
      if (reloaded) {
        return;
      }
      reloaded = true;
      navigator.serviceWorker.removeEventListener(
        "controllerchange",
        reloadOnce,
      );
      waiting.removeEventListener("statechange", handleStateChange);
      window.location.reload();
    };

    if (waiting.state === "activated" || waiting.state === "redundant") {
      reloadOnce();
      return;
    }

    navigator.serviceWorker.addEventListener("controllerchange", reloadOnce);
    waiting.addEventListener("statechange", handleStateChange);
    waiting.postMessage({ type: "SKIP_WAITING" });
  }, []);

  const promptInstall = useCallback(async () => {
    if (!deferredPrompt) {
      return;
    }
    const promptEvent = deferredPrompt;
    setDeferredPrompt(null);
    try {
      await promptEvent.prompt();
      await promptEvent.userChoice;
    } catch {
      // Ignore prompt dismissal or cancellation errors
    }
  }, [deferredPrompt]);

  return {
    needRefresh,
    updateApp,
    canInstall: deferredPrompt !== null,
    promptInstall,
    isOffline,
  };
}
