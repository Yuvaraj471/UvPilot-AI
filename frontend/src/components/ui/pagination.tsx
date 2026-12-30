"use client";

import { ChevronLeft, ChevronRight } from "lucide-react";
import { Button } from "@/components/ui/button";

export interface PaginationProps {
  total: number;
  page: number; // 1-indexed
  pageSize: number;
  label?: string;
  disabled?: boolean;
  onPageChange: (nextPage: number) => void;
}

export function Pagination({
  total,
  page,
  pageSize,
  label = "items",
  disabled = false,
  onPageChange,
}: PaginationProps) {
  if (total <= 0) return null;

  const totalPages = Math.max(1, Math.ceil(total / pageSize));
  const safePage = Math.min(Math.max(1, page), totalPages);
  const start = (safePage - 1) * pageSize + 1;
  const end = Math.min(total, safePage * pageSize);

  return (
    <nav
      aria-label="Pagination"
      className="flex flex-col items-center justify-between gap-3 border-t border-ivory-200 pt-4 sm:flex-row"
    >
      <p className="text-center text-xs text-ink-muted tabular-nums sm:text-left">
        Showing <strong className="font-medium text-navy-900">{start}</strong>–
        <strong className="font-medium text-navy-900">{end}</strong> of{" "}
        <strong className="font-medium text-navy-900">{total}</strong> {label}
      </p>

      <div className="flex w-full flex-col items-center gap-2 sm:w-auto sm:flex-row">
        <span className="text-xs text-ink-muted tabular-nums sm:hidden">
          Page {safePage} of {totalPages}
        </span>

        <div className="flex w-full items-center gap-2 sm:w-auto">
          <Button
            type="button"
            variant="outline"
            size="sm"
            disabled={disabled || safePage <= 1}
            onClick={() => onPageChange(safePage - 1)}
            className="min-h-11 flex-1 sm:min-h-8.5 sm:flex-none"
          >
            <ChevronLeft className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
            Previous
          </Button>
          <span className="hidden px-2 text-xs text-ink-muted tabular-nums sm:inline">
            Page {safePage} of {totalPages}
          </span>
          <Button
            type="button"
            variant="outline"
            size="sm"
            disabled={disabled || safePage >= totalPages}
            onClick={() => onPageChange(safePage + 1)}
            className="min-h-11 flex-1 sm:min-h-8.5 sm:flex-none"
          >
            Next
            <ChevronRight className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
          </Button>
        </div>
      </div>
    </nav>
  );
}
