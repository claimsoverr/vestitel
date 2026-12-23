import type { ReactNode } from "react";
import type { ToastAction, ToastTone } from "@/components/ui";

export interface NotifyOptions {
  action?: ToastAction;
}

export interface NotificationContextValue {
  notify: (tone: ToastTone, message: string, options?: NotifyOptions) => string;
  notifySuccess: (message: string, options?: NotifyOptions) => string;
  notifyError: (message: string, options?: NotifyOptions) => string;
  notifyInfo: (message: string, options?: NotifyOptions) => string;
  dismiss: (id: string) => void;
}

export interface NotificationProviderProps {
  children: ReactNode;
}
