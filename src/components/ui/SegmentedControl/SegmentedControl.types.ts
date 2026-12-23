import type { ReactNode } from "react";

export type SegmentedControlShape = "pill" | "rounded";

export interface SegmentedOption<T extends string> {
  value: T;
  label: ReactNode;
  icon?: ReactNode;
  disabled?: boolean;
  softDisabled?: boolean;
}

export interface SegmentedControlProps<T extends string> {
  value: T;
  options: readonly SegmentedOption<T>[];
  onChange: (value: T) => void;
  "aria-label": string;
  shape?: SegmentedControlShape;
  fullWidth?: boolean;
  disabled?: boolean;
  className?: string;
  optionClassName?: string;
}
