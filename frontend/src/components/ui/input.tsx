import * as React from "react";
import { cn } from "@/lib/utils";

export interface InputProps extends React.InputHTMLAttributes<HTMLInputElement> {
  hasError?: boolean;
}

const Input = React.forwardRef<HTMLInputElement, InputProps>(
  ({ className, type = "text", hasError = false, ...props }, ref) => {
    return (
      <input
        type={type}
        ref={ref}
        aria-invalid={hasError ? true : props["aria-invalid"]}
        className={cn(
          "flex h-10 w-full rounded-lg border bg-white px-3 py-2 text-sm text-navy-900 placeholder:text-ink-muted/70 transition-colors focus-visible:outline-2 focus-visible:outline-offset-0 focus-visible:outline-accent-orange disabled:cursor-not-allowed disabled:bg-ivory-100 disabled:text-ink-muted disabled:opacity-75",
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
Input.displayName = "Input";

export { Input };
