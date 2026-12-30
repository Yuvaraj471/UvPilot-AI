"use client";

import { EmptyBlock } from "@/components/app/state-blocks";
import { Badge } from "@/components/ui/badge";
import { formatMoney, parseDecimalAmount } from "@/lib/currency";
import type {
  BusinessAnalyticsResponse,
  FinancialMetric,
} from "@/types/dashboard";
import { cn } from "@/lib/utils";

interface CurrencyBreakdownTableProps {
  analytics: BusinessAnalyticsResponse | null;
  selectedCurrency?: string | null;
  onSelectCurrency?: (currency: string) => void;
  loading?: boolean;
}

function getMetricKey(metric: FinancialMetric): string {
  return metric.currency.trim().toUpperCase();
}

function LoadingSkeleton() {
  return (
    <section
      aria-label="Loading currency breakdown"
      className="rounded-xl border border-ivory-200 bg-white p-5"
    >
      <div className="animate-pulse space-y-4 motion-reduce:animate-none">
        <div className="h-4 w-52 rounded bg-ivory-200" />
        <div className="h-3 w-72 max-w-full rounded bg-ivory-100" />
        <div className="space-y-2.5 pt-2">
          <div className="h-10 rounded-lg bg-ivory-100" />
          <div className="h-10 rounded-lg bg-ivory-100" />
        </div>
      </div>
    </section>
  );
}

