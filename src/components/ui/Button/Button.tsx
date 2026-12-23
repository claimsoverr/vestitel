import type { ComponentPropsWithRef, ElementType } from "react";
import { clsx } from "clsx";
import { Spinner } from "../Spinner";
import styles from "./Button.module.css";
import type { ButtonProps, ButtonSize, ButtonVariant } from "./Button.types";

const VARIANT_CLASSES: Record<Exclude<ButtonVariant, "secondary">, string> = {
  primary: styles.primary,
  subtle: styles.subtle,
  ghost: styles.ghost,
  danger: styles.danger,
  "danger-subtle": styles.dangerSubtle,
};

const SIZE_CLASSES: Record<Exclude<ButtonSize, "md">, string> = {
  xs: styles.xs,
  sm: styles.sm,
};

export function Button<C extends ElementType = "button">({
  as,
  variant = "secondary",
  size = "md",
  shape = "default",
  iconOnly = false,
  fullWidth = false,
  isLoading = false,
  className,
  children,
  ...rest
}: ButtonProps<C>) {
  const Component = (as ?? "button") as ElementType;
  const classes = clsx(
    styles.btn,
    variant !== "secondary" && VARIANT_CLASSES[variant],
    size !== "md" && SIZE_CLASSES[size],
    shape === "pill" && styles.pill,
    iconOnly && styles.iconOnly,
    fullWidth && styles.fullWidth,
    className,
  );

  if (Component === "button") {
    const buttonRest = rest as ComponentPropsWithRef<"button">;
    const { type = "button", disabled, ...otherButtonProps } = buttonRest;

    return (
      <button
        type={type}
        className={classes}
        disabled={disabled || isLoading}
        {...otherButtonProps}
      >
        {isLoading ? <Spinner size="1em" /> : null}
        {children}
      </button>
    );
  }

  return (
    <Component
      className={classes}
      aria-busy={isLoading || undefined}
      {...rest}
    >
      {isLoading ? <Spinner size="1em" /> : null}
      {children}
    </Component>
  );
}
