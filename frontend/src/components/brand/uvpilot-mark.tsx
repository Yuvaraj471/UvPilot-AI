import React from "react";
import { cn } from "@/lib/utils";

interface UvPilotMarkProps {
  className?: string;
  inverted?: boolean;
}

export function UvPilotMark({ className, inverted = false }: UvPilotMarkProps) {
  return (
    <svg
      viewBox="0 0 36 36"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      className={cn("h-8 w-8 shrink-0", className)}
      aria-hidden="true"
    >
      <rect
        x="1"
        y="1"
        width="34"
        height="34"
        rx="8"
        fill={inverted ? "#1B3152" : "#102038"}
        stroke={inverted ? "rgba(251, 248, 243, 0.16)" : "rgba(16, 32, 56, 0.12)"}
      />
      <path
        d="M9.5 11.5V19.5C9.5 23.6421 12.8579 27 17 27H17.5"
        stroke="#FBF8F3"
        strokeWidth="2.2"
        strokeLinecap="round"
      />
      <path
        d="M17.5 27C21.6421 27 25 23.6421 25 19.5V11.5"
        stroke="#FBF8F3"
        strokeWidth="2.2"
        strokeLinecap="round"
      />
      <path
        d="M14.5 18.5L26 9.5L21 20.5L18.2 17.7L14.5 18.5Z"
        fill="#E06D26"
      />
    </svg>
  );
}
