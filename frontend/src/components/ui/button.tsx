import * as React from "react";
import { Slot } from "@radix-ui/react-slot";
import { cva, type VariantProps } from "class-variance-authority";
import { cn } from "@/lib/utils";

const buttonVariants = cva(
  "inline-flex items-center justify-center gap-2 whitespace-nowrap rounded-lg text-sm font-medium transition-all duration-200 cursor-pointer disabled:pointer-events-none disabled:opacity-50 [&_svg]:pointer-events-none [&_svg]:size-4 [&_svg]:shrink-0",
  {
    variants: {
      variant: {
        default:
          "bg-navy-900 text-ivory-50 shadow-[0_1px_2px_rgba(11,21,38,0.18)] hover:bg-navy-800 active:scale-[0.98]",
        accent:
          "bg-accent-orange text-white shadow-[0_1px_2px_rgba(200,90,23,0.28)] hover:bg-[#b54e12] active:scale-[0.98]",
        ivory:
          "bg-ivory-50 text-navy-900 shadow-[0_1px_2px_rgba(11,21,38,0.15)] hover:bg-white active:scale-[0.98]",
        outline:
          "border border-ivory-300 bg-white/80 text-navy-900 hover:border-navy-600 hover:bg-white",
        outlineDark:
          "border border-ivory-50/20 bg-transparent text-ivory-50 hover:border-ivory-50/45 hover:bg-ivory-50/8",
        ghost:
          "text-ink-secondary hover:bg-ivory-100 hover:text-navy-900",
        ghostDark:
          "text-ivory-100/80 hover:bg-ivory-50/10 hover:text-ivory-50",
        link: "text-navy-900 underline-offset-4 hover:underline p-0 h-auto",
      },
      size: {
        default: "h-10 px-4 py-2",
        sm: "h-8.5 rounded-md px-3 text-xs",
        lg: "h-12 rounded-lg px-6 text-[15px]",
        icon: "h-9 w-9",
      },
    },
    defaultVariants: {
      variant: "default",
      size: "default",
    },
  }
);

export interface ButtonProps
  extends React.ButtonHTMLAttributes<HTMLButtonElement>,
    VariantProps<typeof buttonVariants> {
  asChild?: boolean;
}

const Button = React.forwardRef<HTMLButtonElement, ButtonProps>(
  ({ className, variant, size, asChild = false, ...props }, ref) => {
    const Comp = asChild ? Slot : "button";
    return (
      <Comp
        className={cn(buttonVariants({ variant, size, className }))}
        ref={ref}
        {...props}
      />
    );
  }
);
Button.displayName = "Button";

export { Button, buttonVariants };
