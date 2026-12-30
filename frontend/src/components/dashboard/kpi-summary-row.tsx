import {
  FolderKanban,
  Landmark,
  Users,
  Wallet,
} from "lucide-react";
import { StatCardSkeleton } from "@/components/app/state-blocks";
import { StatCard } from "@/components/ui/stat-card";
import { formatMoney, parseDecimalAmount } from "@/lib/currency";
import type { BusinessAnalyticsResponse, FinancialMetric } from "@/types/dashboard";

interface KpiSummaryRowProps {
  analytics: BusinessAnalyticsResponse | null;
  selectedMetric: FinancialMetric | null;
  loading: boolean;
}

export function KpiSummaryRow({
  analytics,
  selectedMetric,
  loading,
}: KpiSummaryRowProps) {
  if (loading && !analytics) {
    return (
      <div
        role="status"
        aria-live="polite"
        aria-label="Loading key business metrics"
        className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4"
      >
        <StatCardSkeleton />
        <StatCardSkeleton />
        <StatCardSkeleton />
        <StatCardSkeleton />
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
      <StatCard
        label="Net Cash Flow"
        value={
          selectedMetric && netCashFlow !== null
            ? formatMoney(selectedMetric.net_cash_flow, selectedMetric.currency)
            : "No records"
        }
        hint={
          selectedMetric && netCashFlow !== null
            ? `Collected ${formatMoney(selectedMetric.collected_revenue, selectedMetric.currency)} vs ${formatMoney(selectedMetric.total_expenses, selectedMetric.currency)} spent`
            : "No invoices, payments, or expenses in this period."
        }
        icon={Wallet}
        tone={
          netCashFlow === null
            ? "default"
            : netCashFlow < 0
              ? "crimson"
              : "sage"
        }
        href="/app/finance"
      />

      <StatCard
        label="Outstanding Balance"
        value={
          selectedMetric && outstanding !== null
            ? formatMoney(selectedMetric.outstanding_balance, selectedMetric.currency)
            : "No invoices"
        }
        hint="Remaining amount on invoices issued during this period."
        icon={Landmark}
        tone={outstanding !== null && outstanding > 0 ? "accent" : "default"}
        href="/app/finance"
      />

      <StatCard
        label="Leads & Conversion"
        value={analytics.leads.total_leads}
        hint={`${analytics.leads.converted_leads} converted (${analytics.leads.conversion_rate}%)`}
        icon={Users}
        tone="default"
        href="/app/crm"
      />

      <StatCard
        label="Pending Tasks"
        value={analytics.tasks.pending_tasks}
        hint={
          analytics.tasks.overdue_tasks > 0
            ? `${analytics.tasks.overdue_tasks} overdue across ${analytics.projects.active_projects} active ${analytics.projects.active_projects === 1 ? "project" : "projects"}`
            : `No overdue tasks across ${analytics.projects.active_projects} active ${analytics.projects.active_projects === 1 ? "project" : "projects"}`
        }
        icon={FolderKanban}
        tone={analytics.tasks.overdue_tasks > 0 ? "amber" : "sage"}
        href="/app/projects"
      />
    </div>
  );
}
