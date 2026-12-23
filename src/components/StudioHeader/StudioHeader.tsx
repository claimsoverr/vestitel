import { useEffect, useId, useLayoutEffect, useRef, useState } from "react";
import { clsx } from "clsx";
import { BookOpen, Download, Monitor, Moon, Pencil, SlidersHorizontal, Sun } from "lucide-react";
import styles from "./StudioHeader.module.css";
import type { StudioHeaderProps } from "./StudioHeader.types";

type ThemePreference = "auto" | "light" | "dark";
type ReadingFont = "sans" | "serif";

const THEME_COLOR_LIGHT = "#faf8f4";
const THEME_COLOR_DARK = "#111314";

function resolveEffectiveDark(theme: ThemePreference): boolean {
  if (theme === "dark") {
    return true;
  }
  if (theme === "light") {
    return false;
  }
  return window.matchMedia("(prefers-color-scheme: dark)").matches;
}

function syncThemeColor(theme: ThemePreference): void {
  const meta = document.querySelector('meta[name="theme-color"]');
  if (meta) {
    meta.setAttribute(
      "content",
      resolveEffectiveDark(theme) ? THEME_COLOR_DARK : THEME_COLOR_LIGHT,
    );
  }
}

function readInitialTheme(): ThemePreference {
  try {
    const stored = localStorage.getItem("color-scheme");
    if (stored === "light" || stored === "dark") {
      return stored;
    }
  } catch {
    // Ignore storage access errors
  }
  return "auto";
}

function readInitialFont(): ReadingFont {
  try {
    const stored = localStorage.getItem("vestitel:reading-font");
    if (stored === "serif") {
      return "serif";
    }
  } catch {
    // Ignore storage access errors
  }
  return "sans";
}

function applyThemePreference(theme: ThemePreference): void {
  const meta = document.querySelector('meta[name="color-scheme"]');
  if (meta) {
    meta.setAttribute("content", theme === "auto" ? "light dark" : theme);
  }
  syncThemeColor(theme);
  try {
    if (theme === "auto") {
      localStorage.removeItem("color-scheme");
    } else {
      localStorage.setItem("color-scheme", theme);
    }
  } catch {
    // Ignore storage access errors
  }
}

function applyReadingFont(font: ReadingFont): void {
  if (font === "serif") {
    document.documentElement.dataset.readingFont = "serif";
  } else {
    delete document.documentElement.dataset.readingFont;
  }
  try {
    if (font === "serif") {
      localStorage.setItem("vestitel:reading-font", "serif");
    } else {
      localStorage.removeItem("vestitel:reading-font");
    }
  } catch {
    // Ignore storage access errors
  }
}

