import * as React from "react";
import { cva, type VariantProps } from "class-variance-authority";
import { cn } from "@/lib/utils";

const badgeVariants = cva(
  "inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-[11px] font-medium tracking-wide whitespace-nowrap transition-colors",
  {
    variants: {
      variant: {
        default: "border-ivory-200 bg-ivory-100 text-ink-secondary",
        navy: "border-navy-800 bg-navy-900 text-ivory-50",
        navySoft: "border-navy-600/20 bg-navy-900/6 text-navy-900",
        orange: "border-accent-orange-border bg-accent-orange-soft text-accent-orange",
        orangeDark: "border-accent-orange-bright/40 bg-accent-orange-bright/15 text-[#f7b185]",
        sage: "border-status-sage/20 bg-status-sage-soft text-status-sage",
        amber: "border-status-amber/20 bg-status-amber-soft text-status-amber",
        crimson: "border-status-crimson/20 bg-status-crimson-soft text-status-crimson",
        darkSubtle: "border-ivory-50/15 bg-ivory-50/8 text-ivory-100/90",
      },
    },
    defaultVariants: {
      variant: "default",
    },
  }
);

export interface BadgeProps
  extends React.HTMLAttributes<HTMLSpanElement>,
    VariantProps<typeof badgeVariants> {}

function Badge({ className, variant, ...props }: BadgeProps) {
  return (
    <span className={cn(badgeVariants({ variant }), className)} {...props} />
  );
}

export { Badge, badgeVariants };
