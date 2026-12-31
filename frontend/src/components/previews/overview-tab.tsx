"use client";

import { AlertTriangle, CheckCircle2, Sparkles } from "lucide-react";
import {
  Area,
  AreaChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { Badge } from "@/components/ui/badge";
import {
  AI_OVERVIEW_INSIGHT,
  FINANCIAL_METRIC_INR,
  MONTHLY_CASH_SERIES,
} from "@/data/showcase-data";
import { formatINR, formatINRCompact } from "@/lib/utils";

export function OverviewTab() {
  return (
    <div className="space-y-5">
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <div className="rounded-xl border border-ivory-200 bg-white p-3.5 sm:p-4">
          <p className="text-[11px] font-medium text-ink-muted">Collected (INR)</p>
          <p className="mt-1 font-serif text-[19px] font-medium text-navy-900 tabular-nums sm:text-[24px]">
            {formatINR(FINANCIAL_METRIC_INR.collected_revenue)}
          </p>
          <span className="mt-1 inline-block text-[11px] text-status-sage">
            85.2% of invoiced
          </span>
        </div>

        <div className="rounded-xl border border-ivory-200 bg-white p-3.5 sm:p-4">
          <p className="text-[11px] font-medium text-ink-muted">Pending Dues</p>
          <p className="mt-1 font-serif text-[19px] font-medium text-accent-orange tabular-nums sm:text-[24px]">
            {formatINR(FINANCIAL_METRIC_INR.outstanding_balance)}
          </p>
          <span className="mt-1 inline-flex items-center gap-1 text-[11px] text-ink-muted">
            <AlertTriangle className="h-3 w-3 shrink-0 text-accent-orange" />2 overdue
          </span>
        </div>

        <div className="rounded-xl border border-ivory-200 bg-white p-3.5 sm:p-4">
          <p className="text-[11px] font-medium text-ink-muted">Lead Conversion</p>
          <p className="mt-1 font-serif text-[19px] font-medium text-navy-900 tabular-nums sm:text-[24px]">
            31.8%
          </p>
          <span className="mt-1 inline-block text-[11px] text-ink-muted">
            14 won / 44 leads
          </span>
        </div>

        <div className="rounded-xl border border-ivory-200 bg-white p-3.5 sm:p-4">
          <p className="text-[11px] font-medium text-ink-muted">Pending Tasks</p>
          <p className="mt-1 font-serif text-[19px] font-medium text-navy-900 tabular-nums sm:text-[24px]">
            17
          </p>
          <span className="mt-1 inline-block text-[11px] text-accent-orange">
            5 past due date
          </span>
        </div>
      </div>

      <div className="grid gap-4 lg:grid-cols-12">
        <div className="rounded-xl border border-ivory-200 bg-white p-4 sm:p-5 lg:col-span-7">
          <div className="mb-4 flex flex-wrap items-start justify-between gap-2">
            <div>
              <h4 className="text-sm font-semibold text-navy-900">
                Collected Revenue vs. Expenses (INR)
              </h4>
              <p className="text-xs text-ink-muted">
                Sample monthly trend · live analytics API returns period totals
              </p>
            </div>
            <div className="flex items-center gap-3 text-[11px] text-ink-muted">
              <span className="inline-flex items-center gap-1.5">
                <span className="h-2 w-2 rounded-full bg-navy-900" />
                Collected
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span className="h-2 w-2 rounded-full bg-accent-orange" />
                Expenses
              </span>
            </div>
          </div>

          <div className="h-[220px] min-w-0 w-full sm:h-[240px]">
            <ResponsiveContainer width="100%" height="100%" minWidth={0}>
              <AreaChart
                data={MONTHLY_CASH_SERIES}
                margin={{ top: 6, right: 8, left: 4, bottom: 0 }}
              >
                <defs>
                  <linearGradient id="uvNavyFill" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="5%" stopColor="#102038" stopOpacity={0.16} />
                    <stop offset="95%" stopColor="#102038" stopOpacity={0.01} />
                  </linearGradient>
                  <linearGradient id="uvOrangeFill" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="5%" stopColor="#C85A17" stopOpacity={0.14} />
                    <stop offset="95%" stopColor="#C85A17" stopOpacity={0.01} />
                  </linearGradient>
                </defs>
                <CartesianGrid strokeDasharray="3 3" stroke="#EAE2D4" vertical={false} />
                <XAxis
                  dataKey="month"
                  tick={{ fill: "#526075", fontSize: 11 }}
                  axisLine={false}
                  tickLine={false}
                />
                <YAxis
                  width={72}
                  tick={{ fill: "#526075", fontSize: 10.5 }}
                  axisLine={false}
                  tickLine={false}
                  tickFormatter={(v: number) => formatINRCompact(v)}
                />
                <Tooltip
                  contentStyle={{
                    backgroundColor: "#0B1526",
                    border: "1px solid rgba(251,248,243,0.12)",
                    borderRadius: "10px",
                    color: "#FBF8F3",
                    fontSize: "12px",
                  }}
                  itemStyle={{ color: "#FBF8F3" }}
                  labelStyle={{ color: "#DCD2C0", marginBottom: "4px" }}
                  formatter={(value, name) => {
                    const seriesLabel = typeof name === "string" ? name : "";
                    if (typeof value === "number" && Number.isFinite(value)) {
                      return [formatINR(value), seriesLabel];
                    }
                    if (typeof value === "string" && value.trim() !== "") {
                      const parsed = Number(value);
                      if (Number.isFinite(parsed)) {
                        return [formatINR(parsed), seriesLabel];
                      }
                      return [value, seriesLabel];
                    }
                    return ["—", seriesLabel];
                  }}
                />
                <Area
                  type="monotone"
                  dataKey="collected"
                  name="Collected"
                  stroke="#102038"
                  strokeWidth={2}
                  fill="url(#uvNavyFill)"
                  isAnimationActive={false}
                />
                <Area
                  type="monotone"
                  dataKey="expenses"
                  name="Expenses"
                  stroke="#C85A17"
                  strokeWidth={2}
                  fill="url(#uvOrangeFill)"
                  isAnimationActive={false}
                />
              </AreaChart>
            </ResponsiveContainer>
          </div>
        </div>

        <div className="flex flex-col justify-between rounded-xl border border-navy-900/15 bg-navy-950 p-4 text-ivory-100 sm:p-5 lg:col-span-5">
          <div>
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <Sparkles className="h-4 w-4 text-accent-orange-bright" />
                <span className="text-xs font-semibold text-ivory-50">
                  Business Snapshot Note
                </span>
              </div>
              <Badge variant="orangeDark" className="font-mono text-[10px] tabular-nums">
                {Math.round(AI_OVERVIEW_INSIGHT.confidence * 100)}% conf
              </Badge>
            </div>

            <p className="mt-3 text-xs leading-relaxed text-ivory-100/86">
              {AI_OVERVIEW_INSIGHT.summary}
            </p>

            <ul className="mt-4 space-y-2 border-t border-ivory-50/12 pt-3 text-[11.5px] leading-snug text-ivory-100/80">
              {AI_OVERVIEW_INSIGHT.recommendations.slice(0, 2).map((rec) => (
                <li key={rec} className="flex items-start gap-2">
                  <CheckCircle2 className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[#6ec29e]" />
                  <span>{rec}</span>
                </li>
              ))}
            </ul>
          </div>

          <p className="mt-4 border-t border-ivory-50/10 pt-2.5 text-[10.5px] text-ivory-100/55">
            Read-only summary. Open the AI Insights tab for full findings & limitations.
          </p>
        </div>
      </div>
    </div>
  );
}