export function StudioHeader({
  mode,
  canOpenReader,
  onModeChange,
  canInstall = false,
  onInstall,
  isOffline = false,
}: StudioHeaderProps) {
  const appearancePopoverId = useId();
  const popoverRef = useRef<HTMLDivElement | null>(null);
  const headerRef = useRef<HTMLElement | null>(null);
  const [theme, setTheme] = useState<ThemePreference>(readInitialTheme);
  const [readingFont, setReadingFont] = useState<ReadingFont>(readInitialFont);

  useLayoutEffect(() => {
    const el = headerRef.current;
    if (!el) {
      return;
    }

    const syncHeight = () => {
      const height = el.getBoundingClientRect().height;
      document.documentElement.style.setProperty(
        "--studio-header-height",
        `${height}px`,
      );
    };

    syncHeight();

    if (typeof ResizeObserver === "undefined") {
      return;
    }

    const observer = new ResizeObserver(syncHeight);
    observer.observe(el);
    return () => {
      observer.disconnect();
    };
  }, []);

  useEffect(() => {
    const mediaQuery = window.matchMedia("(prefers-color-scheme: dark)");
    const handleSchemeChange = () => {
      if (theme === "auto") {
        syncThemeColor("auto");
      }
    };
    mediaQuery.addEventListener("change", handleSchemeChange);
    syncThemeColor(theme);
    return () => {
      mediaQuery.removeEventListener("change", handleSchemeChange);
    };
  }, [theme]);

  useEffect(() => {
    const handleStorage = (event: StorageEvent) => {
      if (event.key === "color-scheme") {
        const next: ThemePreference =
          event.newValue === "light" || event.newValue === "dark"
            ? event.newValue
            : "auto";
        setTheme(next);
        const meta = document.querySelector('meta[name="color-scheme"]');
        if (meta) {
          meta.setAttribute("content", next === "auto" ? "light dark" : next);
        }
        syncThemeColor(next);
      }
      if (event.key === "vestitel:reading-font") {
        const nextFont: ReadingFont =
          event.newValue === "serif" ? "serif" : "sans";
        setReadingFont(nextFont);
        if (nextFont === "serif") {
          document.documentElement.dataset.readingFont = "serif";
        } else {
          delete document.documentElement.dataset.readingFont;
        }
      }
    };

    window.addEventListener("storage", handleStorage);
    return () => {
      window.removeEventListener("storage", handleStorage);
    };
  }, []);

  const handleSelectTheme = (nextTheme: ThemePreference) => {
    setTheme(nextTheme);
    applyThemePreference(nextTheme);
  };

  const handleSelectFont = (nextFont: ReadingFont) => {
    setReadingFont(nextFont);
    applyReadingFont(nextFont);
  };

  return (
    <header
      ref={headerRef}
      className={clsx(styles.header, isOffline && styles.isOffline)}
    >
      <div className={styles.brand}>
        <span
          className={styles.logoWrap}
          title={isOffline ? "Работите офлайн" : undefined}
        >
          <svg
            className={styles.logo}
            viewBox="0 0 32 32"
            aria-hidden="true"
            width="28"
            height="28"
          >
            <rect width="32" height="32" rx="8" fill="currentColor" />
            <rect x="7" y="12" width="3" height="8" rx="1.5" fill="var(--color-accent-contrast)" />
            <rect x="12.5" y="8" width="3" height="16" rx="1.5" fill="var(--color-accent-contrast)" />
            <rect x="18" y="10" width="3" height="12" rx="1.5" fill="var(--color-accent-contrast)" />
            <rect x="23.5" y="13" width="2.5" height="6" rx="1.25" fill="var(--color-accent-contrast)" />
          </svg>
          {isOffline ? (
            <span
              className={styles.offlineDot}
              role="status"
              aria-label="Работите офлайн"
            />
          ) : null}
        </span>
        <h1 className={styles.title}>Вестител</h1>
      </div>

      <div className={styles.controls}>
        <div
          className={styles.modeSwitch}
          role="group"
          aria-label="Режим на работното пространство"
        >
          <button
            type="button"
            className={styles.modeButton}
            aria-pressed={mode === "edit"}
            onClick={() => {
              onModeChange("edit");
            }}
          >
            <Pencil size={14} aria-hidden="true" />
            <span>Редактор</span>
          </button>
          <button
            type="button"
            className={styles.modeButton}
            aria-pressed={mode === "reader"}
            aria-disabled={!canOpenReader && mode !== "reader" ? "true" : undefined}
            onClick={() => {
              onModeChange("reader");
            }}
          >
            <BookOpen size={14} aria-hidden="true" />
            <span>Четец</span>
          </button>
        </div>

        <button
          type="button"
          className={styles.appearanceButton}
          popoverTarget={appearancePopoverId}
          aria-label="Настройки на изгледа"
          title="Изглед и тема"
        >
          <SlidersHorizontal size={15} aria-hidden="true" />
          <span className={styles.appearanceLabel}>Изглед</span>
        </button>

        <div
          ref={popoverRef}
          id={appearancePopoverId}
          popover="auto"
          className={styles.popover}
          role="region"
          aria-label="Настройки на изгледа"
        >
          <div className={styles.popoverSection}>
            <span className={styles.popoverHeading}>Шрифт за четене</span>
            <div className={styles.segmented} role="group" aria-label="Шрифт за четене">
              <button
                type="button"
                className={styles.segmentBtn}
                aria-pressed={readingFont === "sans"}
                onClick={() => {
                  handleSelectFont("sans");
                }}
              >
                <span className={styles.sampleSans}>Аа</span>
                <span>Санс</span>
              </button>
              <button
                type="button"
                className={styles.segmentBtn}
                aria-pressed={readingFont === "serif"}
                onClick={() => {
                  handleSelectFont("serif");
                }}
              >
                <span className={styles.sampleSerif}>Аа</span>
                <span>Сериф</span>
              </button>
            </div>
          </div>

          <div className={styles.popoverSection}>
            <span className={styles.popoverHeading}>Тема</span>
            <div className={styles.segmented} role="group" aria-label="Цветова тема">
              <button
                type="button"
                className={styles.segmentBtn}
                aria-pressed={theme === "auto"}
                onClick={() => {
                  handleSelectTheme("auto");
                }}
              >
                <Monitor size={14} aria-hidden="true" />
                <span>Авто</span>
              </button>
              <button
                type="button"
                className={styles.segmentBtn}
                aria-pressed={theme === "light"}
                onClick={() => {
                  handleSelectTheme("light");
                }}
              >
                <Sun size={14} aria-hidden="true" />
                <span>Светла</span>
              </button>
              <button
                type="button"
                className={styles.segmentBtn}
                aria-pressed={theme === "dark"}
                onClick={() => {
                  handleSelectTheme("dark");
                }}
              >
                <Moon size={14} aria-hidden="true" />
                <span>Тъмна</span>
              </button>
            </div>
          </div>

          {canInstall && onInstall ? (
            <div className={`${styles.popoverSection} ${styles.popoverDivider}`}>
              <span className={styles.popoverHeading}>Приложение</span>
              <button
                type="button"
                className={styles.installButton}
                onClick={() => {
                  popoverRef.current?.hidePopover();
                  onInstall();
                }}
              >
                <Download size={14} aria-hidden="true" />
                <span>Инсталирай приложението</span>
              </button>
            </div>
          ) : null}
        </div>
      </div>
    </header>
  );
}
