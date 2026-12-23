import type { HTMLAttributes, ReactNode } from "react";

export type AlertVariant = "info" | "success" | "warning" | "danger" | "accent";

export interface AlertProps extends HTMLAttributes<HTMLDivElement> {
  variant?: AlertVariant;
  compact?: boolean;
  icon?: ReactNode;
  action?: ReactNode;
  children: ReactNode;
}
