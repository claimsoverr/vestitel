import { useEffect, useId, useMemo, useState } from "react";
import { clsx } from "clsx";
import {
  BookOpen,
  Download,
  Monitor,
  Moon,
  Pencil,
  SlidersHorizontal,
  Sun,
} from "lucide-react";
import {
  Button,
  Flex,
  Popover,
  SegmentedControl,
  type SegmentedOption,
} from "@/components/ui";
import type { UiMode } from "@/tts-session";
import styles from "./StudioHeader.module.css";
import type { StudioHeaderProps } from "./StudioHeader.types";

type ThemePreference = "auto" | "light" | "dark";
type ReadingFont = "sans" | "serif";

const THEME_COLOR_LIGHT = "#faf8f4";
const THEME_COLOR_DARK = "#111314";

function getSystemDark(): boolean {
  return window.matchMedia("(prefers-color-scheme: dark)").matches;
}

function resolveEffectiveDark(
  theme: ThemePreference,
  systemDark = getSystemDark(),
): boolean {
  if (theme === "dark") {
    return true;
  }
  if (theme === "light") {
    return false;
  }
  return systemDark;
}

function syncThemeColor(theme: ThemePreference, systemDark?: boolean): void {
  const meta = document.querySelector('meta[name="theme-color"]');
  if (meta) {
    meta.setAttribute(
      "content",
      resolveEffectiveDark(theme, systemDark)
        ? THEME_COLOR_DARK
        : THEME_COLOR_LIGHT,
    );
  }
}

function applyThemeToDom(theme: ThemePreference, systemDark?: boolean): void {
  const meta = document.querySelector('meta[name="color-scheme"]');
  if (meta) {
    meta.setAttribute("content", theme === "auto" ? "light dark" : theme);
  }
  syncThemeColor(theme, systemDark);
}

