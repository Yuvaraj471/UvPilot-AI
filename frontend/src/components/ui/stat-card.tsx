import * as React from "react";
import Link from "next/link";
import { cn } from "@/lib/utils";

type StatCardTone = "default" | "accent" | "sage" | "amber" | "crimson";

const TONE_ICON_STYLES: Record<StatCardTone, string> = {
  default: "border-ivory-200 bg-ivory-50 text-navy-900",
  accent: "border-accent-orange-border bg-accent-orange-soft text-accent-orange",
  sage: "border-status-sage/20 bg-status-sage-soft text-status-sage",
  amber: "border-status-amber/20 bg-status-amber-soft text-status-amber",
  crimson: "border-status-crimson/20 bg-status-crimson-soft text-status-crimson",
};

interface StatCardProps {
  label: string;
  value: string | number;
  hint?: string;
  icon?: React.ComponentType<{ className?: string }>;
  tone?: StatCardTone;
  href?: string;
  className?: string;
}

export function StatCard({
  label,
  value,
  hint,
  icon: Icon,
  tone = "default",
  href,
  className,
}: StatCardProps) {
  const inner = (
    <div
      className={cn(
        "group flex h-full flex-col justify-between rounded-xl border border-ivory-200 bg-white p-4 shadow-[0_1px_2px_rgba(11,21,38,0.03)] transition-colors sm:p-5",
        href && "hover:border-navy-600/35 hover:bg-ivory-50/40",
        className
      )}
    >
      <div className="flex items-start justify-between gap-3">
        <p className="text-xs font-medium text-ink-muted">{label}</p>
        {Icon && (
          <span
            className={cn(
              "inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border",
              TONE_ICON_STYLES[tone]
            )}
          >
            <Icon className="h-4 w-4" aria-hidden="true" />
          </span>
        )}
      </div>

      <div className="mt-3">
        <p className="font-sans text-2xl font-semibold tracking-tight text-navy-900 tabular-nums">
          {value}
        </p>
        {hint && (
          <p className="mt-1 text-xs leading-relaxed text-ink-muted">{hint}</p>
        )}
      </div>
    </div>
  );

  if (href) {
    return (
      <Link
        href={href}
        className="block rounded-xl focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent-orange"
      >
        {inner}
      </Link>
    );
  }

  return inner;
}
