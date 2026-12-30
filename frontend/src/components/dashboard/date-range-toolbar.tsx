"use client";

import { RefreshCw } from "lucide-react";
import { Button } from "@/components/ui/button";
import type { DateRange, DateRangePreset } from "@/lib/date-ranges";
import { cn } from "@/lib/utils";

const PRESETS: { id: Exclude<DateRangePreset, "custom">; label: string }[] = [
  { id: "this_month", label: "This month" },
  { id: "last_30_days", label: "Last 30 days" },
  { id: "last_90_days", label: "Last 90 days" },
  { id: "current_fy", label: "Financial year" },
];

interface DateRangeToolbarProps {
  preset: DateRangePreset;
  draftRange: DateRange;
  hasUnappliedChanges: boolean;
  validationError: string | null;
  refreshing: boolean;
  onPresetChange: (preset: Exclude<DateRangePreset, "custom">) => void;
  onDraftRangeChange: (next: DateRange) => void;
  onApplyRange: () => void;
  onRefresh: () => void;
}

export function DateRangeToolbar({
  preset,
  draftRange,
  hasUnappliedChanges,
  validationError,
  refreshing,
  onPresetChange,
  onDraftRangeChange,
  onApplyRange,
  onRefresh,
}: DateRangeToolbarProps) {
  return (
    <div className="space-y-2">
      <div className="flex flex-col gap-3 rounded-xl border border-ivory-200 bg-white p-3.5 lg:flex-row lg:items-center lg:justify-between">
        {/* Preset Pills (apply immediately) */}
        <div
          role="group"
          aria-label="Date range presets"
          className="grid grid-cols-2 gap-1.5 sm:flex sm:flex-wrap sm:items-center"
        >
          {PRESETS.map((item) => {
            const active = preset === item.id && !hasUnappliedChanges;
            return (
              <button
                key={item.id}
                type="button"
                aria-pressed={active}
                onClick={() => onPresetChange(item.id)}
                className={cn(
                  "inline-flex min-h-[44px] w-full items-center justify-center whitespace-nowrap rounded-lg px-3 py-2 text-xs font-medium transition-colors cursor-pointer motion-reduce:transition-none sm:min-h-0 sm:w-auto",
                  active
                    ? "bg-navy-900 text-ivory-50"
                    : "border border-ivory-200 bg-ivory-50 text-ink-secondary hover:border-ivory-300 hover:text-navy-900"
                )}
              >
                {item.label}
              </button>
            );
          })}
        </div>

        {/* Custom Dates (applied explicitly via Apply) + Refresh */}
        <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
          <div className="grid grid-cols-2 gap-2 sm:flex sm:items-center">
            <label className="sr-only" htmlFor="dashboard-start-date">
              Start date
            </label>
            <input
              id="dashboard-start-date"
              type="date"
              value={draftRange.startDate}
              onChange={(e) =>
                onDraftRangeChange({ ...draftRange, startDate: e.target.value })
              }
              className="h-9 rounded-lg border border-ivory-300 bg-ivory-50/40 px-2.5 text-xs text-navy-900 focus:border-navy-900 focus:bg-white"
            />
            <label className="sr-only" htmlFor="dashboard-end-date">
              End date
            </label>
            <input
              id="dashboard-end-date"
              type="date"
              value={draftRange.endDate}
              onChange={(e) =>
                onDraftRangeChange({ ...draftRange, endDate: e.target.value })
              }
              className="h-9 rounded-lg border border-ivory-300 bg-ivory-50/40 px-2.5 text-xs text-navy-900 focus:border-navy-900 focus:bg-white"
            />
          </div>

          <div className="flex items-center gap-2">
            {hasUnappliedChanges && (
              <Button
                type="button"
                variant="default"
                size="sm"
                onClick={onApplyRange}
                disabled={Boolean(validationError) || refreshing}
                className="h-9 flex-1 justify-center sm:flex-initial"
              >
                Apply
              </Button>
            )}
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={onRefresh}
              disabled={refreshing}
              className="h-9 flex-1 justify-center sm:flex-initial"
            >
              <RefreshCw
                aria-hidden="true"
                className={cn(
                  "h-3.5 w-3.5 motion-reduce:animate-none",
                  refreshing && "animate-spin"
                )}
              />
              Refresh
            </Button>
          </div>
        </div>
      </div>

      {validationError ? (
        <p role="alert" className="text-xs font-medium text-status-crimson">
          {validationError}
        </p>
      ) : hasUnappliedChanges ? (
        <p className="text-xs text-ink-muted">
          Custom date range updated. Click <strong className="font-medium text-navy-900">Apply</strong> to load metrics for the new period.
        </p>
      ) : null}
    </div>
  );
}
