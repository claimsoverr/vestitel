import type { ReactNode } from "react";

export type PopoverPlacement = "top" | "bottom-start" | "bottom-end" | "sheet";

export interface PopoverProps {
  id: string;
  label: string;
  title?: ReactNode;
  titleTooltip?: string;
  showClose?: boolean;
  closeLabel?: string;
  placement?: PopoverPlacement;
  mobileSheet?: boolean;
  width?: string;
  className?: string;
  children: ReactNode;
}
