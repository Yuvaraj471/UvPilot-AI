"use client";

import * as React from "react";
import * as DialogPrimitive from "@radix-ui/react-dialog";
import { AlertTriangle, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";

interface ConfirmDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  title: string;
  description: string;
  confirmLabel?: string;
  cancelLabel?: string;
  variant?: "default" | "destructive";
  loading?: boolean;
  onConfirm: () => void | Promise<void>;
  children?: React.ReactNode;
}

export function ConfirmDialog({
  open,
  onOpenChange,
  title,
  description,
  confirmLabel = "Confirm",
  cancelLabel = "Cancel",
  variant = "default",
  loading = false,
  onConfirm,
  children,
}: ConfirmDialogProps) {
  const isDestructive = variant === "destructive";

  return (
    <DialogPrimitive.Root open={open} onOpenChange={onOpenChange}>
      <DialogPrimitive.Portal>
        <DialogPrimitive.Overlay className="fixed inset-0 z-50 bg-navy-950/45 backdrop-blur-[2px]" />
        <DialogPrimitive.Content
          onEscapeKeyDown={(e) => {
            if (loading) e.preventDefault();
          }}
          onPointerDownOutside={(e) => {
            if (loading) e.preventDefault();
          }}
          className={cn(
            "fixed left-1/2 top-1/2 z-50 max-h-[90dvh] w-[calc(100%-2rem)] max-w-md -translate-x-1/2 -translate-y-1/2 overflow-y-auto rounded-xl border border-ivory-200 bg-white p-5 shadow-2xl focus:outline-none sm:p-6"
          )}
        >
          <div className="flex items-start gap-3">
            {isDestructive && (
              <span className="mt-0.5 inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border border-status-crimson/20 bg-status-crimson-soft text-status-crimson">
                <AlertTriangle className="h-4 w-4" aria-hidden="true" />
              </span>
            )}
            <div className="min-w-0 flex-1 pr-6">
              <DialogPrimitive.Title className="font-serif text-lg font-medium leading-snug text-navy-900">
                {title}
              </DialogPrimitive.Title>
              <DialogPrimitive.Description className="mt-1.5 text-sm leading-relaxed text-ink-secondary">
                {description}
              </DialogPrimitive.Description>
            </div>
          </div>

          {children && <div className="mt-4">{children}</div>}

          <div className="mt-6 flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
            <Button
              type="button"
              variant="outline"
              disabled={loading}
              onClick={() => onOpenChange(false)}
              className="min-h-11 sm:min-h-10"
            >
              {cancelLabel}
            </Button>
            <Button
              type="button"
              variant={isDestructive ? "accent" : "default"}
              disabled={loading}
              onClick={() => void onConfirm()}
              className={cn(
                "min-h-11 sm:min-h-10",
                isDestructive &&
                  "bg-status-crimson text-white shadow-none hover:bg-[#842422]"
              )}
            >
              {loading ? "Working..." : confirmLabel}
            </Button>
          </div>

          <DialogPrimitive.Close
            disabled={loading}
            aria-label="Close dialog"
            className="absolute right-3 top-3 inline-flex h-11 w-11 items-center justify-center rounded-lg text-ink-muted transition-colors cursor-pointer hover:bg-ivory-100 hover:text-navy-900 disabled:pointer-events-none disabled:opacity-50 sm:right-4 sm:top-4 sm:h-9 sm:w-9"
          >
            <X className="h-4 w-4" />
          </DialogPrimitive.Close>
        </DialogPrimitive.Content>
      </DialogPrimitive.Portal>
    </DialogPrimitive.Root>
  );
}
