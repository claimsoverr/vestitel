import { clsx } from "clsx";
import styles from "./SegmentedControl.module.css";
import type { SegmentedControlProps } from "./SegmentedControl.types";

export function SegmentedControl<T extends string>({
  value,
  options,
  onChange,
  "aria-label": ariaLabel,
  shape = "pill",
  fullWidth = false,
  disabled = false,
  className,
  optionClassName,
}: SegmentedControlProps<T>) {
  return (
    <div
      role="group"
      aria-label={ariaLabel}
      className={clsx(
        styles.track,
        shape === "rounded" && styles.rounded,
        fullWidth && styles.fullWidth,
        className,
      )}
    >
      {options.map((option) => {
        const isSelected = option.value === value;
        const isHardDisabled = disabled || option.disabled;
        return (
          <button
            key={option.value}
            type="button"
            className={clsx(styles.option, optionClassName)}
            aria-pressed={isSelected}
            disabled={isHardDisabled}
            aria-disabled={
              !isHardDisabled && option.softDisabled ? "true" : undefined
            }
            onClick={() => {
              onChange(option.value);
            }}
          >
            {option.icon}
            <span>{option.label}</span>
          </button>
        );
      })}
    </div>
  );
}
