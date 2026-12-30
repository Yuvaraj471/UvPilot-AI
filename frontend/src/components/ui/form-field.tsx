import * as React from "react";
import { cn } from "@/lib/utils";

interface FormFieldProps {
  label: string;
  htmlFor: string;
  required?: boolean;
  optional?: boolean;
  hint?: string;
  error?: string | null;
  className?: string;
  children: React.ReactNode;
}

export function FormField({
  label,
  htmlFor,
  required = false,
  optional = false,
  hint,
  error,
  className,
  children,
}: FormFieldProps) {
  return (
    <div className={cn("space-y-1.5", className)}>
      <div className="flex items-baseline justify-between gap-2">
        <label
          htmlFor={htmlFor}
          className="block text-xs font-medium text-navy-900"
        >
          {label}
          {required && (
            <span aria-hidden="true" className="ml-0.5 text-accent-orange">
              *
            </span>
          )}
        </label>
        {optional && !required && (
          <span className="text-[11px] text-ink-muted">Optional</span>
        )}
      </div>

      {children}

      {hint && !error && (
        <p className="text-[11px] leading-relaxed text-ink-muted">{hint}</p>
      )}
      {error && (
        <p
          role="alert"
          className="text-[11px] font-medium leading-relaxed text-status-crimson"
        >
          {error}
        </p>
      )}
    </div>
  );
}
