"use client";

import * as React from "react";
import { ChevronDown, Copy } from "lucide-react";
import { useToast } from "@/components/ui/toast";
import {
  DEFAULT_MAX_JSON_PREVIEW_CHARS,
  formatSafeJsonPreview,
} from "@/lib/automation-display-helpers";
import { cn } from "@/lib/utils";

interface JsonViewerProps {
  value: unknown;
  label?: string;
  emptyLabel?: string;
  defaultOpen?: boolean;
  maxChars?: number;
  className?: string;
  preClassName?: string;
}

export function JsonViewer({
  value,
  label = "Payload JSON",
  emptyLabel = "No data recorded.",
  defaultOpen = true,
  maxChars = DEFAULT_MAX_JSON_PREVIEW_CHARS,
  className,
  preClassName,
}: JsonViewerProps) {
  const { toast } = useToast();
  const [open, setOpen] = React.useState(defaultOpen);
  const preview = React.useMemo(
    () => formatSafeJsonPreview(value, maxChars),
    [value, maxChars]
  );

  if (preview.isEmpty) {
    return (
      <p
        className={cn(
          "rounded-lg border border-dashed border-ivory-200 bg-ivory-50/60 px-3 py-2.5 text-xs text-ink-muted",
          className
        )}
      >
        {emptyLabel}
      </p>
    );
  }

  async function handleCopy() {
    try {
      await navigator.clipboard.writeText(preview.text);
      toast({
        variant: "success",
        title: "Copied to clipboard",
        description: preview.truncated
          ? `${label} preview copied (truncated).`
          : `${label} copied.`,
      });
    } catch {
      toast({
        variant: "warning",
        title: "Copy failed",
        description: "Please select and copy the payload manually.",
      });
    }
  }

  return (
    <div
      className={cn(
        "overflow-hidden rounded-lg border border-ivory-200 bg-ivory-50",
        className
      )}
    >
      <div className="flex items-center justify-between gap-2 border-b border-ivory-200/80 bg-white/70 px-3 py-1.5">
        <button
          type="button"
          aria-expanded={open}
          onClick={() => setOpen((prev) => !prev)}
          className="inline-flex min-h-8 items-center gap-1.5 text-[11px] font-medium text-ink-secondary transition-colors cursor-pointer hover:text-navy-900"
        >
          <ChevronDown
            aria-hidden="true"
            className={cn(
              "h-3.5 w-3.5 transition-transform motion-reduce:transition-none",
              !open && "-rotate-90"
            )}
          />
          <span>{label}</span>
          {preview.truncated && (
            <span className="rounded bg-status-amber-soft px-1.5 py-0.5 text-[10px] font-medium text-status-amber">
              Truncated
            </span>
          )}
        </button>

        <button
          type="button"
          onClick={() => void handleCopy()}
          aria-label={`Copy ${label}`}
          className="inline-flex min-h-8 items-center gap-1 rounded-md px-2 text-[11px] font-medium text-ink-secondary transition-colors cursor-pointer hover:bg-ivory-100 hover:text-navy-900"
        >
          <Copy className="h-3 w-3" aria-hidden="true" />
          Copy
        </button>
      </div>

      {open && (
        <pre
          className={cn(
            "max-h-72 overflow-auto p-3 font-mono text-xs leading-relaxed text-navy-900",
            preClassName
          )}
        >
          {preview.text}
        </pre>
      )}
    </div>
  );
}
