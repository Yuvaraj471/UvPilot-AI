"use client";

import * as React from "react";
import { Gauge, RefreshCw, ShieldAlert, Sparkles, Zap } from "lucide-react";
import {
  ErrorBlock,
  ForbiddenBlock,
  StatCardSkeleton,
} from "@/components/app/state-blocks";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { StatCard } from "@/components/ui/stat-card";
import { fetchAiInsightsUsage } from "@/lib/agents-api";
import {
  canViewAiUsage,
  computeAiUsageMetrics,
  isValidAiUsageResponse,
  type AiUsageTone,
} from "@/lib/ai-usage-helpers";
import { ApiError } from "@/lib/api-client";
import { formatDateTime } from "@/lib/date-ranges";
import { cn } from "@/lib/utils";
import type { MemberRole } from "@/types/api";
import type { AIInsightsUsageResponse } from "@/types/agents";

const BAR_COLORS: Record<AiUsageTone, string> = {
  sage: "bg-status-sage",
  amber: "bg-status-amber",
  crimson: "bg-status-crimson",
  default: "bg-navy-600",
};

const BADGE_VARIANTS: Record<
  AiUsageTone,
  "sage" | "amber" | "crimson" | "default"
> = {
  sage: "sage",
  amber: "amber",
  crimson: "crimson",
  default: "default",
};

interface AiUsageCardProps {
  organizationId: string;
  role: MemberRole | null;
  roleReady: boolean;
}

interface UsageLoadState {
  orgId: string;
  data: AIInsightsUsageResponse | null;
  error: string | null;
  errorStatus: number | null;
}