export function CurrencyBreakdownTable({
  analytics,
  selectedCurrency = null,
  onSelectCurrency,
  loading = false,
}: CurrencyBreakdownTableProps) {
  const metrics = analytics?.financial ?? [];

  if (loading && metrics.length === 0) {
    return <LoadingSkeleton />;
  }

  const activeCode = selectedCurrency?.trim().toUpperCase() ?? null;

  return (
    <section
      aria-labelledby="currency-breakdown-heading"
      className="rounded-xl border border-ivory-200 bg-white p-4 sm:p-5"
    >
      <div className="flex flex-col gap-1 sm:flex-row sm:items-start sm:justify-between">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            <h2
              id="currency-breakdown-heading"
              className="text-sm font-semibold text-navy-900"
            >
              Financial Breakdown by Currency
            </h2>
            <Badge variant="default" className="text-[10.5px] font-medium">
              Backend-reported
            </Badge>
          </div>
          <p className="mt-0.5 text-xs text-ink-muted">
            Every returned currency is displayed separately in its original ISO
            code. Amounts are never converted or combined across currencies.
          </p>
        </div>
        {metrics.length > 0 && (
          <Badge
            variant="default"
            className="w-fit shrink-0 text-[11px] font-medium tabular-nums"
          >
            {metrics.length} {metrics.length === 1 ? "currency" : "currencies"}
          </Badge>
        )}
      </div>

      {metrics.length === 0 ? (
        <div className="mt-4">
          <EmptyBlock
            title="No financial records in this period"
            description="No invoices, payments, or recorded expenses fall within the selected date range."
          />
        </div>
      ) : (
        <div className={cn("mt-4 transition-opacity", loading && "opacity-60")}>
          {/* Desktop Table */}
          <div className="hidden overflow-hidden rounded-lg border border-ivory-200 md:block">
            <div className="overflow-x-auto">
              <table className="w-full text-left text-sm">
                <caption className="sr-only">
                  Period financial totals grouped by original currency without
                  cross-currency conversion.
                </caption>
                <thead className="border-b border-ivory-200 bg-ivory-50 text-[11px] font-semibold uppercase tracking-wide text-ink-muted">
                  <tr>
                    <th scope="col" className="px-4 py-3">
                      Currency
                    </th>
                    <th scope="col" className="px-4 py-3 text-right">
                      Invoiced Revenue
                    </th>
                    <th scope="col" className="px-4 py-3 text-right">
                      Collected Revenue
                    </th>
                    <th scope="col" className="px-4 py-3 text-right">
                      Period Invoice Outstanding
                    </th>
                    <th scope="col" className="px-4 py-3 text-right">
                      Expenses
                    </th>
                    <th scope="col" className="px-4 py-3 text-right">
                      Net Cash Flow
                    </th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-ivory-100">
                  {metrics.map((metric) => {
                    const code = getMetricKey(metric);
                    const isSelected = activeCode === code;
                    const outstanding = parseDecimalAmount(
                      metric.outstanding_balance
                    );
                    const netCashFlow = parseDecimalAmount(
                      metric.net_cash_flow
                    );

                    return (
                      <tr
                        key={code}
                        className={cn(
                          "transition-colors",
                          isSelected
                            ? "bg-ivory-50"
                            : "hover:bg-ivory-50/60"
                        )}
                      >
                        <th
                          scope="row"
                          className="whitespace-nowrap px-4 py-3.5 text-xs font-semibold text-navy-900"
                        >
                          {onSelectCurrency && metrics.length > 1 ? (
                            <button
                              type="button"
                              aria-pressed={isSelected}
                              onClick={() => onSelectCurrency(code)}
                              className="inline-flex cursor-pointer items-center gap-2 rounded-md px-1.5 py-0.5 text-left transition-colors hover:text-accent-orange focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-navy-900 focus-visible:ring-offset-2"
                            >
                              <span>{code}</span>
                              {isSelected && (
                                <Badge
                                  variant="navySoft"
                                  className="text-[10px] font-medium"
                                >
                                  Chart
                                </Badge>
                              )}
                            </button>
                          ) : (
                            <div className="inline-flex items-center gap-2">
                              <span>{code}</span>
                              {isSelected && metrics.length > 1 && (
                                <Badge
                                  variant="navySoft"
                                  className="text-[10px] font-medium"
                                >
                                  Chart
                                </Badge>
                              )}
                            </div>
                          )}
                        </th>
                        <td className="whitespace-nowrap px-4 py-3.5 text-right text-xs font-medium text-navy-900 tabular-nums">
                          {formatMoney(metric.invoiced_revenue, code)}
                        </td>
                        <td className="whitespace-nowrap px-4 py-3.5 text-right text-xs font-medium text-navy-900 tabular-nums">
                          {formatMoney(metric.collected_revenue, code)}
                        </td>
                        <td
                          className={cn(
                            "whitespace-nowrap px-4 py-3.5 text-right text-xs font-medium tabular-nums",
                            outstanding > 0
                              ? "text-accent-orange"
                              : "text-navy-900"
                          )}
                        >
                          {formatMoney(metric.outstanding_balance, code)}
                        </td>
                        <td className="whitespace-nowrap px-4 py-3.5 text-right text-xs font-medium text-navy-900 tabular-nums">
                          {formatMoney(metric.total_expenses, code)}
                        </td>
                        <td
                          className={cn(
                            "whitespace-nowrap px-4 py-3.5 text-right text-xs font-semibold tabular-nums",
                            netCashFlow < 0
                              ? "text-status-crimson"
                              : "text-navy-900"
                          )}
                        >
                          {formatMoney(metric.net_cash_flow, code)}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>

          {/* Mobile Stacked Cards */}
          <div className="space-y-3 md:hidden">
            {metrics.map((metric) => {
              const code = getMetricKey(metric);
              const isSelected = activeCode === code;
              const outstanding = parseDecimalAmount(
                metric.outstanding_balance
              );
              const netCashFlow = parseDecimalAmount(metric.net_cash_flow);

              return (
                <article
                  key={code}
                  className={cn(
                    "rounded-lg border p-3.5",
                    isSelected
                      ? "border-navy-900/30 bg-ivory-50/70"
                      : "border-ivory-200 bg-white"
                  )}
                >
                  <div className="flex items-center justify-between gap-2 border-b border-ivory-100 pb-2.5">
                    <h3 className="text-sm font-semibold text-navy-900">
                      {code}
                    </h3>
                    {onSelectCurrency && metrics.length > 1 && (
                      <button
                        type="button"
                        aria-pressed={isSelected}
                        onClick={() => onSelectCurrency(code)}
                        className={cn(
                          "rounded-md px-2.5 py-1 text-[11px] font-medium transition-colors cursor-pointer",
                          isSelected
                            ? "bg-navy-900 text-ivory-50"
                            : "border border-ivory-200 bg-ivory-50 text-ink-secondary hover:text-navy-900"
                        )}
                      >
                        {isSelected ? "Shown on chart" : "Show on chart"}
                      </button>
                    )}
                  </div>

                  <dl className="mt-3 grid grid-cols-1 gap-2.5 text-xs min-[360px]:grid-cols-2">
                    <div className="min-w-0">
                      <dt className="text-ink-muted">Invoiced Revenue</dt>
                      <dd className="mt-0.5 font-medium text-navy-900 tabular-nums [overflow-wrap:anywhere]">
                        {formatMoney(metric.invoiced_revenue, code)}
                      </dd>
                    </div>
                    <div className="min-w-0">
                      <dt className="text-ink-muted">Collected Revenue</dt>
                      <dd className="mt-0.5 font-medium text-navy-900 tabular-nums [overflow-wrap:anywhere]">
                        {formatMoney(metric.collected_revenue, code)}
                      </dd>
                    </div>
                    <div className="min-w-0">
                      <dt className="text-ink-muted">
                        Period Invoice Outstanding
                      </dt>
                      <dd
                        className={cn(
                          "mt-0.5 font-medium tabular-nums [overflow-wrap:anywhere]",
                          outstanding > 0
                            ? "text-accent-orange"
                            : "text-navy-900"
                        )}
                      >
                        {formatMoney(metric.outstanding_balance, code)}
                      </dd>
                    </div>
                    <div className="min-w-0">
                      <dt className="text-ink-muted">Expenses</dt>
                      <dd className="mt-0.5 font-medium text-navy-900 tabular-nums [overflow-wrap:anywhere]">
                        {formatMoney(metric.total_expenses, code)}
                      </dd>
                    </div>
                    <div className="min-w-0 border-t border-ivory-100 pt-2.5 min-[360px]:col-span-2">
                      <dt className="text-ink-muted">Net Cash Flow</dt>
                      <dd
                        className={cn(
                          "mt-0.5 text-sm font-semibold tabular-nums [overflow-wrap:anywhere]",
                          netCashFlow < 0
                            ? "text-status-crimson"
                            : "text-navy-900"
                        )}
                      >
                        {formatMoney(metric.net_cash_flow, code)}
                      </dd>
                    </div>
                  </dl>
                </article>
              );
            })}
          </div>

          <p className="mt-3 text-[11px] leading-relaxed text-ink-muted">
            Invoiced and Period Invoice Outstanding cover invoices issued within
            this period. Collected Revenue reflects payments dated within this
            period. Expenses include recorded (non-voided) expenses dated within
            this period. Net Cash Flow is a derived figure equal to Collected
            Revenue minus Expenses.
          </p>
        </div>
      )}
    </section>
  );
}
