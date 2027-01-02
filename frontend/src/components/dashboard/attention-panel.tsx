import Link from "next/link";
import {
  AlertCircle,
  ArrowRight,
  CheckCircle2,
  Clock,
  ShieldAlert,
} from "lucide-react";
import { ErrorBlock } from "@/components/app/state-blocks";
import { Skeleton } from "@/components/ui/skeleton";
import { canViewPendingApprovalBadge } from "@/lib/app-shell-helpers";
import { formatMoney, parseDecimalAmount } from "@/lib/currency";
import {
  buildAttentionItems,
  type AttentionSeverity,
} from "@/lib/dashboard-helpers";
import { cn } from "@/lib/utils";
import type { MemberRole } from "@/types/api";
import type { AutomationExecutionSummaryResponse } from "@/types/automations";
import type {
  BusinessAnalyticsResponse,
  FinancialMetric,
} from "@/types/dashboard";

const SEVERITY_STYLES: Record<
  AttentionSeverity,
  { card: string; iconWrap: string; cta: string; Icon: React.ComponentType<{ className?: string }> }
> = {
  accent: {
    card: "border-accent-orange-border bg-accent-orange-soft/45 hover:border-accent-orange",
    iconWrap: "bg-white text-accent-orange border-accent-orange-border",
    cta: "text-accent-orange",
    Icon: ShieldAlert,
  },
  amber: {
    card: "border-status-amber/25 bg-status-amber-soft/50 hover:border-status-amber/60",
    iconWrap: "bg-white text-status-amber border-status-amber/25",
    cta: "text-status-amber",
    Icon: Clock,
  },
  crimson: {
    card: "border-status-crimson/25 bg-status-crimson-soft/55 hover:border-status-crimson/60",
    iconWrap: "bg-white text-status-crimson border-status-crimson/25",
    cta: "text-status-crimson",
    Icon: AlertCircle,
  },
};

interface AttentionPanelProps {
  analytics: BusinessAnalyticsResponse | null;
  selectedMetric: FinancialMetric | null;
  pendingApprovalsCount: number | null;
  executionSummary: AutomationExecutionSummaryResponse | null;
  role: MemberRole | null;
  loadingRole: boolean;
  loading: boolean;
  hasAnyError: boolean;
  onRetry?: () => void;
}

export function AttentionPanel({
  analytics,
  selectedMetric,
  pendingApprovalsCount,
  executionSummary,
  role,
  loadingRole,
  loading,
  hasAnyError,
  onRetry,
}: AttentionPanelProps) {
  const canViewApprovals = !loadingRole && canViewPendingApprovalBadge(role);
  const items = buildAttentionItems({
    analytics,
    selectedMetric,
    pendingApprovalsCount,
    executionSummary,
    canViewApprovals,
    parseAmount: parseDecimalAmount,
    formatAmount: formatMoney,
  });

  // Never render an "All clear" empty state when data is still loading or failed.
  const isInitialLoading =
    loading && !analytics && pendingApprovalsCount === null && !executionSummary;
  const allUnavailable =
    !loading && hasAnyError && !analytics && pendingApprovalsCount === null && !executionSummary;

  return (
    <section
      aria-labelledby="attention-panel-heading"
      className="rounded-xl border border-ivory-200 bg-white p-4 sm:p-5"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h2
            id="attention-panel-heading"
            className="text-sm font-semibold text-navy-900"
          >
            Work Requiring Attention
          </h2>
          <p className="mt-0.5 text-xs text-ink-muted">
            Actionable items from live analytics and workflow status
          </p>
        </div>

        {!isInitialLoading && !allUnavailable && items.length > 0 && (
          <span className="inline-flex items-center rounded-full border border-accent-orange-border bg-accent-orange-soft px-2.5 py-0.5 text-[11px] font-medium text-accent-orange tabular-nums">
            {items.length} {items.length === 1 ? "item" : "items"}
          </span>
        )}
      </div>

      {isInitialLoading ? (
        <div
          role="status"
          aria-live="polite"
          aria-label="Loading attention items"
          className="mt-4 grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3"
        >
          <Skeleton className="h-24 rounded-xl" />
          <Skeleton className="h-24 rounded-xl" />
          <Skeleton className="h-24 rounded-xl" />
        </div>
      ) : allUnavailable ? (
        <div className="mt-4">
          <ErrorBlock
            title="Could not check items requiring attention"
            message="Analytics and workflow status could not be loaded right now."
            onRetry={onRetry}
          />
        </div>
      ) : items.length === 0 ? (
        <div className="mt-4 flex items-center gap-3 rounded-lg border border-status-sage/20 bg-status-sage-soft/55 px-4 py-3 text-xs text-navy-900">
          <CheckCircle2
            aria-hidden="true"
            className="h-4 w-4 shrink-0 text-status-sage"
          />
          <div>
            <p className="font-medium">No urgent items found</p>
            <p className="mt-0.5 text-[11px] text-ink-secondary">
              {hasAnyError
                ? "Some dashboard sections could not be loaded — check error notices below."
                : "No overdue tasks, overdue projects, unpaid balances, or pending reviews in this view."}
            </p>
          </div>
        </div>
      ) : (
        <div className="mt-4 grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {items.map((item) => {
            const style = SEVERITY_STYLES[item.severity];
            const Icon = style.Icon;
            return (
              <Link
                key={item.id}
                href={item.href}
                className={cn(
                  "group flex flex-col justify-between gap-3 rounded-xl border p-4 transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent-orange",
                  style.card
                )}
              >
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0">
                    <p className="text-xs font-medium text-ink-secondary">
                      {item.label}
                    </p>
                    <p className="mt-1 text-xl font-semibold tracking-tight text-navy-900 tabular-nums">
                      {item.value}
                    </p>
                  </div>
                  <span
                    className={cn(
                      "inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border",
                      style.iconWrap
                    )}
                  >
                    <Icon className="h-4 w-4" aria-hidden="true" />
                  </span>
                </div>

                <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1.5 text-[11px]">
                  <span className="min-w-0 leading-snug text-ink-secondary">
                    {item.detail}
                  </span>
                  <span
                    className={cn(
                      "inline-flex shrink-0 items-center gap-1 font-semibold",
                      style.cta
                    )}
                  >
                    {item.cta}
                    <ArrowRight
                      aria-hidden="true"
                      className="h-3 w-3 transition-transform group-hover:translate-x-0.5 motion-reduce:transform-none"
                    />
                  </span>
                </div>
              </Link>
            );
          })}
        </div>
      )}
    </section>
  );
}
