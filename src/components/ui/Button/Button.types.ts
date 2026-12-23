import type { ComponentPropsWithRef, ElementType, ReactNode } from "react";

export type ButtonVariant =
  | "primary"
  | "secondary"
  | "subtle"
  | "ghost"
  | "danger"
  | "danger-subtle";
export type ButtonSize = "xs" | "sm" | "md";
export type ButtonShape = "default" | "pill";

type DistributiveOmit<T, K extends PropertyKey> = T extends unknown
  ? Omit<T, K>
  : never;

interface ButtonOwnProps<C extends ElementType = "button"> {
  as?: C;
  variant?: ButtonVariant;
  size?: ButtonSize;
  shape?: ButtonShape;
  iconOnly?: boolean;
  fullWidth?: boolean;
  isLoading?: boolean;
  className?: string;
  children: ReactNode;
}

export type ButtonProps<C extends ElementType = "button"> = ButtonOwnProps<C> &
  DistributiveOmit<ComponentPropsWithRef<C>, keyof ButtonOwnProps<C>>;