function applyFontToDom(font: ReadingFont): void {
  if (font === "serif") {
    document.documentElement.dataset.readingFont = "serif";
  } else {
    delete document.documentElement.dataset.readingFont;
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

function persistThemePreference(theme: ThemePreference): void {
  applyThemeToDom(theme);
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

function persistReadingFont(font: ReadingFont): void {
  applyFontToDom(font);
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

const FONT_OPTIONS: readonly SegmentedOption<ReadingFont>[] = [
  {
    value: "sans",
    icon: <span className={styles.sampleSans}>Аа</span>,
    label: "Санс",
  },
  {
    value: "serif",
    icon: <span className={styles.sampleSerif}>Аа</span>,
    label: "Сериф",
  },
];

const THEME_OPTIONS: readonly SegmentedOption<ThemePreference>[] = [
  {
    value: "auto",
    icon: <Monitor size={14} aria-hidden="true" />,
    label: "Авто",
  },
  {
    value: "light",
    icon: <Sun size={14} aria-hidden="true" />,
    label: "Светла",
  },
  {
    value: "dark",
    icon: <Moon size={14} aria-hidden="true" />,
    label: "Тъмна",
  },
];

export function StudioHeader({
  mode,
  canOpenReader,
  onModeChange,
  canInstall = false,
  onInstall,
  isOffline = false,
}: StudioHeaderProps) {
  const appearancePopoverId = useId();
  const [theme, setTheme] = useState<ThemePreference>(readInitialTheme);
  const [systemDark, setSystemDark] = useState<boolean>(getSystemDark);
  const [readingFont, setReadingFont] = useState<ReadingFont>(readInitialFont);

  useEffect(() => {
    const mediaQuery = window.matchMedia("(prefers-color-scheme: dark)");
    const handleSchemeChange = (event: MediaQueryListEvent) => {
      setSystemDark(event.matches);
      if (theme === "auto") {
        syncThemeColor("auto", event.matches);
      }
    };
    mediaQuery.addEventListener("change", handleSchemeChange);
    syncThemeColor(theme, mediaQuery.matches);
    return () => {
      mediaQuery.removeEventListener("change", handleSchemeChange);
    };
  }, [theme]);

  useEffect(() => {
    const handleStorage = (event: StorageEvent) => {
      if (event.key === null || event.key === "color-scheme") {
        const next: ThemePreference =
          event.newValue === "light" || event.newValue === "dark"
            ? event.newValue
            : "auto";
        setTheme(next);
        applyThemeToDom(next);
      }
      if (event.key === null || event.key === "vestitel:reading-font") {
        const nextFont: ReadingFont =
          event.newValue === "serif" ? "serif" : "sans";
        setReadingFont(nextFont);
        applyFontToDom(nextFont);
      }
    };

    window.addEventListener("storage", handleStorage);
    return () => {
      window.removeEventListener("storage", handleStorage);
    };
  }, []);

  const modeOptions = useMemo<readonly SegmentedOption<UiMode>[]>(
    () => [
      {
        value: "edit",
        icon: <Pencil size={14} aria-hidden="true" />,
        label: "Редактор",
      },
      {
        value: "reader",
        icon: <BookOpen size={14} aria-hidden="true" />,
        label: "Четец",
        softDisabled: !canOpenReader && mode !== "reader",
      },
    ],
    [canOpenReader, mode],
  );

  const handleSelectTheme = (nextTheme: ThemePreference) => {
    setTheme(nextTheme);
    persistThemePreference(nextTheme);
  };

  const handleSelectFont = (nextFont: ReadingFont) => {
    setReadingFont(nextFont);
    persistReadingFont(nextFont);
  };

  const themeHint =
    theme === "auto"
      ? `Системна (${systemDark ? "тъмна" : "светла"})`
      : null;

  return (
    <Flex
      as="header"
      align="center"
      justify="between"
      gap={2}
      className={clsx(styles.header, isOffline && styles.isOffline)}
    >
      <Flex align="center" gap={2} className={styles.brand}>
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
            <rect
              x="7"
              y="12"
              width="3"
              height="8"
              rx="1.5"
              fill="var(--color-accent-contrast)"
            />
            <rect
              x="12.5"
              y="8"
              width="3"
              height="16"
              rx="1.5"
              fill="var(--color-accent-contrast)"
            />
            <rect
              x="18"
              y="10"
              width="3"
              height="12"
              rx="1.5"
              fill="var(--color-accent-contrast)"
            />
            <rect
              x="23.5"
              y="13"
              width="2.5"
              height="6"
              rx="1.25"
              fill="var(--color-accent-contrast)"
            />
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
      </Flex>

      <Flex align="center" gap={2} className={styles.controls}>
        <SegmentedControl
          aria-label="Режим на работното пространство"
          value={mode}
          options={modeOptions}
          onChange={onModeChange}
          shape="pill"
          optionClassName={styles.modeOption}
        />

        <Button
          variant="secondary"
          size="sm"
          shape="pill"
          className={styles.appearanceButton}
          popoverTarget={appearancePopoverId}
          aria-label="Настройки на изгледа"
          title="Изглед и тема"
        >
          <SlidersHorizontal size={15} aria-hidden="true" />
          <span className={styles.appearanceLabel}>Изглед</span>
        </Button>

        <Popover
          id={appearancePopoverId}
          label="Настройки на изгледа"
          placement="bottom-end"
          mobileSheet
          width="20rem"
          className={styles.appearancePopover}
        >
          <div className={styles.popoverSection}>
            <span className={styles.popoverHeading}>Шрифт за четене</span>
            <SegmentedControl
              aria-label="Шрифт за четене"
              value={readingFont}
              options={FONT_OPTIONS}
              onChange={handleSelectFont}
              shape="rounded"
              fullWidth
            />
          </div>

          <div className={styles.popoverSection}>
            <Flex align="baseline" justify="between" wrap gap={2}>
              <span className={styles.popoverHeading}>Тема</span>
              {themeHint ? (
                <span className={styles.themeHint}>{themeHint}</span>
              ) : null}
            </Flex>
            <SegmentedControl
              aria-label="Цветова тема"
              value={theme}
              options={THEME_OPTIONS}
              onChange={handleSelectTheme}
              shape="rounded"
              fullWidth
            />
          </div>

          {canInstall && onInstall ? (
            <div className={clsx(styles.popoverSection, styles.popoverDivider)}>
              <span className={styles.popoverHeading}>Приложение</span>
              <Button
                variant="subtle"
                size="sm"
                fullWidth
                popoverTarget={appearancePopoverId}
                popoverTargetAction="hide"
                onClick={onInstall}
              >
                <Download size={14} aria-hidden="true" />
                <span>Инсталирай приложението</span>
              </Button>
            </div>
          ) : null}
        </Popover>
      </Flex>
    </Flex>
  );
}