export function AiUsageCard({
  organizationId,
  role,
  roleReady,
}: AiUsageCardProps) {
  const allowed = canViewAiUsage(role, roleReady);
  const [refreshTick, setRefreshTick] = React.useState(0);
  const [manualLoading, setManualLoading] = React.useState(false);
  const [state, setState] = React.useState<UsageLoadState | null>(null);

  const reqRef = React.useRef(0);
  const abortRef = React.useRef<AbortController | null>(null);

  React.useEffect(() => {
    if (!allowed) {
      abortRef.current?.abort();
      return;
    }

    abortRef.current?.abort();
    const controller = new AbortController();
    abortRef.current = controller;
    const reqId = ++reqRef.current;

    fetchAiInsightsUsage(organizationId, controller.signal)
      .then((res) => {
        if (controller.signal.aborted || reqId !== reqRef.current) return;
        if (!isValidAiUsageResponse(res) || res.organization_id !== organizationId) {
          setState({
            orgId: organizationId,
            data: null,
            error: "Received an unexpected AI usage response format.",
            errorStatus: null,
          });
          return;
        }
        setState({
          orgId: organizationId,
          data: res,
          error: null,
          errorStatus: null,
        });
      })
      .catch((err) => {
        if (err instanceof DOMException && err.name === "AbortError") return;
        if (reqId !== reqRef.current) return;
        setState({
          orgId: organizationId,
          data: null,
          error:
            err instanceof ApiError
              ? err.message
              : "Unable to load AI usage metrics right now.",
          errorStatus: err instanceof ApiError ? err.status : null,
        });
      })
      .finally(() => {
        if (reqId === reqRef.current) {
          setManualLoading(false);
        }
      });

    return () => {
      controller.abort();
    };
  }, [organizationId, allowed, refreshTick]);

  if (!allowed) {
    return null;
  }

  const matchesCurrentOrg = state !== null && state.orgId === organizationId;
  const usageData = matchesCurrentOrg ? state.data : null;
  const errorMessage = matchesCurrentOrg ? state.error : null;
  const errorStatus = matchesCurrentOrg ? state.errorStatus : null;
  const isLoading = !matchesCurrentOrg || manualLoading;

  const handleRefresh = () => {
    setManualLoading(true);
    setRefreshTick((tick) => tick + 1);
  };

  const metrics = usageData ? computeAiUsageMetrics(usageData) : null;

  return (
    <section
      aria-labelledby="ai-usage-heading"
      className="rounded-xl border border-ivory-200 bg-white p-4 sm:p-5"
    >
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            <h2
              id="ai-usage-heading"
              className="text-sm font-semibold text-navy-900"
            >
              Daily AI Insights Usage &amp; Quota
            </h2>
            {metrics && (
              <Badge
                variant={BADGE_VARIANTS[metrics.tone]}
                className="text-[10.5px]"
              >
                {metrics.statusLabel}
              </Badge>
            )}
          </div>
          <p className="mt-0.5 text-xs text-ink-muted">
            Organization-scoped daily UTC counters from{" "}
            <code className="font-mono text-[11px]">
              /analytics/insights/usage
            </code>
            {metrics ? ` · ${metrics.date} (UTC)` : ""}
          </p>
        </div>

        <Button
          type="button"
          variant="outline"
          size="sm"
          disabled={isLoading}
          onClick={handleRefresh}
          className="min-h-10 sm:min-h-8.5"
        >
          <RefreshCw
            aria-hidden="true"
            className={cn("h-3.5 w-3.5", isLoading && "animate-spin")}
          />
          Refresh
        </Button>
      </div>

      {isLoading && !usageData && !errorMessage ? (
        <div
          role="status"
          aria-live="polite"
          aria-label="Loading AI usage metrics"
          className="mt-4 grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4"
        >
          <StatCardSkeleton />
          <StatCardSkeleton />
          <StatCardSkeleton />
          <StatCardSkeleton />
        </div>
      ) : errorMessage ? (
        <div className="mt-4">
          {errorStatus === 403 ? (
            <ForbiddenBlock message={errorMessage} />
          ) : (
            <ErrorBlock
              title="Could not load AI usage metrics"
              message={errorMessage}
              onRetry={handleRefresh}
            />
          )}
        </div>
      ) : metrics ? (
        <div className="mt-4 space-y-4">
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
            <StatCard
              label="Generations Used"
              value={
                metrics.dailyLimit !== null
                  ? `${metrics.generations} / ${metrics.dailyLimit}`
                  : metrics.generations
              }
              hint={
                metrics.lastGeneratedAt
                  ? `Last run ${formatDateTime(metrics.lastGeneratedAt)}`
                  : "No generations recorded today"
              }
              icon={Sparkles}
              tone={metrics.tone === "crimson" ? "crimson" : "default"}
            />

            <StatCard
              label="Remaining Today"
              value={metrics.remaining !== null ? metrics.remaining : "—"}
              hint={
                metrics.dailyLimit !== null
                  ? "Resets daily at 00:00 UTC"
                  : "No daily limit configured"
              }
              icon={Gauge}
              tone={metrics.tone === "amber" ? "amber" : metrics.tone === "crimson" ? "crimson" : "sage"}
            />

            <StatCard
              label="Cache Hits"
              value={metrics.cacheHits}
              hint={
                metrics.cacheHitRate !== null
                  ? `${metrics.cacheHitRate}% hit rate (${metrics.cacheMisses} misses)`
                  : "No cache lookups today"
              }
              icon={Zap}
              tone="default"
            />

            <StatCard
              label="Quota Rejections"
              value={metrics.quotaRejections}
              hint={
                metrics.quotaRejections > 0
                  ? "Requests rejected with HTTP 429 today"
                  : "No quota rejections today"
              }
              icon={ShieldAlert}
              tone={metrics.quotaRejections > 0 ? "amber" : "default"}
            />
          </div>

          {metrics.dailyLimit !== null && metrics.percentUsed !== null && (
            <div className="space-y-1.5 rounded-lg border border-ivory-200 bg-ivory-50/60 px-3.5 py-3">
              <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                <span className="font-medium text-navy-900">
                  Daily quota utilization ({metrics.statusLabel})
                </span>
                <span className="font-semibold text-navy-900 tabular-nums">
                  {metrics.percentUsed}%
                </span>
              </div>
              <div
                role="progressbar"
                aria-valuenow={metrics.percentUsed}
                aria-valuemin={0}
                aria-valuemax={100}
                aria-label={`Daily AI quota utilization: ${metrics.percentUsed}%`}
                className="h-2 w-full overflow-hidden rounded-full bg-ivory-200/80"
              >
                <div
                  className={cn(
                    "h-full rounded-full transition-all duration-300 motion-reduce:transition-none",
                    BAR_COLORS[metrics.tone]
                  )}
                  style={{ width: `${metrics.percentUsed}%` }}
                />
              </div>
            </div>
          )}
        </div>
      ) : null}
    </section>
  );
}
