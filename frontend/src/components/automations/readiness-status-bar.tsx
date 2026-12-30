"use client";

import { Activity, RefreshCw } from "lucide-react";
import type { ReadinessResponse } from "@/types/automations";
import { cn } from "@/lib/utils";

interface ReadinessStatusBarProps {
  readiness: ReadinessResponse | null;
  httpStatus: number | null;
  loading: boolean;
  error: string | null;
  onRefresh: () => void;
}

function StatusPill({
  label,
  value,
  tone,
}: {
  label: string;
  value: string;
  tone: "sage" | "amber" | "crimson" | "neutral";
}) {
  const toneClasses = {
    sage: "border-status-sage/25 bg-status-sage-soft text-status-sage",
    amber: "border-status-amber/30 bg-status-amber-soft text-status-amber",
    crimson:
      "border-status-crimson/30 bg-status-crimson-soft text-status-crimson",
    neutral: "border-ivory-300 bg-ivory-100 text-ink-secondary",
  }[tone];

  return (
    <span
      className={cn(
        "inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-[11px] font-medium whitespace-nowrap",
        toneClasses
      )}
    >
      <span className="text-ink-muted">{label}:</span>
      <span className="font-semibold">{value}</span>
    </span>
  );
}

export function ReadinessStatusBar({
  readiness,
  httpStatus,
  loading,
  error,
  onRefresh,
}: ReadinessStatusBarProps) {
  const overallLabel = loading && !readiness
    ? "Checking..."
    : readiness
      ? readiness.status === "ready"
        ? "Ready"
        : readiness.status === "degraded"
          ? "Degraded"
          : httpStatus === 503
            ? "Not ready (503)"
            : "Not ready"
      : error
        ? "Unavailable"
        : "Unknown";

  const overallTone: "sage" | "amber" | "crimson" | "neutral" =
    loading && !readiness
      ? "neutral"
      : readiness?.status === "ready"
        ? "sage"
        : readiness?.status === "degraded"
          ? "amber"
          : readiness?.status === "not_ready" || error
            ? "crimson"
            : "neutral";

  return (
    <div
      role="region"
      aria-label="Automation system readiness"
      className="flex flex-col gap-2.5 rounded-xl border border-ivory-200 bg-white px-4 py-2.5 sm:flex-row sm:items-center sm:justify-between"
    >
      <div className="flex flex-wrap items-center gap-2">
        <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-navy-900">
          <Activity className="h-3.5 w-3.5 text-ink-muted" />
          System readiness
        </span>

        <StatusPill label="Overall" value={overallLabel} tone={overallTone} />

        {readiness ? (
          <>
            <StatusPill
              label="Database"
              value={
                readiness.checks.database === "available"
                  ? "Available"
                  : "Unavailable"
              }
              tone={
                readiness.checks.database === "available" ? "sage" : "crimson"
              }
            />
            <StatusPill
              label="Scheduler"
              value={
                readiness.checks.scheduler === "running"
                  ? "Running"
                  : "Stopped"
              }
              tone={
                readiness.checks.scheduler === "running" ? "sage" : "amber"
              }
            />
            <StatusPill
              label="Runner"
              value={
                readiness.checks.automation_runner === "healthy"
                  ? "Healthy"
                  : readiness.checks.automation_runner === "starting"
                    ? "Starting"
                    : readiness.checks.automation_runner === "degraded"
                      ? "Degraded"
                      : readiness.checks.automation_runner === "stale"
                        ? "Stale"
                        : readiness.checks.automation_runner === "stopped"
                          ? "Stopped"
                          : "Unknown"
              }
              tone={
                readiness.checks.automation_runner === "healthy"
                  ? "sage"
                  : readiness.checks.automation_runner === "starting"
                    ? "amber"
                    : readiness.checks.automation_runner === "degraded" ||
                        readiness.checks.automation_runner === "stale" ||
                        readiness.checks.automation_runner === "stopped"
                      ? "crimson"
                      : "neutral"
              }
            />
          </>
        ) : error ? (
          <span className="text-[11px] text-ink-secondary">{error}</span>
        ) : null}
      </div>

      <button
        type="button"
        onClick={onRefresh}
        disabled={loading}
        aria-label="Refresh system readiness"
        className="inline-flex items-center gap-1.5 self-start rounded-lg px-2 py-1 text-[11px] font-medium text-ink-secondary hover:bg-ivory-100 hover:text-navy-900 disabled:opacity-60 cursor-pointer sm:self-auto"
      >
        <RefreshCw className={cn("h-3 w-3", loading ? "animate-spin" : "")} />
        Check
      </button>
    </div>
  );
}
