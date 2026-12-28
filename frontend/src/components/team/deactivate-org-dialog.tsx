"use client";

import * as React from "react";
import * as DialogPrimitive from "@radix-ui/react-dialog";
import { AlertTriangle, Loader2, X } from "lucide-react";
import { Button } from "@/components/ui/button";

interface DeactivateOrgDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  organizationName: string;
  busy?: boolean;
  error?: string | null;
  onConfirm: () => void | Promise<void>;
}

export function DeactivateOrgDialog({
  open,
  onOpenChange,
  organizationName,
  busy = false,
  error = null,
  onConfirm,
}: DeactivateOrgDialogProps) {
  const [typedName, setTypedName] = React.useState("");

  React.useEffect(() => {
    if (open) {
      setTypedName("");
    }
  }, [open]);

  const matches = typedName.trim() === organizationName;

  function handleSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (!matches || busy) return;
    void onConfirm();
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
        <DialogPrimitive.Content className="fixed top-1/2 left-1/2 z-50 max-h-[90dvh] w-[calc(100%-1.5rem)] max-w-md -translate-x-1/2 -translate-y-1/2 overflow-y-auto rounded-2xl border border-status-crimson/30 bg-white p-4 shadow-2xl focus:outline-none sm:w-[calc(100%-2rem)] sm:p-6">
          <div className="flex items-start justify-between gap-3">
            <div className="flex items-start gap-2.5 min-w-0">
              <AlertTriangle className="mt-0.5 h-5 w-5 shrink-0 text-status-crimson" />
              <DialogPrimitive.Title className="min-w-0 break-words text-base font-semibold text-navy-900">
                Deactivate organization
              </DialogPrimitive.Title>
            </div>
            <DialogPrimitive.Close
              disabled={busy}
              aria-label="Close dialog"
              className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-ivory-200 text-ink-muted hover:bg-ivory-50 cursor-pointer disabled:opacity-50"
            >
              <X className="h-4 w-4" />
            </DialogPrimitive.Close>
          </div>

          <DialogPrimitive.Description className="mt-3 text-sm leading-relaxed text-ink-secondary">
            This will deactivate{" "}
            <strong className="font-semibold text-navy-900 [overflow-wrap:anywhere]">
              {organizationName}
            </strong>{" "}
            and remove access for all members. It cannot be reactivated from the app.
          </DialogPrimitive.Description>

          <form onSubmit={handleSubmit} className="mt-4 space-y-4">
            {error && (
              <div
                role="alert"
                className="rounded-lg border border-status-crimson/25 bg-status-crimson-soft p-3 text-xs text-status-crimson [overflow-wrap:anywhere]"
              >
                {error}
              </div>
            )}

            <div className="space-y-1.5">
              <label
                htmlFor="confirm-deactivate-org-name"
                className="block text-xs font-medium text-navy-900"
              >
                Type{" "}
                <span className="font-semibold text-status-crimson [overflow-wrap:anywhere]">
                  {organizationName}
                </span>{" "}
                to confirm
              </label>
              <input
                id="confirm-deactivate-org-name"
                type="text"
                autoComplete="off"
                value={typedName}
                disabled={busy}
                onChange={(e) => setTypedName(e.target.value)}
                placeholder={organizationName}
                className="h-10 w-full rounded-lg border border-ivory-300 bg-white px-3 text-sm text-navy-900 placeholder:text-ink-muted focus:border-status-crimson focus:outline-none disabled:opacity-60"
              />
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
                disabled={!matches || busy}
                className="w-full bg-status-crimson text-white hover:bg-[#862423] sm:w-auto"
              >
                {busy ? (
                  <>
                    <Loader2 className="h-4 w-4 animate-spin" />
                    Deactivating...
                  </>
                ) : (
                  "Deactivate organization"
                )}
              </Button>
            </div>
          </form>
        </DialogPrimitive.Content>
      </DialogPrimitive.Portal>
    </DialogPrimitive.Root>
  );
}
