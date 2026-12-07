import type { ReactNode, SelectHTMLAttributes } from "react";
import type { FieldLayout } from "../Field";

export interface SelectOption {
  value: string;
  label: string;
  disabled?: boolean;
}

export interface SelectOptionGroup {
  label: string;
  options: readonly SelectOption[];
}

export interface SelectProps extends SelectHTMLAttributes<HTMLSelectElement> {
  label: string;
  layout?: FieldLayout;
  options?: readonly SelectOption[];
  groups?: readonly SelectOptionGroup[];
  hint?: ReactNode;
  error?: string;
}
