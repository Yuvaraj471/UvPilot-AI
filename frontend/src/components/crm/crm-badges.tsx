"use client";

import * as React from "react";
import * as DialogPrimitive from "@radix-ui/react-dialog";
import { Loader2, X } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import type { LeadStatus } from "@/types/crm";

const LEAD_STATUS_LABEL: Record<LeadStatus, string> = {
  new: "New",
  contacted: "Contacted",
  qualified: "Qualified",
  lost: "Lost",
  converted: "Converted",
};

const LEAD_STATUS_VARIANT: Record<
  LeadStatus,
  "default" | "navySoft" | "orange" | "crimson" | "sage"
> = {
  new: "default",
  contacted: "navySoft",
  qualified: "orange",
  lost: "crimson",
  converted: "sage",
};

export function LeadStatusBadge({ status }: { status: LeadStatus }) {
  return (
    <Badge variant={LEAD_STATUS_VARIANT[status]} className="text-[11px] font-medium">
      {LEAD_STATUS_LABEL[status]}
    </Badge>
  );
}

interface ConfirmDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  title: string;
  description: string;
  confirmLabel: string;
  confirmVariant?: "default" | "accent" | "destructive";
  busy?: boolean;
  error?: string | null;
  onConfirm: () => void | Promise<void>;
}

export function ConfirmDialog({
  open,
  onOpenChange,
  title,
  description,
  confirmLabel,
  confirmVariant = "default",
  busy = false,
  error = null,
  onConfirm,
}: ConfirmDialogProps) {
  return (
    <DialogPrimitive.Root
      open={open}
      onOpenChange={(next) => {
        if (!busy) onOpenChange(next);
      }}
    >
      <DialogPrimitive.Portal>
        <DialogPrimitive.Overlay className="fixed inset-0 z-50 bg-navy-950/45 backdrop-blur-[2px]" />
        <DialogPrimitive.Content className="fixed top-1/2 left-1/2 z-50 max-h-[90dvh] w-[calc(100%-1.5rem)] max-w-md -translate-x-1/2 -translate-y-1/2 overflow-y-auto rounded-2xl border border-ivory-200 bg-white p-4 shadow-2xl focus:outline-none sm:w-[calc(100%-2rem)] sm:p-6">
          <div className="flex items-start justify-between gap-3 sm:gap-4">
            <DialogPrimitive.Title className="min-w-0 break-words text-base font-semibold text-navy-900">
              {title}
            </DialogPrimitive.Title>
            <DialogPrimitive.Close
              disabled={busy}
              aria-label="Close dialog"
              className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-ivory-200 text-ink-muted hover:bg-ivory-50 cursor-pointer disabled:opacity-50"
            >
              <X className="h-4 w-4" />
            </DialogPrimitive.Close>
          </div>

          <DialogPrimitive.Description className="mt-2 [overflow-wrap:anywhere] text-sm leading-relaxed text-ink-secondary">
            {description}
          </DialogPrimitive.Description>

          {error && (
            <div
              role="alert"
              className="mt-4 [overflow-wrap:anywhere] rounded-lg border border-status-crimson/25 bg-status-crimson-soft p-3 text-xs text-status-crimson"
            >
              {error}
            </div>
          )}

          <div className="mt-6 flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
            <Button
              type="button"
              variant="outline"
              size="default"
              disabled={busy}
              onClick={() => onOpenChange(false)}
              className="w-full sm:w-auto"
            >
              Cancel
            </Button>
            <Button
              type="button"
              variant={confirmVariant === "destructive" ? "default" : confirmVariant}
              size="default"
              disabled={busy}
              onClick={() => void onConfirm()}
              className={
                confirmVariant === "destructive"
                  ? "w-full bg-status-crimson text-white hover:bg-[#862423] sm:w-auto"
                  : "w-full sm:w-auto"
              }
            >
              {busy ? (
                <>
                  <Loader2 className="h-4 w-4 animate-spin" />
                  Working...
                </>
              ) : (
                confirmLabel
              )}
            </Button>
          </div>
        </DialogPrimitive.Content>
      </DialogPrimitive.Portal>
    </DialogPrimitive.Root>
  );
}
