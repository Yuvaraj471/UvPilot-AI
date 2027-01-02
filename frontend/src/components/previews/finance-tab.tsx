"use client";

import {
  Bar,
  BarChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { Badge } from "@/components/ui/badge";
import {
  FINANCIAL_METRIC_INR,
  INVOICES_DATA,
  MONTHLY_CASH_SERIES,
  type InvoiceItem,
} from "@/data/showcase-data";
import { formatINR, formatINRCompact } from "@/lib/utils";

const INVOICE_BADGE: Record<InvoiceItem["status"], "sage" | "orange" | "amber" | "default"> = {
  paid: "sage",
  overdue: "orange",
  partial: "amber",
  sent: "default",
};

export function FinanceTab() {
  return (
    <div className="space-y-5">
      {/* INR Ledger Summary */}
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-5">
        {[
          { label: "Invoiced", value: FINANCIAL_METRIC_INR.invoiced_revenue, tone: "text-navy-900" },
          { label: "Collected", value: FINANCIAL_METRIC_INR.collected_revenue, tone: "text-navy-900" },
          { label: "Pending Dues", value: FINANCIAL_METRIC_INR.outstanding_balance, tone: "text-accent-orange" },
          { label: "Expenses", value: FINANCIAL_METRIC_INR.total_expenses, tone: "text-navy-900" },
          { label: "Net Cash Flow", value: FINANCIAL_METRIC_INR.net_cash_flow, tone: "text-status-sage" },
        ].map((item) => (
          <div
            key={item.label}
            className="rounded-xl border border-ivory-200 bg-white p-3.5 last:col-span-2 lg:last:col-span-1"
          >
            <p className="text-[10.5px] font-medium text-ink-muted">{item.label}</p>
            <p className={`mt-1 font-serif text-[18px] font-medium tabular-nums sm:text-[20px] ${item.tone}`}>
              {formatINR(item.value)}
            </p>
          </div>
        ))}
      </div>

      {/* Invoiced vs Collected Bar Chart */}
      <div className="rounded-xl border border-ivory-200 bg-white p-4 sm:p-5">
        <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <h4 className="text-sm font-semibold text-navy-900">
                Invoiced vs. Collected (INR)
              </h4>
              <Badge variant="sage" className="py-0 text-[10px]">Live in app</Badge>
            </div>
            <p className="mt-0.5 text-xs text-ink-muted">
              Sample monthly breakdown · multi-currency INR ledger in the signed-in workspace
            </p>
          </div>
          <div className="flex items-center gap-3 text-[11px] text-ink-muted">
            <span className="inline-flex items-center gap-1.5">
              <span className="h-2 w-2 rounded-xs bg-ivory-300" />
              Invoiced
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span className="h-2 w-2 rounded-xs bg-navy-900" />
              Collected
            </span>
          </div>
        </div>

        <div className="h-[200px] w-full">
          <ResponsiveContainer width="100%" height="100%">
            <BarChart
              data={MONTHLY_CASH_SERIES}
              margin={{ top: 4, right: 6, left: 4, bottom: 0 }}
            >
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
              <Bar dataKey="invoiced" name="Invoiced" fill="#DCD2C0" radius={[4, 4, 0, 0]} />
              <Bar dataKey="collected" name="Collected" fill="#102038" radius={[4, 4, 0, 0]} />
            </BarChart>
          </ResponsiveContainer>
        </div>
      </div>

      {/* Invoices Table (Desktop) */}
      <div className="hidden overflow-x-auto rounded-xl border border-ivory-200 bg-white md:block">
        <div className="flex items-center justify-between border-b border-ivory-200 bg-ivory-50/70 px-4 py-2.5">
          <span className="text-xs font-semibold text-navy-900">Sample Invoices</span>
          <span className="text-[11px] text-ink-muted">Values in INR</span>
        </div>
        <table className="w-full border-collapse text-left text-xs">
          <thead>
            <tr className="border-b border-ivory-200 text-[10.5px] font-medium tracking-[0.05em] text-ink-muted uppercase">
              <th className="px-4 py-2.5">Invoice</th>
              <th className="px-4 py-2.5">Client</th>
              <th className="px-4 py-2.5">Due Date</th>
              <th className="px-4 py-2.5">Status</th>
              <th className="px-4 py-2.5 text-right">Amount</th>
              <th className="px-4 py-2.5 text-right">Balance Due</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-ivory-200/70">
            {INVOICES_DATA.map((inv) => (
              <tr key={inv.id} className="hover:bg-ivory-50/60">
                <td className="px-4 py-3 font-mono font-medium text-navy-900">{inv.id}</td>
                <td className="px-4 py-3 text-ink-secondary">{inv.client}</td>
                <td className="px-4 py-3 text-ink-muted">{inv.dueDate}</td>
                <td className="px-4 py-3">
                  <Badge variant={INVOICE_BADGE[inv.status]} className="capitalize text-[10px]">
                    {inv.status}
                  </Badge>
                </td>
                <td className="px-4 py-3 text-right font-mono text-navy-900 tabular-nums">
                  {formatINR(inv.amount)}
                </td>
                <td className="px-4 py-3 text-right font-mono font-medium text-navy-900 tabular-nums">
                  {formatINR(inv.amount - inv.paidAmount)}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      {/* Invoices Cards (Mobile) */}
      <div className="space-y-2.5 md:hidden">
        {INVOICES_DATA.map((inv) => (
          <div key={inv.id} className="rounded-xl border border-ivory-200 bg-white p-3.5">
            <div className="flex items-start justify-between gap-2">
              <div className="min-w-0">
                <p className="font-mono text-xs font-semibold text-navy-900">{inv.id}</p>
                <p className="truncate text-xs text-ink-muted">{inv.client}</p>
              </div>
              <Badge variant={INVOICE_BADGE[inv.status]} className="capitalize text-[10px]">
                {inv.status}
              </Badge>
            </div>
            <div className="mt-2.5 flex items-center justify-between border-t border-ivory-200 pt-2 text-xs">
              <span className="text-ink-muted">Due {inv.dueDate}</span>
              <span className="font-mono font-semibold text-navy-900 tabular-nums">
                {formatINR(inv.amount)}
              </span>
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}
