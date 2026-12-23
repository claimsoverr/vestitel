import { clsx } from "clsx";
import {
  AlertTriangle,
  CheckCircle2,
  Info,
  XCircle,
} from "lucide-react";
import { Flex } from "../Flex";
import styles from "./Alert.module.css";
import type { AlertProps, AlertVariant } from "./Alert.types";

const VARIANT_CLASSES: Record<Exclude<AlertVariant, "info">, string> = {
  success: styles.success,
  warning: styles.warning,
  danger: styles.danger,
  accent: styles.accent,
};

function DefaultAlertIcon({ variant }: { variant: AlertVariant }) {
  const iconProps = {
    "aria-hidden": true as const,
    size: 18,
    className: styles.icon,
  };

  switch (variant) {
    case "success": {
      return <CheckCircle2 {...iconProps} />;
    }
    case "warning": {
      return <AlertTriangle {...iconProps} />;
    }
    case "danger": {
      return <XCircle {...iconProps} />;
    }
    case "info":
    case "accent": {
      return <Info {...iconProps} />;
    }
  }
}

export function Alert({
  variant = "info",
  compact = false,
  icon,
  action,
  className,
  children,
  ...rest
}: AlertProps) {
  return (
    <Flex
      role={variant === "danger" ? "alert" : "status"}
      align={compact ? "center" : "start"}
      justify="between"
      wrap
      gap={compact ? 2 : 3}
      className={clsx(
        styles.alert,
        variant !== "info" && VARIANT_CLASSES[variant],
        compact && styles.compact,
        className,
      )}
      {...rest}
    >
      <Flex
        align={compact ? "center" : "start"}
        gap={compact ? 2 : 3}
        className={styles.body}
      >
        <span className={styles.iconWrap} aria-hidden="true">
          {icon ?? <DefaultAlertIcon variant={variant} />}
        </span>
        <div className={styles.content}>{children}</div>
      </Flex>
      {action ? <div className={styles.action}>{action}</div> : null}
    </Flex>
  );
}
