"use client";

import * as React from "react";
import { motion } from "framer-motion";
import {
  AlertCircle,
  Building2,
  Clock,
  FolderKanban,
  ShieldAlert,
  Sparkles,
  Users,
} from "lucide-react";
import { Badge } from "@/components/ui/badge";
import {
  FINANCIAL_METRIC_INR,
  MONTHLY_CASH_SERIES,
  SHOWCASE_ORG,
} from "@/data/showcase-data";
import { formatINR, formatINRCompact } from "@/lib/utils";

const maxCollected = Math.max(...MONTHLY_CASH_SERIES.map((m) => m.collected));

export function HeroConsolePreview() {
  return (
    <div className="relative">
      <div
        aria-hidden="true"
        className="pointer-events-none absolute -right-2.5 -bottom-2.5 hidden h-full w-full rounded-2xl border border-ivory-300/80 bg-ivory-100/70 lg:block"
      />

      {/* Desktop & Tablet Clean Business Overview Preview */}
      <motion.div
        initial={{ opacity: 0, y: 16 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.65, delay: 0.14, ease: [0.22, 1, 0.36, 1] }}
        className="relative hidden overflow-hidden rounded-2xl border border-ivory-200 bg-white shadow-[0_2px_6px_rgba(11,21,38,0.04),0_22px_52px_-24px_rgba(11,21,38,0.16)] md:block"
      >
        {/* Top chrome */}
        <div className="flex items-center justify-between border-b border-ivory-200 bg-ivory-50/90 px-4 py-2.5">
          <div className="flex items-center gap-2.5">
            <div className="flex items-center gap-1.5" aria-hidden="true">
              <span className="h-2.5 w-2.5 rounded-full bg-ivory-300" />
              <span className="h-2.5 w-2.5 rounded-full bg-ivory-300" />
              <span className="h-2.5 w-2.5 rounded-full bg-ivory-300" />
            </div>
            <div className="h-3.5 w-px bg-ivory-200" />
            <div className="flex items-center gap-1.5 text-[11.5px] font-medium text-navy-900">
              <Building2 className="h-3.5 w-3.5 text-ink-muted" />
              <span>{SHOWCASE_ORG.name}</span>
            </div>
          </div>
          <Badge variant="default" className="py-0 text-[10px]">
            Sample Preview · INR
          </Badge>
        </div>

        {/* Clean 2-column Business Snapshot */}
        <div className="grid grid-cols-12 gap-4 p-5">
          {/* Revenue & Expenses Card */}
          <div className="col-span-7 rounded-xl border border-ivory-200 bg-ivory-50/60 p-4">
            <div className="flex items-start justify-between gap-2">
              <div>
                <p className="text-[11px] font-medium tracking-[0.05em] text-ink-muted uppercase">
                  Collected Revenue (INR)
                </p>
                <p className="mt-1 font-serif text-[30px] leading-none font-medium tracking-[-0.02em] text-navy-900 tabular-nums">
                  {formatINR(FINANCIAL_METRIC_INR.collected_revenue)}
                </p>
              </div>
              <span className="rounded-full bg-status-sage-soft px-2.5 py-0.5 text-[10.5px] font-medium text-status-sage">
                Net {formatINRCompact(FINANCIAL_METRIC_INR.net_cash_flow)}
              </span>
            </div>

            <div className="mt-5 flex h-20 items-end justify-between gap-2.5 px-1">
              {MONTHLY_CASH_SERIES.map((point, index) => {
                const heightPct = Math.round((point.collected / maxCollected) * 100);
                const isLatest = index === MONTHLY_CASH_SERIES.length - 1;
                return (
                  <div key={point.month} className="flex flex-1 flex-col items-center gap-1.5">
                    <div className="flex h-16 w-full items-end overflow-hidden rounded-t-sm bg-ivory-200/60">
                      <motion.div
                        initial={{ height: 0 }}
                        animate={{ height: `${heightPct}%` }}
                        transition={{ duration: 0.6, delay: 0.25, ease: [0.22, 1, 0.36, 1] }}
                        className={
                          isLatest
                            ? "w-full rounded-t-sm bg-accent-orange"
                            : "w-full rounded-t-sm bg-navy-900"
                        }
                      />
                    </div>
                    <span className="font-mono text-[10px] text-ink-muted">{point.month}</span>
                  </div>
                );
              })}
            </div>

            <div className="mt-3.5 flex items-center justify-between border-t border-ivory-200 pt-3 text-[11px] text-ink-muted">
              <span>
                Expenses{" "}
                <strong className="font-medium text-navy-900 tabular-nums">
                  {formatINR(FINANCIAL_METRIC_INR.total_expenses)}
                </strong>
              </span>
              <span>
                Pending{" "}
                <strong className="font-medium text-accent-orange tabular-nums">
                  {formatINR(FINANCIAL_METRIC_INR.outstanding_balance)}
                </strong>
              </span>
            </div>
          </div>

          {/* Right concise operations tiles */}
          <div className="col-span-5 flex flex-col gap-3">
            <div className="grid grid-cols-2 gap-2.5">
              <div className="rounded-xl border border-ivory-200 bg-white p-3">
                <div className="flex items-center gap-1.5 text-[10.5px] font-medium text-ink-muted">
                  <Users className="h-3.5 w-3.5 text-navy-900" />
                  Leads
                </div>
                <p className="mt-1.5 font-serif text-[22px] leading-none font-medium text-navy-900 tabular-nums">
                  44
                </p>
                <p className="mt-1 text-[10.5px] text-status-sage">14 converted</p>
              </div>
              <div className="rounded-xl border border-ivory-200 bg-white p-3">
                <div className="flex items-center gap-1.5 text-[10.5px] font-medium text-ink-muted">
                  <FolderKanban className="h-3.5 w-3.5 text-navy-900" />
                  Projects
                </div>
                <p className="mt-1.5 font-serif text-[22px] leading-none font-medium text-navy-900 tabular-nums">
                  3
                </p>
                <p className="mt-1 text-[10.5px] text-accent-orange">5 pending tasks</p>
              </div>
            </div>

            {/* Active Recommendation */}
            <div className="flex flex-1 flex-col justify-between rounded-xl border border-navy-900/12 bg-navy-950 p-3.5 text-ivory-100">
              <div className="flex items-center justify-between gap-2">
                <span className="inline-flex items-center gap-1.5 text-[10px] font-semibold tracking-[0.08em] text-ivory-100/75 uppercase">
                  <Sparkles className="h-3.5 w-3.5 text-accent-orange-bright" />
                  AI Insight (Sample)
                </span>
                <span className="font-mono text-[10px] text-[#f7b185] tabular-nums">
                  91%
                </span>
              </div>
              <p className="mt-2 text-[11.5px] leading-relaxed text-ivory-100/86">
                Follow up on two overdue wholesale invoices totalling {formatINR(217000)}{" "}
                before the next dispatch cycle.
              </p>
            </div>
          </div>

          {/* Automation Activity Strip */}
          <div className="col-span-12 flex items-center justify-between gap-3 rounded-xl border border-accent-orange-border bg-accent-orange-soft/65 px-4 py-2.5">
            <div className="flex min-w-0 items-center gap-2.5">
              <ShieldAlert className="h-4 w-4 shrink-0 text-accent-orange" />
              <p className="truncate text-xs font-medium text-navy-900">
                Overdue invoice reminder notification{" "}
                <span className="font-normal text-ink-secondary">
                  paused for manager review
                </span>
              </p>
            </div>
            <span className="inline-flex shrink-0 items-center gap-1 rounded-md border border-accent-orange-border bg-white px-2 py-0.5 font-mono text-[10px] font-medium text-accent-orange">
              <Clock className="h-3 w-3" />
              awaiting_approval
            </span>
          </div>
        </div>
      </motion.div>

      {/* Dedicated Mobile Hero Card (clean down to 320px) */}
      <motion.div
        initial={{ opacity: 0, y: 14 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.55, delay: 0.12, ease: [0.22, 1, 0.36, 1] }}
        className="space-y-3 md:hidden"
      >
        <div className="rounded-2xl border border-ivory-200 bg-white p-4 shadow-[0_10px_28px_-18px_rgba(11,21,38,0.16)]">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="text-[11px] font-medium tracking-[0.05em] text-ink-muted uppercase">
              {SHOWCASE_ORG.name}
            </span>
            <Badge variant="default" className="py-0 text-[10px]">
              Sample · INR
            </Badge>
          </div>

          <div className="mt-3">
            <p className="text-[11px] text-ink-muted">Collected Revenue</p>
            <p className="mt-0.5 font-serif text-[30px] leading-none font-medium text-navy-900 tabular-nums">
              {formatINR(FINANCIAL_METRIC_INR.collected_revenue)}
            </p>
          </div>

          <div className="mt-4 grid grid-cols-2 gap-3 border-t border-ivory-200 pt-3">
            <div>
              <p className="text-[10.5px] text-ink-muted">Expenses</p>
              <p className="mt-0.5 text-sm font-semibold text-navy-900 tabular-nums">
                {formatINR(FINANCIAL_METRIC_INR.total_expenses)}
              </p>
            </div>
            <div>
              <p className="text-[10.5px] text-ink-muted">Pending Dues</p>
              <p className="mt-0.5 text-sm font-semibold text-accent-orange tabular-nums">
                {formatINR(FINANCIAL_METRIC_INR.outstanding_balance)}
              </p>
            </div>
            <div>
              <p className="text-[10.5px] text-ink-muted">Leads</p>
              <p className="mt-0.5 text-sm font-semibold text-navy-900 tabular-nums">
                44 <span className="text-xs font-normal text-ink-muted">(14 won)</span>
              </p>
            </div>
            <div>
              <p className="text-[10.5px] text-ink-muted">Projects & Tasks</p>
              <p className="mt-0.5 text-sm font-semibold text-navy-900 tabular-nums">
                3 <span className="text-xs font-normal text-accent-orange">· 5 due</span>
              </p>
            </div>
          </div>
        </div>

        <div className="rounded-2xl border border-accent-orange-border bg-accent-orange-soft/75 p-3.5">
          <div className="flex items-start gap-2.5">
            <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-accent-orange" />
            <div className="min-w-0">
              <p className="text-xs font-semibold text-navy-900">
                Reminder paused for approval
              </p>
              <p className="mt-0.5 text-xs leading-relaxed text-ink-secondary">
                External customer notifications wait for another manager or admin to review.
              </p>
            </div>
          </div>
        </div>
      </motion.div>
    </div>
  );
}
