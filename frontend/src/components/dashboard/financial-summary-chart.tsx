"use client";

import { useId } from "react";
import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { EmptyBlock } from "@/components/app/state-blocks";
import { formatMoney, formatMoneyCompact, parseDecimalAmount } from "@/lib/currency";
import { buildFinancialChartAriaSummary } from "@/lib/finance-helpers";
import type { FinancialMetric } from "@/types/dashboard";
import { cn } from "@/lib/utils";

interface FinancialSummaryChartProps {
  metrics: FinancialMetric[];
  selectedCurrency: string | null;
  onSelectCurrency: (currency: string) => void;
  loading: boolean;
}

const SHORT_AXIS_LABELS: Record<string, string> = {
  "Period Invoice Outstanding": "Period Outstd.",
};

export function FinancialSummaryChart({
  metrics,
  selectedCurrency,
  onSelectCurrency,
  loading,
}: FinancialSummaryChartProps) {
  const summaryId = useId();
  const activeMetric =
    metrics.find((m) => m.currency.toUpperCase() === selectedCurrency?.toUpperCase()) ??
    metrics[0] ??
    null;

  if (loading && metrics.length === 0) {
    return (
      <div className="h-[340px] animate-pulse rounded-xl border border-ivory-200 bg-white p-5 motion-reduce:animate-none">
        <div className="h-4 w-40 rounded bg-ivory-200" />
        <div className="mt-6 h-[220px] rounded-lg bg-ivory-100" />
      </div>
    );
  }

  const chartData = activeMetric
    ? [
        {
          label: "Invoiced",
          value: parseDecimalAmount(activeMetric.invoiced_revenue),
          color: "#3B5273",
        },
        {
          label: "Collected",
          value: parseDecimalAmount(activeMetric.collected_revenue),
          color: "#102038",
        },
        {
          label: "Expenses",
          value: parseDecimalAmount(activeMetric.total_expenses),
          color: "#C85A17",
        },
        {
          label: "Period Invoice Outstanding",
          value: parseDecimalAmount(activeMetric.outstanding_balance),
          color: "#A15C07",
        },
      ]
    : [];

  return (
    <section
      aria-labelledby="financial-summary-heading"
      className="flex h-full flex-col rounded-xl border border-ivory-200 bg-white p-5"
    >
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2
            id="financial-summary-heading"
            className="text-sm font-semibold text-navy-900"
          >
            Financial Summary
          </h2>
          <p className="mt-0.5 text-xs text-ink-muted">
            Period totals grouped by original currency (no currency conversion)
          </p>
        </div>

        {metrics.length > 1 && (
          <div
            role="group"
            aria-label="Select currency"
            className="inline-flex items-center gap-1 rounded-lg border border-ivory-200 bg-ivory-50 p-1"
          >
            {metrics.map((metric) => {
              const code = metric.currency.toUpperCase();
              const isSelected = code === activeMetric?.currency.toUpperCase();
              return (
                <button
                  key={code}
                  type="button"
                  aria-pressed={isSelected}
                  onClick={() => onSelectCurrency(code)}
                  className={cn(
                    "min-h-[36px] rounded-md px-2.5 py-1 text-[11px] font-medium transition-colors cursor-pointer motion-reduce:transition-none sm:min-h-0",
                    isSelected
                      ? "bg-navy-900 text-ivory-50"
                      : "text-ink-muted hover:text-navy-900"
                  )}
                >
                  {code}
                </button>
              );
            })}
          </div>
        )}
      </div>

      {!activeMetric ? (
        <div className="mt-5 flex-1">
          <EmptyBlock
            title="No financial records in this date range"
            description="Record invoices, payments, or expenses to view period totals here."
          />
        </div>
      ) : (
        <div className="mt-5 flex flex-1 flex-col justify-between gap-4">
          <div
            role="group"
            aria-labelledby="financial-summary-heading"
            aria-describedby={summaryId}
            className="h-[220px] w-full sm:h-[240px]"
          >
            <p id={summaryId} className="sr-only">
              {buildFinancialChartAriaSummary(activeMetric, formatMoney)}
            </p>
            <ResponsiveContainer width="100%" height="100%">
              <BarChart
                data={chartData}
                margin={{ top: 8, right: 8, left: 4, bottom: 0 }}
              >
                <CartesianGrid strokeDasharray="3 3" stroke="#EAE2D4" vertical={false} />
                <XAxis
                  dataKey="label"
                  tick={{ fill: "#526075", fontSize: 11 }}
                  axisLine={false}
                  tickLine={false}
                  tickFormatter={(label: string) => SHORT_AXIS_LABELS[label] ?? label}
                />
                <YAxis
                  width={68}
                  tick={{ fill: "#526075", fontSize: 10.5 }}
                  axisLine={false}
                  tickLine={false}
                  tickFormatter={(v: number) =>
                    formatMoneyCompact(v, activeMetric.currency)
                  }
                />
                <Tooltip
                  cursor={{ fill: "rgba(244, 239, 230, 0.5)" }}
                  contentStyle={{
                    backgroundColor: "#0B1526",
                    border: "1px solid rgba(251,248,243,0.12)",
                    borderRadius: "10px",
                    color: "#FBF8F3",
                    fontSize: "12px",
                  }}
                  formatter={(value) => {
                    if (typeof value === "number" && Number.isFinite(value)) {
                      return [formatMoney(value, activeMetric.currency), "Total"];
                    }
                    if (typeof value === "string" && value.trim() !== "") {
                      const parsed = Number(value);
                      if (Number.isFinite(parsed)) {
                        return [formatMoney(parsed, activeMetric.currency), "Total"];
                      }
                      return [value, "Total"];
                    }
                    return ["—", "Total"];
                  }}
                />
                <Bar dataKey="value" radius={[6, 6, 0, 0]} maxBarSize={56}>
                  {chartData.map((entry) => (
                    <Cell key={entry.label} fill={entry.color} />
                  ))}
                </Bar>
              </BarChart>
            </ResponsiveContainer>
          </div>

          <div className="grid grid-cols-2 gap-3 border-t border-ivory-200 pt-3.5 text-xs sm:grid-cols-4">
            {chartData.map((item) => (
              <div key={item.label}>
                <p className="inline-flex items-start gap-1.5 text-[11px] leading-snug text-ink-muted">
                  <span
                    className="mt-1 h-2 w-2 shrink-0 rounded-xs"
                    style={{ backgroundColor: item.color }}
                  />
                  <span>{item.label}</span>
                </p>
                <p className="mt-0.5 font-semibold text-navy-900 tabular-nums">
                  {formatMoney(item.value, activeMetric.currency)}
                </p>
              </div>
            ))}
          </div>
        </div>
      )}
    </section>
  );
}
