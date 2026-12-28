"use client";

import * as React from "react";
import { Badge } from "@/components/ui/badge";
import { LEADS_DATA, type LeadItem } from "@/data/showcase-data";
import { cn, formatINR } from "@/lib/utils";

const STATUS_BADGE: Record<LeadItem["status"], "default" | "navySoft" | "sage" | "orange"> = {
  new: "default",
  contacted: "navySoft",
  qualified: "orange",
  converted: "sage",
  lost: "default",
};

const PRIORITY_DOT: Record<LeadItem["priority"], string> = {
  hot: "bg-accent-orange",
  warm: "bg-status-amber",
  cold: "bg-status-slate",
};

export function CrmTab() {
  const [filter, setFilter] = React.useState<"all" | "hot" | "warm" | "cold">("all");

  const filtered =
    filter === "all"
      ? LEADS_DATA
      : LEADS_DATA.filter((lead) => lead.priority === filter);

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <div className="flex flex-wrap items-center gap-2">
            <h4 className="text-sm font-semibold text-navy-900">CRM — Potential Customers</h4>
            <Badge variant="sage" className="py-0 text-[10px]">Live in app</Badge>
          </div>
          <p className="mt-0.5 text-xs text-ink-muted">
            Sample data. Priority scores &amp; estimated INR values are demo-only — live CRM
            does not yet expose AI lead scoring or deal values.
          </p>
        </div>

        <div
          role="group"
          aria-label="Filter leads by priority"
          className="flex items-center gap-1 rounded-lg border border-ivory-200 bg-white p-1"
        >
          {(["all", "hot", "warm", "cold"] as const).map((item) => (
            <button
              key={item}
              type="button"
              onClick={() => setFilter(item)}
              aria-pressed={filter === item}
              className={cn(
                "rounded-md px-2.5 py-1 text-[11px] font-medium capitalize transition-colors cursor-pointer",
                filter === item
                  ? "bg-navy-900 text-ivory-50"
                  : "text-ink-muted hover:text-navy-900"
              )}
            >
              {item}
            </button>
          ))}
        </div>
      </div>

      {/* Desktop Table */}
      <div className="hidden overflow-x-auto rounded-xl border border-ivory-200 bg-white md:block">
        <table className="w-full border-collapse text-left text-xs">
          <thead>
            <tr className="border-b border-ivory-200 bg-ivory-50/80 text-[10.5px] font-medium tracking-[0.05em] text-ink-muted uppercase">
              <th className="px-4 py-3">Enquiry / Account</th>
              <th className="px-4 py-3">City</th>
              <th className="px-4 py-3">Priority</th>
              <th className="px-4 py-3">Stage</th>
              <th className="px-4 py-3 text-right">Est. Value (INR)</th>
              <th className="px-4 py-3 text-right">Updated</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-ivory-200/70">
            {filtered.map((lead) => (
              <tr key={lead.id} className="transition-colors hover:bg-ivory-50/60">
                <td className="px-4 py-3.5">
                  <p className="font-semibold text-navy-900">{lead.name}</p>
                  <p className="text-[11px] text-ink-muted">
                    {lead.company} · {lead.source}
                  </p>
                </td>
                <td className="px-4 py-3.5 text-ink-secondary">{lead.city}</td>
                <td className="px-4 py-3.5">
                  <span className="inline-flex items-center gap-1.5 font-mono text-[11px] capitalize text-navy-900">
                    <span className={cn("h-2 w-2 rounded-full", PRIORITY_DOT[lead.priority])} />
                    {lead.priority}
                  </span>
                </td>
                <td className="px-4 py-3.5">
                  <Badge variant={STATUS_BADGE[lead.status]} className="capitalize text-[10px]">
                    {lead.status}
                  </Badge>
                </td>
                <td className="px-4 py-3.5 text-right font-mono font-medium text-navy-900 tabular-nums">
                  {formatINR(lead.value)}
                </td>
                <td className="px-4 py-3.5 text-right text-ink-muted">{lead.updatedAt}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      {/* Mobile Cards */}
      <div className="space-y-2.5 md:hidden">
        {filtered.map((lead) => (
          <div
            key={lead.id}
            className="rounded-xl border border-ivory-200 bg-white p-3.5"
          >
            <div className="flex items-start justify-between gap-2">
              <div className="min-w-0">
                <p className="truncate text-sm font-semibold text-navy-900">{lead.name}</p>
                <p className="text-xs text-ink-muted">
                  {lead.company} · {lead.city}
                </p>
              </div>
              <Badge variant={STATUS_BADGE[lead.status]} className="capitalize text-[10px]">
                {lead.status}
              </Badge>
            </div>
            <div className="mt-3 flex items-center justify-between border-t border-ivory-200 pt-2.5 text-xs">
              <span className="inline-flex items-center gap-1.5 font-mono capitalize text-ink-secondary">
                <span className={cn("h-2 w-2 rounded-full", PRIORITY_DOT[lead.priority])} />
                {lead.priority} priority
              </span>
              <span className="font-mono font-semibold text-navy-900 tabular-nums">
                {formatINR(lead.value)}
              </span>
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}
