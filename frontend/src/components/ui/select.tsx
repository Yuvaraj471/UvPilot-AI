import * as React from "react";
import { cn } from "@/lib/utils";

export interface SelectProps
  extends React.SelectHTMLAttributes<HTMLSelectElement> {
  hasError?: boolean;
  wrapperClassName?: string;
}

const Select = React.forwardRef<HTMLSelectElement, SelectProps>(
  (
    { className, wrapperClassName, hasError = false, children, ...props },
    ref
  ) => {
    return (
      <div className={cn("relative w-full", wrapperClassName)}>
        <select
          ref={ref}
          aria-invalid={hasError ? true : props["aria-invalid"]}
          className={cn(
            "h-10 w-full rounded-lg border bg-white px-3 text-sm text-navy-900 transition-colors focus-visible:outline-2 focus-visible:outline-offset-0 focus-visible:outline-accent-orange disabled:cursor-not-allowed disabled:bg-ivory-100 disabled:text-ink-muted disabled:opacity-75",
            hasError
              ? "border-status-crimson/60 focus-visible:outline-status-crimson"
              : "border-ivory-300 hover:border-navy-600/50 focus:border-navy-900",
            className
          )}
          {...props}
        >
          {children}
        </select>
      </div>
    );
  }
);
Select.displayName = "Select";

export { Select };
