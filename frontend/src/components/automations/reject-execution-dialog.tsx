"use client";

import * as React from "react";
import * as DialogPrimitive from "@radix-ui/react-dialog";
import { Loader2, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  REJECTION_REASON_MAX,
  REJECTION_REASON_MIN,
  validateRejectionReason,
} from "@/lib/automation-helpers";

interface RejectExecutionDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  busy?: boolean;
  error?: string | null;
  onConfirm: (reason: string) => void | Promise<void>;
}

export function RejectExecutionDialog({
  open,
  onOpenChange,
  busy = false,
  error = null,
  onConfirm,
}: RejectExecutionDialogProps) {
  const [reason, setReason] = React.useState("");
  const [validationError, setValidationError] = React.useState<string | null>(
    null
  );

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
    const result = validateRejectionReason(reason);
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
              Reject execution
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
            Rejecting this execution cancels it permanently and records your reason in the execution audit log.
          </DialogPrimitive.Description>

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
                  htmlFor="reject-reason-input"
                  className="block text-xs font-medium text-navy-900"
                >
                  Rejection reason <span className="text-status-crimson">*</span>
                </label>
                <span className="text-[11px] tabular-nums text-ink-muted">
                  {trimmedLength} / {REJECTION_REASON_MAX}
                </span>
              </div>
              <textarea
                id="reject-reason-input"
                rows={4}
                maxLength={REJECTION_REASON_MAX}
                value={reason}
                disabled={busy}
                onChange={(e) => {
                  setReason(e.target.value);
                  if (validationError) setValidationError(null);
                }}
                placeholder="Explain why this execution should not proceed (at least 10 characters)"
                aria-invalid={Boolean(validationError)}
                aria-describedby={
                  validationError ? "reject-reason-error" : "reject-reason-hint"
                }
                className="w-full rounded-lg border border-ivory-300 bg-white px-3 py-2 text-sm text-navy-900 placeholder:text-ink-muted focus:border-navy-900 focus:outline-none disabled:opacity-60"
              />
              {validationError ? (
                <p
                  id="reject-reason-error"
                  className="text-xs text-status-crimson"
                >
                  {validationError}
                </p>
              ) : (
                <p
                  id="reject-reason-hint"
                  className="text-[11px] text-ink-muted"
                >
                  Minimum {REJECTION_REASON_MIN} characters after trimming.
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
                Cancel
              </Button>
              <Button
                type="submit"
                disabled={busy}
                className="w-full bg-status-crimson text-white hover:bg-[#862423] sm:w-auto"
              >
                {busy ? (
                  <>
                    <Loader2 className="h-4 w-4 animate-spin" />
                    Rejecting...
                  </>
                ) : (
                  "Reject & cancel"
                )}
              </Button>
            </div>
          </form>
        </DialogPrimitive.Content>
      </DialogPrimitive.Portal>
    </DialogPrimitive.Root>
  );
}
