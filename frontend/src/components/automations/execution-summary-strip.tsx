"use client";

import { AlertCircle, RefreshCw } from "lucide-react";
import { Button } from "@/components/ui/button";
import { formatAutomationTimestamp } from "@/lib/automation-helpers";
import type { AutomationExecutionSummaryResponse } from "@/types/automations";
import { cn } from "@/lib/utils";

interface ExecutionSummaryStripProps {
  summary: AutomationExecutionSummaryResponse | null;
  loading: boolean;
  error: string | null;
  onRetry: () => void;
}

interface SummaryCardDef {
  label: string;
  value: number;
  detail: string;
  accentClass: string;
  valueClass?: string;
}

export function ExecutionSummaryStrip({
  summary,
  loading,
  error,
  onRetry,
}: ExecutionSummaryStripProps) {
  if (loading && !summary) {
    return (
      <section
        aria-label="Execution summary"
        role="status"
        aria-live="polite"
        className="grid grid-cols-2 gap-3 sm:grid-cols-3 xl:grid-cols-6"
      >
        <span className="sr-only">Loading execution summary...</span>
        {Array.from({ length: 6 }).map((_, idx) => (
          <div
            key={idx}
            className="h-[88px] animate-pulse rounded-xl border border-ivory-200 bg-white p-3.5"
          >
            <div className="h-3 w-20 rounded bg-ivory-200" />
            <div className="mt-3 h-6 w-12 rounded bg-ivory-100" />
            <div className="mt-2 h-2.5 w-24 rounded bg-ivory-100" />
          </div>
        ))}
      </section>
    );
  }

  if (error && !summary) {
    return (
      <div
        role="alert"
        className="flex flex-col gap-3 rounded-xl border border-status-crimson/25 bg-status-crimson-soft/60 px-4 py-3 sm:flex-row sm:items-center sm:justify-between"
      >
        <div className="flex items-start gap-2.5">
          <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-status-crimson" />
          <div className="min-w-0">
            <p className="text-xs font-semibold text-navy-900">
              Execution summary unavailable
            </p>
            <p className="text-xs text-ink-secondary">{error}</p>
          </div>
        </div>
        <Button
          type="button"
          variant="outline"
          size="sm"
          onClick={onRetry}
          className="h-8 shrink-0 self-start sm:self-auto"
        >
          <RefreshCw className="h-3.5 w-3.5" />
          Retry summary
        </Button>
      </div>
    );
  }

  if (!summary) return null;

  const cards: SummaryCardDef[] = [
    {
      label: "Total",
      value: summary.total,
      detail:
        summary.cancelled > 0
          ? `${summary.cancelled} cancelled`
          : "All recorded runs",
      accentClass: "border-ivory-200",
    },
    {
      label: "Awaiting Approval",
      value: summary.awaiting_approval,
      detail:
        summary.awaiting_approval > 0
          ? "Needs decision"
          : "Queue clear",
      accentClass:
        summary.awaiting_approval > 0
          ? "border-accent-orange-border bg-accent-orange-soft/35"
          : "border-ivory-200",
      valueClass:
        summary.awaiting_approval > 0 ? "text-accent-orange" : undefined,
    },
    {
      label: "Pending",
      value: summary.pending,
      detail:
        summary.scheduled_retries > 0
          ? `${summary.retry_due} retry due · ${summary.scheduled_retries} scheduled`
          : "No retries waiting",
      accentClass: "border-ivory-200",
    },
    {
      label: "Running",
      value: summary.running,
      detail:
        summary.stale_running > 0
          ? `${summary.stale_running} stale (> ${summary.lease_timeout_seconds}s)`
          : "No stale locks",
      accentClass:
        summary.stale_running > 0
          ? "border-status-amber/40 bg-status-amber-soft/45"
          : "border-ivory-200",
      valueClass:
        summary.stale_running > 0 ? "text-status-amber" : undefined,
    },
    {
      label: "Failed",
      value: summary.failed,
      detail:
        summary.failed_retry_eligible > 0
          ? `${summary.failed_retry_eligible} retry eligible`
          : summary.exhausted_attempts > 0
            ? `${summary.exhausted_attempts} max attempts hit`
            : "No failed runs",
      accentClass:
        summary.failed > 0
          ? "border-status-crimson/30 bg-status-crimson-soft/30"
          : "border-ivory-200",
      valueClass: summary.failed > 0 ? "text-status-crimson" : undefined,
    },
    {
      label: "Completed",
      value: summary.completed,
      detail: "Succeeded runs",
      accentClass: "border-ivory-200",
      valueClass: summary.completed > 0 ? "text-status-sage" : undefined,
    },
  ];

  const hasTimingMeta =
    summary.oldest_pending_at !== null ||
    summary.oldest_running_at !== null ||
    summary.exhausted_attempts > 0;

  return (
    <section
      aria-label="Execution summary"
      className={cn("space-y-2 transition-opacity", loading ? "opacity-70" : "")}
    >
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 xl:grid-cols-6">
        {cards.map((card) => (
          <div
            key={card.label}
            className={cn(
              "rounded-xl border bg-white p-3.5",
              card.accentClass
            )}
          >
            <p className="text-[11px] font-semibold uppercase tracking-wide text-ink-muted">
              {card.label}
            </p>
            <p
              className={cn(
                "mt-1.5 text-2xl font-semibold tracking-tight text-navy-900 tabular-nums",
                card.valueClass
              )}
            >
              {card.value}
            </p>
            <p className="mt-1 text-[11px] leading-snug text-ink-secondary">
              {card.detail}
            </p>
          </div>
        ))}
      </div>

      <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1 px-1 text-[11px] text-ink-muted">
        <div className="flex flex-wrap items-center gap-x-4 gap-y-1 tabular-nums">
          {summary.total === 0 ? (
            <span>No automation executions recorded for this organization yet.</span>
          ) : (
            <>
              {hasTimingMeta ? (
                <>
                  {summary.oldest_pending_at && (
                    <span>
                      Oldest pending:{" "}
                      {formatAutomationTimestamp(summary.oldest_pending_at)}
                    </span>
                  )}
                  {summary.oldest_running_at && (
                    <span>
                      Oldest running:{" "}
                      {formatAutomationTimestamp(summary.oldest_running_at)}
                    </span>
                  )}
                  {summary.exhausted_attempts > 0 && (
                    <span>
                      At max attempts: {summary.exhausted_attempts}
                    </span>
                  )}
                </>
              ) : (
                <span>No pending or running backlog.</span>
              )}
            </>
          )}
        </div>
        <span className="tabular-nums">
          Stale threshold: {summary.lease_timeout_seconds}s · Updated{" "}
          {formatAutomationTimestamp(summary.generated_at)}
        </span>
      </div>

      {error && (
        <div
          role="alert"
          className="flex items-center justify-between gap-2 rounded-lg border border-status-amber/30 bg-status-amber-soft/50 px-3 py-1.5 text-[11px] text-navy-900"
        >
          <span>Showing last loaded summary. Refresh failed: {error}</span>
          <button
            type="button"
            onClick={onRetry}
            className="shrink-0 font-semibold text-navy-900 underline underline-offset-2 hover:text-accent-orange cursor-pointer"
          >
            Retry
          </button>
        </div>
      )}
    </section>
  );
}
