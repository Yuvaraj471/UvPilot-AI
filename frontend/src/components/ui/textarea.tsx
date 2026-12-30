import * as React from "react";
import { cn } from "@/lib/utils";

export interface TextareaProps
  extends React.TextareaHTMLAttributes<HTMLTextAreaElement> {
  hasError?: boolean;
}

const Textarea = React.forwardRef<HTMLTextAreaElement, TextareaProps>(
  ({ className, hasError = false, rows = 4, ...props }, ref) => {
    return (
      <textarea
        ref={ref}
        rows={rows}
        aria-invalid={hasError ? true : props["aria-invalid"]}
        className={cn(
          "flex min-h-[96px] w-full rounded-lg border bg-white px-3 py-2.5 text-sm leading-relaxed text-navy-900 placeholder:text-ink-muted/70 transition-colors focus-visible:outline-2 focus-visible:outline-offset-0 focus-visible:outline-accent-orange disabled:cursor-not-allowed disabled:bg-ivory-100 disabled:text-ink-muted disabled:opacity-75",
          hasError
            ? "border-status-crimson/60 focus-visible:outline-status-crimson"
            : "border-ivory-300 hover:border-navy-600/50 focus:border-navy-900",
          className
        )}
        {...props}
      />
    );
  }
);
Textarea.displayName = "Textarea";

export { Textarea };
