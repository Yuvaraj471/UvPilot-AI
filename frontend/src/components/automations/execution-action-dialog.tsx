"use client";

import * as React from "react";
import * as DialogPrimitive from "@radix-ui/react-dialog";
import { Info, Loader2, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  EXECUTION_ACTION_REASON_MAX,
  validateOptionalActionReason,
} from "@/lib/automation-helpers";

interface ExecutionActionDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  title: string;
  description: string;
  guidance?: string | null;
  guidanceTone?: "info" | "warning";
  reasonLabel: string;
  reasonPlaceholder: string;
  confirmLabel: string;
  confirmBusyLabel: string;
  confirmVariant?: "default" | "destructive";
  busy?: boolean;
  error?: string | null;
  onConfirm: (reason: string | null) => void | Promise<void>;
}

export function ExecutionActionDialog({
  open,
  onOpenChange,
  title,
  description,
  guidance = null,
  guidanceTone = "info",
  reasonLabel,
  reasonPlaceholder,
  confirmLabel,
  confirmBusyLabel,
  confirmVariant = "default",
  busy = false,
  error = null,
  onConfirm,
}: ExecutionActionDialogProps) {
  const [reason, setReason] = React.useState("");
  const [validationError, setValidationError] = React.useState<string | null>(
    null
  );
  const inputId = React.useId();
  const errorId = React.useId();
  const hintId = React.useId();

  React.useEffect(() => {
    if (open) {
      setReason("");
      setValidationError(null);
    }
  }, [open]);

  const trimmedLength = reason.trim().length;

  function handleSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (busy) return;
    const result = validateOptionalActionReason(reason);
    if (!result.ok) {
      setValidationError(result.error);
      return;
    }
    setValidationError(null);
    void onConfirm(result.value);
  }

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
          <div className="flex items-start justify-between gap-3">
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

          <DialogPrimitive.Description className="mt-2 text-sm leading-relaxed text-ink-secondary">
            {description}
          </DialogPrimitive.Description>

          {guidance && (
            <div
              className={
                guidanceTone === "warning"
                  ? "mt-3 flex items-start gap-2 rounded-lg border border-accent-orange-border bg-accent-orange-soft/60 p-3 text-xs leading-relaxed text-navy-900"
                  : "mt-3 flex items-start gap-2 rounded-lg border border-ivory-300 bg-ivory-50 p-3 text-xs leading-relaxed text-ink-secondary"
              }
            >
              <Info
                className={
                  guidanceTone === "warning"
                    ? "mt-0.5 h-4 w-4 shrink-0 text-accent-orange"
                    : "mt-0.5 h-4 w-4 shrink-0 text-navy-700"
                }
              />
              <span>{guidance}</span>
            </div>
          )}

          <form onSubmit={handleSubmit} noValidate className="mt-4 space-y-4">
            {error && (
              <div
                role="alert"
                className="rounded-lg border border-status-crimson/25 bg-status-crimson-soft p-3 text-xs text-status-crimson [overflow-wrap:anywhere]"
              >
                {error}
              </div>
            )}

            <div className="space-y-1.5">
              <div className="flex items-center justify-between gap-2">
                <label
                  htmlFor={inputId}
                  className="block text-xs font-medium text-navy-900"
                >
                  {reasonLabel}{" "}
                  <span className="font-normal text-ink-muted">(optional)</span>
                </label>
                <span className="text-[11px] tabular-nums text-ink-muted">
                  {trimmedLength} / {EXECUTION_ACTION_REASON_MAX}
                </span>
              </div>
              <textarea
                id={inputId}
                rows={3}
                maxLength={EXECUTION_ACTION_REASON_MAX}
                value={reason}
                disabled={busy}
                onChange={(e) => {
                  setReason(e.target.value);
                  if (validationError) setValidationError(null);
                }}
                placeholder={reasonPlaceholder}
                aria-invalid={Boolean(validationError)}
                aria-describedby={validationError ? errorId : hintId}
                className="w-full rounded-lg border border-ivory-300 bg-white px-3 py-2 text-sm text-navy-900 placeholder:text-ink-muted focus:border-navy-900 focus:outline-none disabled:opacity-60"
              />
              {validationError ? (
                <p id={errorId} className="text-xs text-status-crimson">
                  {validationError}
                </p>
              ) : (
                <p id={hintId} className="text-[11px] text-ink-muted">
                  Up to {EXECUTION_ACTION_REASON_MAX} characters. Recorded in the audit log.
                </p>
              )}
            </div>

            <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
              <Button
                type="button"
                variant="outline"
                disabled={busy}
                onClick={() => onOpenChange(false)}
                className="w-full sm:w-auto"
              >
                Keep as is
              </Button>
              <Button
                type="submit"
                disabled={busy}
                className={
                  confirmVariant === "destructive"
                    ? "w-full bg-status-crimson text-white hover:bg-[#862423] sm:w-auto"
                    : "w-full sm:w-auto"
                }
              >
                {busy ? (
                  <>
                    <Loader2 className="h-4 w-4 animate-spin" />
                    {confirmBusyLabel}
                  </>
                ) : (
                  confirmLabel
                )}
              </Button>
            </div>
          </form>
        </DialogPrimitive.Content>
      </DialogPrimitive.Portal>
    </DialogPrimitive.Root>
  );
}
