"use client";

import { CheckCircle2, Info, Sparkles } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { AI_OVERVIEW_INSIGHT, FINANCIAL_METRIC_INR } from "@/data/showcase-data";
import { formatINR } from "@/lib/utils";

export function AiInsightsTab() {
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <div className="flex flex-wrap items-center gap-2">
            <h4 className="text-sm font-semibold text-navy-900">
              AI Business Insights Briefing
            </h4>
            <Badge variant="sage" className="py-0 text-[10px]">API connected</Badge>
          </div>
          <p className="mt-0.5 text-xs text-ink-muted">
            Sample output mirroring GET /api/v1/analytics/insights (live inside /app)
          </p>
        </div>
        <Badge variant="navySoft" className="font-mono text-[10px] tabular-nums">
          Confidence {Math.round(AI_OVERVIEW_INSIGHT.confidence * 100)}%
        </Badge>
      </div>

      {/* Main Executive Briefing Card */}
      <div className="rounded-xl border border-navy-900/15 bg-navy-950 p-5 text-ivory-100">
        <div className="flex items-center gap-2">
          <Sparkles className="h-4 w-4 text-accent-orange-bright" />
          <span className="font-mono text-[11px] tracking-[0.08em] text-ivory-100/75 uppercase">
            Executive Summary
          </span>
        </div>
        <p className="mt-2.5 text-sm leading-relaxed text-ivory-50">
          {AI_OVERVIEW_INSIGHT.summary}
        </p>

        <div className="mt-4 grid grid-cols-2 gap-3 border-t border-ivory-50/12 pt-4 sm:grid-cols-3">
          <div>
            <p className="text-[10.5px] text-ivory-100/55">Net Cash Flow</p>
            <p className="mt-0.5 font-mono text-sm font-medium text-[#6ec29e] tabular-nums">
              {formatINR(FINANCIAL_METRIC_INR.net_cash_flow)}
            </p>
          </div>
          <div>
            <p className="text-[10.5px] text-ivory-100/55">Pending Dues</p>
            <p className="mt-0.5 font-mono text-sm font-medium text-[#f7b185] tabular-nums">
              {formatINR(FINANCIAL_METRIC_INR.outstanding_balance)}
            </p>
          </div>
          <div className="col-span-2 sm:col-span-1">
            <p className="text-[10.5px] text-ivory-100/55">Lead Conversion</p>
            <p className="mt-0.5 font-mono text-sm font-medium text-ivory-50 tabular-nums">
              31.8%
            </p>
          </div>
        </div>
      </div>

      {/* Findings & Recommendations */}
      <div className="grid gap-4 md:grid-cols-2">
        <div className="rounded-xl border border-ivory-200 bg-white p-4">
          <h5 className="font-mono text-[10.5px] font-semibold tracking-[0.1em] text-ink-muted uppercase">
            Key Findings
          </h5>
          <ul className="mt-3 space-y-2.5 text-xs leading-relaxed text-ink-secondary">
            {AI_OVERVIEW_INSIGHT.findings.map((finding) => (
              <li key={finding} className="flex items-start gap-2">
                <span className="mt-1.5 h-1.5 w-1.5 shrink-0 rounded-full bg-accent-orange" />
                <span>{finding}</span>
              </li>
            ))}
          </ul>
        </div>

        <div className="rounded-xl border border-ivory-200 bg-white p-4">
          <h5 className="font-mono text-[10.5px] font-semibold tracking-[0.1em] text-ink-muted uppercase">
            Practical Recommendations
          </h5>
          <ul className="mt-3 space-y-2.5 text-xs leading-relaxed text-ink-secondary">
            {AI_OVERVIEW_INSIGHT.recommendations.map((rec) => (
              <li key={rec} className="flex items-start gap-2">
                <CheckCircle2 className="mt-0.5 h-3.5 w-3.5 shrink-0 text-status-sage" />
                <span>{rec}</span>
              </li>
            ))}
          </ul>
        </div>
      </div>

      <div className="flex items-start gap-2.5 rounded-xl border border-ivory-200 bg-ivory-100/80 p-3.5 text-xs text-ink-secondary">
        <Info className="mt-0.5 h-4 w-4 shrink-0 text-navy-900" />
        <p>
          <strong>Demonstration notice:</strong> The Insights Agent is connected in the
          signed-in Business Overview Dashboard via{" "}
          <code className="break-all font-mono text-[11px] text-navy-900">
            GET /api/v1/analytics/insights
          </code>
          . The figures above are sample INR data.
        </p>
      </div>
    </div>
  );
}
