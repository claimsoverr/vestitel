import type { ProgressHTMLAttributes } from "react";

export interface ProgressProps
  extends Omit<ProgressHTMLAttributes<HTMLProgressElement>, "value" | "max"> {
  value?: number;
  max?: number;
}
