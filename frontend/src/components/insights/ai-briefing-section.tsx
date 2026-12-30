"use client";

import * as React from "react";
import {
  Check,
  CheckCircle2,
  ChevronDown,
  Copy,
  Info,
  Loader2,
  RefreshCw,
  Sparkles,
} from "lucide-react";
import { ErrorBlock, ForbiddenBlock } from "@/components/app/state-blocks";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import type {
  AgentAnalysisResponse,
  BusinessAnalyticsResponse,
} from "@/types/dashboard";

interface AiBriefingSectionProps {
  insights: AgentAnalysisResponse | null;
  analytics: BusinessAnalyticsResponse | null;
  hasRequested: boolean;
  loading: boolean;
  error: string | null;
  errorStatus?: number | null;
  dateRangeLabel: string;
  disabled?: boolean;
  onGenerate: () => void;
}

function getConfidencePercent(confidence: number): number | null {
  if (!Number.isFinite(confidence)) return null;
  return Math.round(Math.min(1, Math.max(0, confidence)) * 100);
}

function buildBriefingPlainText(
  insights: AgentAnalysisResponse,
  dateRangeLabel: string,
  confidencePercent: number | null
): string {
  const confidenceLine =
    confidencePercent !== null
      ? `Model-reported confidence: ${confidencePercent}% (not verified prediction accuracy)`
      : "Model-reported confidence: unavailable (not verified prediction accuracy)";

  const lines: string[] = [
    `UvPilot-AI Business Briefing (${dateRangeLabel})`,
    "Provider: Google Gemini (on-demand, read-only)",
    confidenceLine,
    "",
    "Summary",
    insights.summary,
    "",
    "Key Findings",
    ...insights.findings.map((finding) => `- ${finding}`),
    "",
    "Recommendations",
    ...insights.recommendations.map((rec) => `- ${rec}`),
    "",
    "Note: AI-generated from period aggregate totals. Verify figures against source records before acting.",
  ];
  return lines.join("\n");
}

function buildSafePayloadPreview(
  analytics: BusinessAnalyticsResponse | null
): string | null {
  if (!analytics) return null;
  try {
    return JSON.stringify(analytics, null, 2);
  } catch {
    return null;
  }
}

