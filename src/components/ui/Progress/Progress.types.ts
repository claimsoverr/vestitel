import type { ProgressHTMLAttributes } from "react";

export type ProgressVariant = "default" | "razor";

export interface ProgressProps
  extends Omit<ProgressHTMLAttributes<HTMLProgressElement>, "value" | "max"> {
  value?: number;
  max?: number;
  variant?: ProgressVariant;
}
