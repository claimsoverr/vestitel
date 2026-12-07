import type { ReactNode } from "react";

export type FieldLayout = "stack" | "inline";

export interface FieldControlProps {
  id: string;
  required?: boolean;
  "aria-invalid"?: "true";
  "aria-describedby"?: string;
}

export interface FieldProps {
  label: string;
  layout?: FieldLayout;
  hint?: ReactNode;
  error?: string;
  id?: string;
  required?: boolean;
  className?: string;
  children: ReactNode | ((controlProps: FieldControlProps) => ReactNode);
}
