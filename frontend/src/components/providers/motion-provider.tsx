"use client";

import { MotionConfig } from "framer-motion";
import { TooltipProvider } from "@radix-ui/react-tooltip";

export function MotionProvider({ children }: { children: React.ReactNode }) {
  return (
    <MotionConfig reducedMotion="user">
      <TooltipProvider delayDuration={180}>{children}</TooltipProvider>
    </MotionConfig>
  );
}
