"use client";

import * as React from "react";
import { AlertCircle, AlertTriangle, CheckCircle2, Info, X } from "lucide-react";
import { cn } from "@/lib/utils";

export type ToastVariant = "success" | "error" | "info" | "warning";

export interface ToastInput {
  title: string;
  description?: string;
  variant?: ToastVariant;
  durationMs?: number;
}

interface ToastItem extends ToastInput {
  id: string;
  variant: ToastVariant;
  durationMs: number;
}

interface ToastContextValue {
  toast: (input: ToastInput) => string;
  dismiss: (id: string) => void;
  clearAll: () => void;
}

const DEFAULT_DURATIONS: Record<ToastVariant, number> = {
  success: 4000,
  info: 4500,
  warning: 5500,
  error: 7000,
};

const MAX_VISIBLE_TOASTS = 4;

const ToastContext = React.createContext<ToastContextValue | null>(null);

const VARIANT_STYLES: Record<
  ToastVariant,
  { container: string; icon: string; Icon: React.ComponentType<{ className?: string }> }
> = {
  success: {
    container: "border-status-sage/25 bg-white text-navy-900",
    icon: "text-status-sage",
    Icon: CheckCircle2,
  },
  error: {
    container: "border-status-crimson/30 bg-white text-navy-900",
    icon: "text-status-crimson",
    Icon: AlertCircle,
  },
  warning: {
    container: "border-status-amber/30 bg-white text-navy-900",
    icon: "text-status-amber",
    Icon: AlertTriangle,
  },
  info: {
    container: "border-ivory-300 bg-white text-navy-900",
    icon: "text-navy-700",
    Icon: Info,
  },
};

function ToastRow({
  item,
  onDismiss,
}: {
  item: ToastItem;
  onDismiss: (id: string) => void;
}) {
  const [paused, setPaused] = React.useState(false);

  React.useEffect(() => {
    if (paused || item.durationMs <= 0) return;
    const timer = window.setTimeout(() => {
      onDismiss(item.id);
    }, item.durationMs);
    return () => window.clearTimeout(timer);
  }, [item.id, item.durationMs, onDismiss, paused]);

  const { container, icon, Icon } = VARIANT_STYLES[item.variant];
  const isUrgent = item.variant === "error";

  return (
    <div
      role={isUrgent ? "alert" : "status"}
      aria-live={isUrgent ? "assertive" : "polite"}
      aria-atomic="true"
      onMouseEnter={() => setPaused(true)}
      onMouseLeave={() => setPaused(false)}
      onFocusCapture={() => setPaused(true)}
      onBlurCapture={() => setPaused(false)}
      className={cn(
        "pointer-events-auto flex w-full items-start gap-3 rounded-xl border p-3.5 shadow-[0_8px_24px_-8px_rgba(11,21,38,0.18)]",
        container
      )}
    >
      <Icon className={cn("mt-0.5 h-4 w-4 shrink-0", icon)} aria-hidden="true" />
      <div className="min-w-0 flex-1">
        <p className="text-xs font-semibold leading-snug text-navy-900">
          {item.title}
        </p>
        {item.description && (
          <p className="mt-0.5 text-xs leading-relaxed text-ink-secondary [overflow-wrap:anywhere]">
            {item.description}
          </p>
        )}
      </div>
      <button
        type="button"
        onClick={() => onDismiss(item.id)}
        aria-label="Dismiss notification"
        className="inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-md text-ink-muted transition-colors cursor-pointer hover:bg-ivory-100 hover:text-navy-900 sm:h-8 sm:w-8"
      >
        <X className="h-3.5 w-3.5" aria-hidden="true" />
      </button>
    </div>
  );
}

export function ToastProvider({ children }: { children: React.ReactNode }) {
  const [items, setItems] = React.useState<ToastItem[]>([]);
  const seqRef = React.useRef(0);

  const dismiss = React.useCallback((id: string) => {
    setItems((prev) => prev.filter((item) => item.id !== id));
  }, []);

  const clearAll = React.useCallback(() => {
    setItems([]);
  }, []);

  const toast = React.useCallback((input: ToastInput): string => {
    seqRef.current += 1;
    const id = `toast-${seqRef.current}`;
    const variant: ToastVariant = input.variant ?? "info";
    const durationMs =
      typeof input.durationMs === "number"
        ? input.durationMs
        : DEFAULT_DURATIONS[variant];

    const next: ToastItem = {
      id,
      title: input.title,
      description: input.description,
      variant,
      durationMs,
    };

    setItems((prev) => {
      const updated = [...prev, next];
      return updated.length > MAX_VISIBLE_TOASTS
        ? updated.slice(updated.length - MAX_VISIBLE_TOASTS)
        : updated;
    });

    return id;
  }, []);

  const value = React.useMemo(
    () => ({ toast, dismiss, clearAll }),
    [toast, dismiss, clearAll]
  );

  return (
    <ToastContext.Provider value={value}>
      {children}
      <div
        role="region"
        aria-label="Notifications"
        className="pointer-events-none fixed inset-x-4 bottom-4 z-[60] flex flex-col gap-2 sm:inset-x-auto sm:bottom-5 sm:right-5 sm:w-[360px]"
      >
        {items.map((item) => (
          <ToastRow key={item.id} item={item} onDismiss={dismiss} />
        ))}
      </div>
    </ToastContext.Provider>
  );
}

export function useToast(): ToastContextValue {
  const ctx = React.useContext(ToastContext);
  if (!ctx) {
    throw new Error("useToast must be used within a ToastProvider.");
  }
  return ctx;
}
