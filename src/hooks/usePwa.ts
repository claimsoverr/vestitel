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
}

export function usePwa(): PwaState {
  const [needRefresh, setNeedRefresh] = useState(false);
  const [deferredPrompt, setDeferredPrompt] =
    useState<BeforeInstallPromptEvent | null>(null);
  const updateSwRef = useRef<((reloadPage?: boolean) => Promise<void>) | null>(
    null,
  );
  const registrationRef = useRef<ServiceWorkerRegistration | null>(null);
  const lastUpdateCheckRef = useRef<number>(0);

  useEffect(() => {
    lastUpdateCheckRef.current = Date.now();
    const updateSw = registerSW({
      immediate: true,
      onNeedRefresh() {
        setNeedRefresh(true);
      },
      onRegisteredSW(_swUrl, registration) {
        registrationRef.current = registration ?? null;
      },
    });
    updateSwRef.current = updateSw;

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
    if (registration?.waiting && updateSwRef.current) {
      await updateSwRef.current(true);
      return;
    }
    window.location.reload();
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
  };
}
