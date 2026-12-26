import {
  AlertCircle,
  CheckCircle2,
  FolderKanban,
  Landmark,
  Users,
  Wallet,
} from "lucide-react";
import { formatMoney, parseDecimalAmount } from "@/lib/currency";
import type { BusinessAnalyticsResponse, FinancialMetric } from "@/types/dashboard";
import { cn } from "@/lib/utils";

interface KpiSummaryRowProps {
  analytics: BusinessAnalyticsResponse | null;
  selectedMetric: FinancialMetric | null;
  loading: boolean;
}

function SkeletonCard() {
  return (
    <div className="animate-pulse rounded-xl border border-ivory-200 bg-white p-4 sm:p-5">
      <div className="h-3.5 w-24 rounded bg-ivory-200" />
      <div className="mt-3 h-7 w-32 rounded bg-ivory-100" />
      <div className="mt-2.5 h-3 w-28 rounded bg-ivory-100" />
    </div>
  );
}

export function KpiSummaryRow({
  analytics,
  selectedMetric,
  loading,
}: KpiSummaryRowProps) {
  if (loading && !analytics) {
    return (
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <SkeletonCard />
        <SkeletonCard />
        <SkeletonCard />
        <SkeletonCard />
      </div>
    );
  }

  if (!analytics) return null;

  const netCashFlow = selectedMetric
    ? parseDecimalAmount(selectedMetric.net_cash_flow)
    : null;
  const outstanding = selectedMetric
    ? parseDecimalAmount(selectedMetric.outstanding_balance)
    : null;

  return (
    <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
      {/* Net Cash Flow */}
      <div className="rounded-xl border border-ivory-200 bg-white p-4 sm:p-5">
        <div className="flex items-center justify-between gap-2 text-xs font-medium text-ink-muted">
          <span>Net Cash Flow</span>
          <Wallet className="h-4 w-4 text-navy-900" />
        </div>
        {selectedMetric && netCashFlow !== null ? (
          <>
            <p
              className={cn(
                "mt-2 text-2xl font-semibold tracking-tight tabular-nums",
                netCashFlow < 0 ? "text-status-crimson" : "text-navy-900"
              )}
            >
              {formatMoney(selectedMetric.net_cash_flow, selectedMetric.currency)}
            </p>
            <p className="mt-1.5 text-xs text-ink-muted">
              Collected {formatMoney(selectedMetric.collected_revenue, selectedMetric.currency)} vs{" "}
              {formatMoney(selectedMetric.total_expenses, selectedMetric.currency)} spent
            </p>
          </>
        ) : (
          <>
            <p className="mt-2 text-lg font-semibold text-navy-900">No financial records</p>
            <p className="mt-1.5 text-xs text-ink-muted">
              No invoices, payments, or expenses in this period.
            </p>
          </>
        )}
      </div>

      {/* Outstanding on Period Invoices */}
      <div className="rounded-xl border border-ivory-200 bg-white p-4 sm:p-5">
        <div className="flex items-center justify-between gap-2 text-xs font-medium text-ink-muted">
          <span>Outstanding on Period Invoices</span>
          <Landmark className="h-4 w-4 shrink-0 text-accent-orange" />
        </div>
        {selectedMetric && outstanding !== null ? (
          <>
            <p
              className={cn(
                "mt-2 text-2xl font-semibold tracking-tight tabular-nums",
                outstanding > 0 ? "text-accent-orange" : "text-navy-900"
              )}
            >
              {formatMoney(selectedMetric.outstanding_balance, selectedMetric.currency)}
            </p>
            <p className="mt-1.5 text-xs text-ink-muted">
              Remaining amount on invoices issued during this period.
            </p>
          </>
        ) : (
          <>
            <p className="mt-2 text-lg font-semibold text-navy-900">No invoices yet</p>
            <p className="mt-1.5 text-xs text-ink-muted">
              Remaining amount on invoices issued during this period.
            </p>
          </>
        )}
      </div>

      {/* Leads & Conversion */}
      <div className="rounded-xl border border-ivory-200 bg-white p-4 sm:p-5">
        <div className="flex items-center justify-between gap-2 text-xs font-medium text-ink-muted">
          <span>Leads & Conversion</span>
          <Users className="h-4 w-4 text-navy-900" />
        </div>
        <p className="mt-2 text-2xl font-semibold tracking-tight text-navy-900 tabular-nums">
          {analytics.leads.total_leads}
          <span className="ml-2 text-sm font-normal text-ink-muted">
            {analytics.leads.total_leads === 1 ? "lead" : "leads"}
          </span>
        </p>
        <p className="mt-1.5 text-xs text-ink-muted">
          {analytics.leads.converted_leads} converted ({analytics.leads.conversion_rate}%)
        </p>
      </div>

      {/* Open & Overdue Work */}
      <div className="rounded-xl border border-ivory-200 bg-white p-4 sm:p-5">
        <div className="flex items-center justify-between gap-2 text-xs font-medium text-ink-muted">
          <span>Pending Tasks</span>
          <FolderKanban className="h-4 w-4 text-navy-900" />
        </div>
        <p className="mt-2 text-2xl font-semibold tracking-tight text-navy-900 tabular-nums">
          {analytics.tasks.pending_tasks}
          <span className="ml-2 text-sm font-normal text-ink-muted">
            across {analytics.projects.active_projects} active{" "}
            {analytics.projects.active_projects === 1 ? "project" : "projects"}
          </span>
        </p>
        <p
          className={cn(
            "mt-1.5 inline-flex items-center gap-1 text-xs",
            analytics.tasks.overdue_tasks > 0
              ? "font-medium text-accent-orange"
              : "text-status-sage"
          )}
        >
          {analytics.tasks.overdue_tasks > 0 ? (
            <>
              <AlertCircle className="h-3.5 w-3.5" />
              {analytics.tasks.overdue_tasks} overdue
            </>
          ) : (
            <>
              <CheckCircle2 className="h-3.5 w-3.5" />
              No overdue tasks
            </>
          )}
        </p>
      </div>
    </div>
  );
}
