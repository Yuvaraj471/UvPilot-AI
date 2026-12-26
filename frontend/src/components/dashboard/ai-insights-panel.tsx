"use client";

import { CheckCircle2, Info, Loader2, Sparkles } from "lucide-react";
import { ErrorBlock, ForbiddenBlock } from "@/components/app/state-blocks";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import type { AgentAnalysisResponse } from "@/types/dashboard";

interface AiInsightsPanelProps {
  insights: AgentAnalysisResponse | null;
  loading: boolean;
  error: string | null;
  errorStatus: number | null;
  disabled: boolean;
  dateRangeLabel: string;
  onGenerate: () => void;
}

export function AiInsightsPanel({
  insights,
  loading,
  error,
  errorStatus,
  disabled,
  dateRangeLabel,
  onGenerate,
}: AiInsightsPanelProps) {
  return (
    <section
      aria-labelledby="ai-insights-heading"
      className="flex h-full flex-col rounded-xl border border-ivory-200 bg-white p-5"
    >
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div>
          <h2
            id="ai-insights-heading"
            className="inline-flex items-center gap-1.5 text-sm font-semibold text-navy-900"
          >
            <Sparkles className="h-4 w-4 text-accent-orange" />
            AI Business Insights
          </h2>
          <p className="mt-0.5 text-xs text-ink-muted">
            On-demand summary for {dateRangeLabel}
          </p>
        </div>

        {insights && !loading && (
          <Badge variant="navySoft" className="text-[11px] tabular-nums">
            Confidence {Math.round(insights.confidence * 100)}%
          </Badge>
        )}
      </div>

      <div className="mt-4 flex flex-1 flex-col gap-4">
        {loading ? (
          <div
            role="status"
            aria-live="polite"
            className="flex min-h-[180px] flex-1 flex-col items-center justify-center gap-3 rounded-lg border border-ivory-200 bg-ivory-50/70 p-6 text-center"
          >
            <Loader2 className="h-5 w-5 animate-spin text-navy-900" />
            <div>
              <p className="text-sm font-medium text-navy-900">
                Analyzing your business data...
              </p>
              <p className="mt-1 text-xs text-ink-muted">
                This calls the read-only Insights Agent and may take a few seconds.
              </p>
            </div>
          </div>
        ) : error ? (
          <div className="space-y-3">
            {errorStatus === 403 ? (
              <ForbiddenBlock message={error} />
            ) : (
              <ErrorBlock
                title="Could not generate AI insights"
                message={error}
                onRetry={onGenerate}
              />
            )}
            <p className="text-xs text-ink-muted">
              Your dashboard KPIs and charts remain unaffected.
            </p>
          </div>
        ) : !insights ? (
          <div className="flex flex-1 flex-col justify-between gap-4 rounded-lg border border-dashed border-ivory-300 bg-ivory-50/60 p-5">
            <div>
              <p className="text-sm font-medium text-navy-900">
                Generate a summary on demand
              </p>
              <p className="mt-1.5 text-xs leading-relaxed text-ink-secondary">
                When requested, UvPilot-AI reviews your period totals for finances, leads,
                projects, and tasks and returns plain-language findings and practical
                recommendations. It never modifies business records.
              </p>
            </div>
            <Button
              type="button"
              variant="default"
              size="default"
              onClick={onGenerate}
              disabled={disabled}
              className="w-full sm:w-fit"
            >
              <Sparkles className="h-4 w-4" />
              Generate Insights
            </Button>
          </div>
        ) : (
          <>
            <div className="rounded-lg border border-ivory-200 bg-ivory-50/75 p-4">
              <p className="text-xs font-medium text-ink-muted">Summary</p>
              <p className="mt-1.5 text-sm leading-relaxed text-navy-900">
                {insights.summary}
              </p>
            </div>

            <div className="grid gap-3 sm:grid-cols-2">
              <div className="rounded-lg border border-ivory-200 p-3.5">
                <h3 className="text-xs font-semibold text-navy-900">Key Findings</h3>
                <ul className="mt-2 space-y-1.5 text-xs leading-relaxed text-ink-secondary">
                  {insights.findings.map((finding) => (
                    <li key={finding} className="flex items-start gap-2">
                      <span className="mt-1.5 h-1.5 w-1.5 shrink-0 rounded-full bg-accent-orange" />
                      <span>{finding}</span>
                    </li>
                  ))}
                </ul>
              </div>

              <div className="rounded-lg border border-ivory-200 p-3.5">
                <h3 className="text-xs font-semibold text-navy-900">Recommendations</h3>
                <ul className="mt-2 space-y-1.5 text-xs leading-relaxed text-ink-secondary">
                  {insights.recommendations.map((rec) => (
                    <li key={rec} className="flex items-start gap-2">
                      <CheckCircle2 className="mt-0.5 h-3.5 w-3.5 shrink-0 text-status-sage" />
                      <span>{rec}</span>
                    </li>
                  ))}
                </ul>
              </div>
            </div>

            <div className="mt-auto flex flex-wrap items-center justify-between gap-2 pt-1">
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={onGenerate}
                disabled={disabled}
              >
                <Sparkles className="h-3.5 w-3.5" />
                Refresh Insights
              </Button>
            </div>
          </>
        )}

        <div className="mt-auto flex items-start gap-2 rounded-lg border border-ivory-200 bg-ivory-50/70 px-3 py-2 text-[11px] text-ink-muted">
          <Info className="mt-0.5 h-3.5 w-3.5 shrink-0 text-navy-900" />
          <span>
            AI-generated recommendations are assistive only. Always verify figures against
            your business records before taking action.
          </span>
        </div>
      </div>
    </section>
  );
}