export function AiBriefingSection({
  insights,
  analytics,
  hasRequested,
  loading,
  error,
  errorStatus = null,
  dateRangeLabel,
  disabled = false,
  onGenerate,
}: AiBriefingSectionProps) {
  const [copyState, setCopyState] = React.useState<
    "idle" | "copied" | "error"
  >("idle");
  const copyTimerRef = React.useRef<ReturnType<typeof setTimeout> | null>(null);
  const copyReqRef = React.useRef(0);

  const confidencePercent =
    insights !== null ? getConfidencePercent(insights.confidence) : null;

  React.useEffect(() => {
    return () => {
      copyReqRef.current += 1;
      if (copyTimerRef.current) {
        clearTimeout(copyTimerRef.current);
      }
    };
  }, []);

  React.useEffect(() => {
    copyReqRef.current += 1;
    setCopyState("idle");
    if (copyTimerRef.current) {
      clearTimeout(copyTimerRef.current);
      copyTimerRef.current = null;
    }
  }, [insights, dateRangeLabel]);

  async function handleCopy() {
    if (!insights) return;
    if (copyTimerRef.current) {
      clearTimeout(copyTimerRef.current);
      copyTimerRef.current = null;
    }

    const reqId = ++copyReqRef.current;

    if (
      typeof navigator === "undefined" ||
      !navigator.clipboard ||
      typeof navigator.clipboard.writeText !== "function"
    ) {
      if (reqId === copyReqRef.current) {
        setCopyState("error");
      }
      return;
    }

    try {
      await navigator.clipboard.writeText(
        buildBriefingPlainText(insights, dateRangeLabel, confidencePercent)
      );
      if (reqId !== copyReqRef.current) return;
      setCopyState("copied");
      copyTimerRef.current = setTimeout(() => {
        if (reqId !== copyReqRef.current) return;
        setCopyState("idle");
        copyTimerRef.current = null;
      }, 2000);
    } catch {
      if (reqId !== copyReqRef.current) return;
      setCopyState("error");
    }
  }

  const payloadPreview = buildSafePayloadPreview(analytics);

  return (
    <section
      aria-labelledby="ai-briefing-heading"
      className="space-y-4 rounded-xl border border-ivory-200 bg-white p-4 sm:p-5"
    >
      {/* Header */}
      <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
        <div className="min-w-0 space-y-1">
          <div className="flex flex-wrap items-center gap-2">
            <h2
              id="ai-briefing-heading"
              className="inline-flex items-center gap-1.5 text-sm font-semibold text-navy-900"
            >
              <Sparkles className="h-4 w-4 shrink-0 text-accent-orange" />
              AI Business Briefing
            </h2>
            <Badge variant="navySoft" className="text-[10.5px] font-medium">
              AI-generated · Google Gemini
            </Badge>
          </div>
          <p className="text-xs text-ink-muted">
            On-demand briefing for {dateRangeLabel}. Generated only when you
            request it and never saved to run history.
          </p>
        </div>

        {insights && !loading && confidencePercent !== null && (
          <div className="flex flex-col items-start gap-1 sm:items-end">
            <Badge
              variant="default"
              className="w-fit text-[11px] font-medium text-navy-900 tabular-nums"
            >
              Model confidence {confidencePercent}%
            </Badge>
            <span className="text-[10.5px] text-ink-muted">
              Model-reported — not verified prediction accuracy
            </span>
          </div>
        )}
      </div>

      {/* Body States */}
      {loading ? (
        <div
          role="status"
          aria-live="polite"
          className="flex min-h-[168px] flex-col items-center justify-center gap-3 rounded-lg border border-ivory-200 bg-ivory-50/70 p-6 text-center"
        >
          <Loader2 className="h-5 w-5 animate-spin text-navy-900 motion-reduce:animate-none" aria-hidden="true" />
          <div className="space-y-1">
            <p className="text-sm font-medium text-navy-900">
              Generating briefing with Google Gemini...
            </p>
            <p className="text-xs text-ink-muted">
              Analyzing period aggregate totals via the read-only Insights
              Agent. This may take a few seconds.
            </p>
          </div>
        </div>
      ) : error ? (
        <div className="space-y-2.5">
          {errorStatus === 403 ? (
            <ForbiddenBlock message={error} />
          ) : (
            <ErrorBlock
              title="Could not generate AI briefing"
              message={error}
              onRetry={disabled ? undefined : onGenerate}
            />
          )}
          <p className="text-xs text-ink-muted">
            Your calculated database metrics for this period remain unaffected.
          </p>
        </div>
      ) : insights ? (
        <div className="space-y-4">
          {/* Summary */}
          <div className="rounded-lg border border-ivory-200 bg-ivory-50/75 p-4">
            <h3 className="text-xs font-semibold uppercase tracking-wide text-ink-muted">
              Summary
            </h3>
            <p className="mt-1.5 text-sm leading-relaxed text-navy-900 [overflow-wrap:anywhere]">
              {insights.summary}
            </p>
          </div>

          {/* Findings & Recommendations */}
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div className="min-w-0 rounded-lg border border-ivory-200 p-4">
              <h3 className="text-xs font-semibold text-navy-900">
                Key Findings
              </h3>
              <ul className="mt-2.5 space-y-2 text-xs leading-relaxed text-ink-secondary">
                {insights.findings.map((finding, index) => (
                  <li
                    key={`${index}-${finding}`}
                    className="flex items-start gap-2"
                  >
                    <span
                      aria-hidden="true"
                      className="mt-1.5 h-1.5 w-1.5 shrink-0 rounded-full bg-accent-orange"
                    />
                    <span className="[overflow-wrap:anywhere]">{finding}</span>
                  </li>
                ))}
              </ul>
            </div>

            <div className="min-w-0 rounded-lg border border-ivory-200 p-4">
              <h3 className="text-xs font-semibold text-navy-900">
                AI-Generated Recommendations
              </h3>
              <ul className="mt-2.5 space-y-2 text-xs leading-relaxed text-ink-secondary">
                {insights.recommendations.map((rec, index) => (
                  <li
                    key={`${index}-${rec}`}
                    className="flex items-start gap-2"
                  >
                    <CheckCircle2
                      aria-hidden="true"
                      className="mt-0.5 h-3.5 w-3.5 shrink-0 text-status-sage"
                    />
                    <span className="[overflow-wrap:anywhere]">{rec}</span>
                  </li>
                ))}
              </ul>
            </div>
          </div>

          {/* Actions */}
          <div className="flex flex-col gap-2.5 border-t border-ivory-100 pt-3 sm:flex-row sm:items-center sm:justify-between">
            <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={onGenerate}
                disabled={disabled}
                className="h-9 w-full sm:w-auto"
              >
                <RefreshCw className="h-3.5 w-3.5" />
                Regenerate briefing
              </Button>
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => void handleCopy()}
                className="h-9 w-full sm:w-auto"
              >
                {copyState === "copied" ? (
                  <>
                    <Check className="h-3.5 w-3.5 text-status-sage" />
                    Copied
                  </>
                ) : (
                  <>
                    <Copy className="h-3.5 w-3.5" />
                    Copy briefing
                  </>
                )}
              </Button>
            </div>

            <div className="min-w-0 text-[11px] text-ink-muted sm:text-right">
              <span role="status" aria-live="polite">
                {copyState === "copied"
                  ? "Plain-text briefing copied to clipboard."
                  : copyState === "error"
                    ? "Clipboard access is unavailable in this browser."
                    : "Read-only output · Not persisted after leaving or changing dates"}
              </span>
            </div>
          </div>
        </div>
      ) : (
        <div className="flex flex-col justify-between gap-4 rounded-lg border border-dashed border-ivory-300 bg-ivory-50/60 p-4 sm:flex-row sm:items-center sm:p-5">
          <div className="min-w-0 space-y-1">
            <p className="text-sm font-medium text-navy-900">
              {hasRequested
                ? "No briefing available for this request"
                : "Generate a briefing on demand"}
            </p>
            <p className="max-w-2xl text-xs leading-relaxed text-ink-secondary">
              {hasRequested
                ? "The previous request did not return a briefing. You can request a fresh analysis for this date range."
                : "Click below to send your calculated period totals to the read-only Insights Agent (Google Gemini). No AI call runs automatically when you load this page or change dates."}
            </p>
          </div>
          <Button
            type="button"
            variant="default"
            size="default"
            onClick={onGenerate}
            disabled={disabled}
            className="w-full shrink-0 sm:w-auto"
          >
            <Sparkles className="h-4 w-4" />
            Generate AI Briefing
          </Button>
        </div>
      )}

      {/* Transparent Data Disclosure */}
      <details className="group rounded-lg border border-ivory-200 bg-ivory-50/50">
        <summary className="flex cursor-pointer list-none items-center justify-between gap-2 rounded-lg px-3.5 py-2.5 text-xs font-medium text-navy-900 hover:bg-ivory-100/70 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-navy-900 focus-visible:ring-inset">
          <span className="inline-flex items-center gap-2">
            <Info className="h-3.5 w-3.5 shrink-0 text-navy-700" />
            What aggregate data is sent to Google Gemini (and what is excluded)
          </span>
          <ChevronDown
            aria-hidden="true"
            className="h-4 w-4 shrink-0 text-ink-muted transition-transform group-open:rotate-180"
          />
        </summary>

        <div className="space-y-3 border-t border-ivory-200 px-3.5 py-3 text-xs leading-relaxed text-ink-secondary">
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div className="min-w-0">
              <p className="font-semibold text-navy-900">
                Included (aggregate totals only)
              </p>
              <ul className="mt-1.5 list-disc space-y-1 pl-4">
                <li>Organization ID and selected start/end dates.</li>
                <li>
                  Financial totals grouped per currency (invoiced, collected,
                  period invoice outstanding, expenses, net cash flow).
                </li>
                <li>Lead counts and conversion rate for the period.</li>
                <li>Project counts (total, active, completed, overdue).</li>
                <li>Task counts (total, completed, pending, overdue).</li>
              </ul>
            </div>
            <div className="min-w-0">
              <p className="font-semibold text-navy-900">
                Excluded (never sent)
              </p>
              <ul className="mt-1.5 list-disc space-y-1 pl-4">
                <li>
                  Individual client, lead, invoice, expense, project, task, or
                  team-member records and names.
                </li>
                <li>Notes, descriptions, email addresses, or contact details.</li>
                <li>Prior-period comparisons or historical trend series.</li>
                <li>Automation workflows, execution logs, or approval data.</li>
              </ul>
            </div>
          </div>

          {analytics ? (
            <div className="space-y-1.5">
              <p className="font-semibold text-navy-900">
                Current period summary ({analytics.start_date} to{" "}
                {analytics.end_date})
              </p>
              <p className="text-[11px] text-ink-muted tabular-nums">
                {analytics.financial.length}{" "}
                {analytics.financial.length === 1 ? "currency" : "currencies"} ·{" "}
                {analytics.leads.total_leads} leads ·{" "}
                {analytics.projects.total_projects} projects ·{" "}
                {analytics.tasks.total_tasks} tasks
              </p>
              {payloadPreview && (
                <pre className="max-h-48 overflow-auto rounded-md border border-ivory-200 bg-white p-3 font-mono text-[11px] text-navy-900">
                  {payloadPreview}
                </pre>
              )}
            </div>
          ) : (
            <p className="text-[11px] text-ink-muted">
              Period aggregate preview will appear here once analytics finish
              loading.
            </p>
          )}
        </div>
      </details>

      {/* Read-only / Accuracy Note */}
      <p className="text-[11px] leading-relaxed text-ink-muted">
        AI briefings are read-only summaries generated from period aggregates
        via <code className="rounded bg-ivory-100 px-1 py-0.5">GET /api/v1/analytics/insights</code>.
        Treat model-reported confidence and recommendations as decision support,
        not verified predictions, and review source records before taking action.
      </p>
    </section>
  );
}
