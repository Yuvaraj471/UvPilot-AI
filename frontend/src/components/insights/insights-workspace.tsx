"use client";

import * as React from "react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { Bot, Sparkles } from "lucide-react";
import { AgentDetailSheet } from "@/components/insights/agent-detail-sheet";
import { AgentRunnerSheet } from "@/components/insights/agent-runner-sheet";
import { AgentsDirectorySection } from "@/components/insights/agents-directory-section";
import { AiBriefingSection } from "@/components/insights/ai-briefing-section";
import { AiUsageCard } from "@/components/insights/ai-usage-card";
import { CurrencyBreakdownTable } from "@/components/insights/currency-breakdown-table";
import { DateRangeToolbar } from "@/components/dashboard/date-range-toolbar";
import { FinancialSummaryChart } from "@/components/dashboard/financial-summary-chart";
import { KpiSummaryRow } from "@/components/dashboard/kpi-summary-row";
import { OperationsProgressCard } from "@/components/dashboard/operations-progress-card";
import { useSession } from "@/components/app/session-context";
import {
  ErrorBlock,
  ForbiddenBlock,
  LoadingBlock,
} from "@/components/app/state-blocks";
import { Badge } from "@/components/ui/badge";
import {
  AI_AGENT_CATALOG_SUMMARY,
  parseAgentSlug,
  type AiAgentSlug,
} from "@/lib/ai-agents-catalog";
import { ApiError, backendApi } from "@/lib/api-client";
import { pickDefaultCurrency } from "@/lib/currency";
import {
  buildDateRangeSearchParams,
  formatShortDate,
  getDateRangeForPreset,
  parseDateRangeFromSearchParams,
  validateDateRange,
  type DateRange,
  type DateRangePreset,
  type FixedDateRangePreset,
} from "@/lib/date-ranges";
import type { MemberRole } from "@/types/api";
import type { SpecializedAgentSlug } from "@/types/agents";
import type {
  AgentAnalysisResponse,
  BusinessAnalyticsResponse,
  BusinessInsightsResponse,
} from "@/types/dashboard";
import { cn } from "@/lib/utils";

type InsightsTab = "insights" | "agents";

interface InsightsWorkspaceProps {
  organizationId: string;
  role: MemberRole | null;
}

function parseTab(raw: string | null): InsightsTab {
  return raw === "agents" ? "agents" : "insights";
}

export function InsightsWorkspace({
  organizationId,
  role,
}: InsightsWorkspaceProps) {
  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const {
    activeOrg,
    loadingOrgs,
    loadingRole,
    switchingOrg,
    roleError,
    roleErrorStatus,
    retryRoleVerification,
  } = useSession();

  const roleReady =
    !loadingOrgs &&
    !loadingRole &&
    !switchingOrg &&
    !roleError &&
    role !== null &&
    activeOrg?.id === organizationId;

  // URL-derived tab & agent detail state
  const activeTab = parseTab(searchParams.get("tab"));
  const selectedAgentSlug: AiAgentSlug | null =
    activeTab === "agents" ? parseAgentSlug(searchParams.get("agent")) : null;

  // One-way URL -> DateRange state synchronization (prevents loops while supporting Back/Forward)
  const urlPresetParam = searchParams.get("preset") ?? "";
  const urlStartParam = searchParams.get("start_date") ?? "";
  const urlEndParam = searchParams.get("end_date") ?? "";
  const urlDateKey = `${urlPresetParam}|${urlStartParam}|${urlEndParam}`;

  const [preset, setPreset] = React.useState<DateRangePreset>(
    () => parseDateRangeFromSearchParams(searchParams).preset
  );
  const [appliedRange, setAppliedRange] = React.useState<DateRange>(
    () => parseDateRangeFromSearchParams(searchParams).range
  );
  const [draftRange, setDraftRange] = React.useState<DateRange>(
    () => parseDateRangeFromSearchParams(searchParams).range
  );
  const [selectedCurrency, setSelectedCurrency] = React.useState<string | null>(
    null
  );
  const [runnerAgentSlug, setRunnerAgentSlug] =
    React.useState<SpecializedAgentSlug | null>(null);

  // Deterministic analytics state
  const [analytics, setAnalytics] =
    React.useState<BusinessAnalyticsResponse | null>(null);
  const [analyticsLoading, setAnalyticsLoading] = React.useState(true);
  const [analyticsError, setAnalyticsError] = React.useState<string | null>(
    null
  );
  const [analyticsErrorStatus, setAnalyticsErrorStatus] = React.useState<
    number | null
  >(null);

  // On-demand Gemini briefing state (never auto-fetched in any useEffect)
  const [insights, setInsights] = React.useState<AgentAnalysisResponse | null>(
    null
  );
  const [hasRequestedInsights, setHasRequestedInsights] = React.useState(false);
  const [insightsLoading, setInsightsLoading] = React.useState(false);
  const [insightsError, setInsightsError] = React.useState<string | null>(null);
  const [insightsErrorStatus, setInsightsErrorStatus] = React.useState<
    number | null
  >(null);

  // Request identity & cancellation refs
  const analyticsReqRef = React.useRef(0);
  const insightsReqRef = React.useRef(0);
  const analyticsAbortRef = React.useRef<AbortController | null>(null);
  const insightsAbortRef = React.useRef<AbortController | null>(null);

  const orgIdRef = React.useRef(organizationId);
  const appliedRangeRef = React.useRef(appliedRange);
  const prevOrgIdRef = React.useRef(organizationId);
  const prevSnapshotKeyRef = React.useRef(
    `${organizationId}|${appliedRange.startDate}|${appliedRange.endDate}`
  );
  const lastSyncedUrlKeyRef = React.useRef(urlDateKey);
  const sheetCloseSeqRef = React.useRef(0);
  const insightsTabRef = React.useRef<HTMLButtonElement | null>(null);
  const agentsTabRef = React.useRef<HTMLButtonElement | null>(null);

  React.useEffect(() => {
    orgIdRef.current = organizationId;
    appliedRangeRef.current = appliedRange;
  });

  // One-way URL -> State date-range sync for browser Back/Forward
  React.useEffect(() => {
    if (urlDateKey === lastSyncedUrlKeyRef.current) return;
    lastSyncedUrlKeyRef.current = urlDateKey;

    const next = parseDateRangeFromSearchParams(searchParams);
    setPreset(next.preset);
    setAppliedRange((prev) =>
      prev.startDate === next.range.startDate &&
      prev.endDate === next.range.endDate
        ? prev
        : next.range
    );
    setDraftRange((prev) =>
      prev.startDate === next.range.startDate &&
      prev.endDate === next.range.endDate
        ? prev
        : next.range
    );
  }, [urlDateKey, searchParams]);

  const draftValidationError = validateDateRange(draftRange);
  const hasUnappliedChanges =
    draftRange.startDate !== appliedRange.startDate ||
    draftRange.endDate !== appliedRange.endDate;
  const dateRangeLabel = `${formatShortDate(appliedRange.startDate)} - ${formatShortDate(appliedRange.endDate)}`;

  const resetInsightsState = React.useCallback(() => {
    insightsAbortRef.current?.abort();
    insightsReqRef.current += 1;
    setInsights(null);
    setHasRequestedInsights(false);
    setInsightsLoading(false);
    setInsightsError(null);
    setInsightsErrorStatus(null);
  }, []);

  const fetchAnalytics = React.useCallback(
    async (orgId: string, activeRange: DateRange) => {
      if (validateDateRange(activeRange)) return;

      analyticsAbortRef.current?.abort();
      const controller = new AbortController();
      analyticsAbortRef.current = controller;
      const reqId = ++analyticsReqRef.current;

      setAnalytics(null);
      setSelectedCurrency(null);
      setAnalyticsLoading(true);
      setAnalyticsError(null);
      setAnalyticsErrorStatus(null);

      try {
        const query = new URLSearchParams({
          start_date: activeRange.startDate,
          end_date: activeRange.endDate,
        }).toString();

        const data = await backendApi<BusinessAnalyticsResponse>(
          `/analytics?${query}`,
          {
            organizationId: orgId,
            signal: controller.signal,
          }
        );

        if (
          controller.signal.aborted ||
          reqId !== analyticsReqRef.current ||
          orgIdRef.current !== orgId ||
          appliedRangeRef.current.startDate !== activeRange.startDate ||
          appliedRangeRef.current.endDate !== activeRange.endDate
        ) {
          return;
        }

        setAnalytics(data);
        const codes = data.financial.map((m) => m.currency.toUpperCase());
        setSelectedCurrency(pickDefaultCurrency(codes));
      } catch (err) {
        if (err instanceof DOMException && err.name === "AbortError") return;
        if (
          controller.signal.aborted ||
          reqId !== analyticsReqRef.current ||
          orgIdRef.current !== orgId ||
          appliedRangeRef.current.startDate !== activeRange.startDate ||
          appliedRangeRef.current.endDate !== activeRange.endDate
        ) {
          return;
        }
        setAnalytics(null);
        setSelectedCurrency(null);
        setAnalyticsErrorStatus(err instanceof ApiError ? err.status : null);
        setAnalyticsError(
          err instanceof ApiError
            ? err.message
            : "Unable to load business analytics right now."
        );
      } finally {
        if (reqId === analyticsReqRef.current) {
          setAnalyticsLoading(false);
        }
      }
    },
    []
  );

  // Explicit user-triggered call only — NEVER called inside a useEffect.
  const handleGenerateInsights = React.useCallback(async () => {
    if (
      !roleReady ||
      analyticsLoading ||
      insightsLoading ||
      analyticsErrorStatus === 403 ||
      insightsErrorStatus === 403 ||
      validateDateRange(appliedRange)
    ) {
      return;
    }

    const reqOrgId = organizationId;
    const reqRange = { ...appliedRange };

    insightsAbortRef.current?.abort();
    const controller = new AbortController();
    insightsAbortRef.current = controller;
    const reqId = ++insightsReqRef.current;

    setHasRequestedInsights(true);
    setInsightsLoading(true);
    setInsightsError(null);
    setInsightsErrorStatus(null);

    try {
      const query = new URLSearchParams({
        start_date: reqRange.startDate,
        end_date: reqRange.endDate,
      }).toString();

      const res = await backendApi<BusinessInsightsResponse>(
        `/analytics/insights?${query}`,
        {
          organizationId: reqOrgId,
          signal: controller.signal,
        }
      );

      if (
        controller.signal.aborted ||
        reqId !== insightsReqRef.current ||
        orgIdRef.current !== reqOrgId ||
        appliedRangeRef.current.startDate !== reqRange.startDate ||
        appliedRangeRef.current.endDate !== reqRange.endDate
      ) {
        return;
      }

      // Keep briefing and displayed analytics synchronized to the exact same response snapshot.
      analyticsAbortRef.current?.abort();
      analyticsReqRef.current += 1;

      setAnalytics(res.analytics);
      setAnalyticsError(null);
      setAnalyticsErrorStatus(null);
      setAnalyticsLoading(false);

      const codes = res.analytics.financial.map((m) =>
        m.currency.toUpperCase()
      );
      setSelectedCurrency((prev) =>
        prev && codes.includes(prev.toUpperCase())
          ? prev.toUpperCase()
          : pickDefaultCurrency(codes)
      );

      setInsights(res.insights);
    } catch (err) {
      if (err instanceof DOMException && err.name === "AbortError") return;
      if (
        controller.signal.aborted ||
        reqId !== insightsReqRef.current ||
        orgIdRef.current !== reqOrgId ||
        appliedRangeRef.current.startDate !== reqRange.startDate ||
        appliedRangeRef.current.endDate !== reqRange.endDate
      ) {
        return;
      }
      // Deterministic analytics remain untouched if Gemini fails.
      setInsights(null);
      setInsightsErrorStatus(err instanceof ApiError ? err.status : null);
      setInsightsError(
        err instanceof ApiError
          ? err.message
          : "Unable to generate AI briefing right now."
      );
    } finally {
      if (reqId === insightsReqRef.current) {
        setInsightsLoading(false);
      }
    }
  }, [
    roleReady,
    analyticsLoading,
    insightsLoading,
    analyticsErrorStatus,
    insightsErrorStatus,
    organizationId,
    appliedRange,
  ]);

  // Clear organization-specific state immediately on org switch while preserving URL params.
  React.useEffect(() => {
    if (prevOrgIdRef.current !== organizationId) {
      prevOrgIdRef.current = organizationId;
      sheetCloseSeqRef.current += 1;
      analyticsAbortRef.current?.abort();
      analyticsReqRef.current += 1;
      resetInsightsState();

      setAnalytics(null);
      setSelectedCurrency(null);
      setRunnerAgentSlug(null);
      setAnalyticsError(null);
      setAnalyticsErrorStatus(null);
      setAnalyticsLoading(true);
    }
  }, [organizationId, resetInsightsState]);

  // Fetch deterministic analytics on org/range readiness; intentionally independent of activeTab
  // so switching between Insights and AI Agents preserves loaded data.
  React.useEffect(() => {
    if (!roleReady) return;

    const snapshotKey = `${organizationId}|${appliedRange.startDate}|${appliedRange.endDate}`;
    if (prevSnapshotKeyRef.current !== snapshotKey) {
      prevSnapshotKeyRef.current = snapshotKey;
      resetInsightsState();
    }

    void fetchAnalytics(organizationId, appliedRange);
  }, [roleReady, organizationId, appliedRange, fetchAnalytics, resetInsightsState]);

  // Unmount cleanup (StrictMode-safe).
  React.useEffect(() => {
    return () => {
      sheetCloseSeqRef.current += 1;
      analyticsAbortRef.current?.abort();
      analyticsReqRef.current += 1;
      insightsAbortRef.current?.abort();
      insightsReqRef.current += 1;
    };
  }, []);

  const updateUrlParams = React.useCallback(
    (patch: Record<string, string | null>, replace = false) => {
      const next = new URLSearchParams(searchParams.toString());
      for (const [key, value] of Object.entries(patch)) {
        if (value === null || value === "") next.delete(key);
        else next.set(key, value);
      }
      const nextQuery = next.toString();
      if (nextQuery === searchParams.toString()) return;
      const targetUrl = nextQuery ? `${pathname}?${nextQuery}` : pathname;
      if (replace) router.replace(targetUrl, { scroll: false });
      else router.push(targetUrl, { scroll: false });
    },
    [pathname, router, searchParams]
  );

  const updateDateUrlSelection = React.useCallback(
    (nextPreset: DateRangePreset, nextRange: DateRange) => {
      const nextQuery = buildDateRangeSearchParams(searchParams, {
        preset: nextPreset,
        range: nextRange,
      });
      if (nextQuery === searchParams.toString()) return;

      sheetCloseSeqRef.current += 1;
      const nextKey =
        nextPreset === "custom"
          ? `|${nextRange.startDate}|${nextRange.endDate}`
          : `${nextPreset}||`;
      lastSyncedUrlKeyRef.current = nextKey;

      const targetUrl = nextQuery ? `${pathname}?${nextQuery}` : pathname;
      router.push(targetUrl, { scroll: false });
    },
    [pathname, router, searchParams]
  );

  const handlePresetChange = (nextPreset: FixedDateRangePreset) => {
    const nextRange = getDateRangeForPreset(nextPreset);
    setPreset(nextPreset);
    setDraftRange(nextRange);
    setAppliedRange(nextRange);
    updateDateUrlSelection(nextPreset, nextRange);
  };

  const handleDraftRangeChange = (nextRange: DateRange) => {
    setDraftRange(nextRange);
  };

  const handleApplyRange = () => {
    if (draftValidationError) return;
    const nextRange = { ...draftRange };
    setPreset("custom");
    setAppliedRange(nextRange);
    updateDateUrlSelection("custom", nextRange);
  };

  const handleRefreshAnalytics = () => {
    void fetchAnalytics(organizationId, appliedRange);
  };

  const handleOpenInsightsTab = () => {
    sheetCloseSeqRef.current += 1;
    updateUrlParams({ tab: "insights", agent: null });
  };

  const handleOpenAgentsTab = () => {
    sheetCloseSeqRef.current += 1;
    updateUrlParams({ tab: "agents" });
  };

  const handleSelectAgent = (slug: AiAgentSlug) => {
    sheetCloseSeqRef.current += 1;
    updateUrlParams({ tab: "agents", agent: slug });
  };

  const handleCloseAgentSheet = (open: boolean) => {
    if (open) {
      sheetCloseSeqRef.current += 1;
      return;
    }
    // Defer by one microtask with a monotonic generation token so
    // AgentDetailSheet's synchronous onOpenChange(false) -> onOpenInsights()
    // sequence produces exactly one navigation/history entry, and any newer
    // navigation or unmount invalidates older queued close callbacks.
    const closeSeq = ++sheetCloseSeqRef.current;
    queueMicrotask(() => {
      if (sheetCloseSeqRef.current !== closeSeq) return;
      updateUrlParams({ agent: null });
    });
  };

  const handleOpenInsightsFromSheet = () => {
    sheetCloseSeqRef.current += 1;
    updateUrlParams({ tab: "insights", agent: null });
  };

  const handleTabKeyDown = (event: React.KeyboardEvent<HTMLButtonElement>) => {
    let targetTab: InsightsTab | null = null;

    if (event.key === "ArrowRight" || event.key === "ArrowLeft") {
      targetTab = activeTab === "insights" ? "agents" : "insights";
    } else if (event.key === "Home") {
      targetTab = "insights";
    } else if (event.key === "End") {
      targetTab = "agents";
    }

    if (!targetTab) return;
    event.preventDefault();

    if (targetTab === "insights") {
      handleOpenInsightsTab();
      insightsTabRef.current?.focus();
    } else {
      handleOpenAgentsTab();
      agentsTabRef.current?.focus();
    }
  };

  const selectedMetric = React.useMemo(() => {
    if (!analytics || analytics.financial.length === 0) return null;
    if (selectedCurrency) {
      const match = analytics.financial.find(
        (m) => m.currency.toUpperCase() === selectedCurrency.toUpperCase()
      );
      if (match) return match;
    }
    return analytics.financial[0];
  }, [analytics, selectedCurrency]);

  if (loadingOrgs || loadingRole || switchingOrg) {
    return <LoadingBlock label="Verifying workspace permissions..." />;
  }

  if (roleError) {
    return (
      <ErrorBlock
        title={
          roleErrorStatus === 403
            ? "Workspace access denied"
            : "Could not verify your permissions"
        }
        message={`${roleError} Business insights are unavailable until your role is verified.`}
        onRetry={retryRoleVerification}
      />
    );
  }

  if (!roleReady) {
    return <LoadingBlock label="Preparing business insights workspace..." />;
  }

  const showAnalyticsContent = analytics !== null || analyticsLoading;
  const isInsightsForbidden =
    analyticsErrorStatus === 403 || insightsErrorStatus === 403;

  return (
    <div className="space-y-5">
      {/* Tab Bar */}
      <div
        role="tablist"
        aria-label="Business insights sections"
        className="flex w-full gap-1 rounded-xl border border-ivory-200 bg-ivory-100 p-1 sm:inline-flex sm:w-auto"
      >
        <button
          ref={insightsTabRef}
          id="tab-insights"
          type="button"
          role="tab"
          tabIndex={activeTab === "insights" ? 0 : -1}
          aria-selected={activeTab === "insights"}
          aria-controls="panel-insights"
          onClick={handleOpenInsightsTab}
          onKeyDown={handleTabKeyDown}
          className={cn(
            "inline-flex min-h-[44px] flex-1 items-center justify-center gap-2 rounded-lg px-4 py-2 text-xs font-semibold whitespace-nowrap transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-navy-900 focus-visible:ring-offset-1 motion-reduce:transition-none sm:min-h-0 sm:flex-none",
            activeTab === "insights"
              ? "bg-white text-navy-900 shadow-sm"
              : "text-ink-secondary hover:text-navy-900"
          )}
        >
          <Sparkles className="h-3.5 w-3.5" aria-hidden="true" />
          Insights
        </button>
        <button
          ref={agentsTabRef}
          id="tab-agents"
          type="button"
          role="tab"
          tabIndex={activeTab === "agents" ? 0 : -1}
          aria-selected={activeTab === "agents"}
          aria-controls="panel-agents"
          onClick={handleOpenAgentsTab}
          onKeyDown={handleTabKeyDown}
          className={cn(
            "inline-flex min-h-[44px] flex-1 items-center justify-center gap-2 rounded-lg px-4 py-2 text-xs font-semibold whitespace-nowrap transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-navy-900 focus-visible:ring-offset-1 motion-reduce:transition-none sm:min-h-0 sm:flex-none",
            activeTab === "agents"
              ? "bg-white text-navy-900 shadow-sm"
              : "text-ink-secondary hover:text-navy-900"
          )}
        >
          <Bot className="h-3.5 w-3.5" aria-hidden="true" />
          AI Agents
          <span className="rounded-full bg-white/80 px-1.5 py-0.5 text-[10px] font-semibold text-ink-secondary tabular-nums">
            {AI_AGENT_CATALOG_SUMMARY.liveApiCount}/
            {AI_AGENT_CATALOG_SUMMARY.totalAgents}
          </span>
        </button>
      </div>

      {/* Insights Tab Panel */}
      {activeTab === "insights" && (
        <div
          id="panel-insights"
          role="tabpanel"
          aria-labelledby="tab-insights"
          className="space-y-5"
        >
          <div className="space-y-2">
            <DateRangeToolbar
              preset={preset}
              draftRange={draftRange}
              hasUnappliedChanges={hasUnappliedChanges}
              validationError={draftValidationError}
              refreshing={analyticsLoading}
              onPresetChange={handlePresetChange}
              onDraftRangeChange={handleDraftRangeChange}
              onApplyRange={handleApplyRange}
              onRefresh={handleRefreshAnalytics}
            />
            <p className="px-0.5 text-xs text-ink-muted">
              Showing period{" "}
              <span className="font-medium text-navy-900">
                {dateRangeLabel}
              </span>
              . Deterministic figures load automatically; AI briefings run only
              when requested.
            </p>
          </div>

          {analyticsError &&
            (analyticsErrorStatus === 403 ? (
              <ForbiddenBlock message={analyticsError} />
            ) : (
              <ErrorBlock
                title="Could not load business analytics"
                message={analyticsError}
                onRetry={handleRefreshAnalytics}
              />
            ))}

          <AiBriefingSection
            insights={insights}
            analytics={analytics}
            hasRequested={hasRequestedInsights}
            loading={insightsLoading}
            error={insightsError}
            errorStatus={insightsErrorStatus}
            dateRangeLabel={dateRangeLabel}
            disabled={
              analyticsLoading || insightsLoading || isInsightsForbidden
            }
            onGenerate={() => void handleGenerateInsights()}
          />

          {showAnalyticsContent && (
            <div className="space-y-5">
              <div className="px-0.5">
                <div className="flex flex-wrap items-center gap-2">
                  <h2 className="text-sm font-semibold text-navy-900">
                    Period Metrics · Calculated from Database
                  </h2>
                  <Badge variant="default" className="text-[10.5px] font-medium">
                    Backend-reported analytics
                  </Badge>
                </div>
                <p className="mt-0.5 text-xs text-ink-muted">
                  Exact aggregate totals from your workspace records, grouped by
                  original currency without cross-currency conversion. Derived
                  figures (such as net cash flow and overdue indicators) are
                  explicitly labeled.
                </p>
              </div>

              <KpiSummaryRow
                analytics={analytics}
                selectedMetric={selectedMetric}
                loading={analyticsLoading}
              />

              <div className="grid gap-4 lg:grid-cols-12">
                <div className="min-w-0 lg:col-span-7">
                  <FinancialSummaryChart
                    metrics={analytics?.financial ?? []}
                    selectedCurrency={selectedCurrency}
                    onSelectCurrency={setSelectedCurrency}
                    loading={analyticsLoading}
                  />
                </div>
                <div className="min-w-0 lg:col-span-5">
                  <OperationsProgressCard
                    analytics={analytics}
                    loading={analyticsLoading}
                  />
                </div>
              </div>

              <CurrencyBreakdownTable
                analytics={analytics}
                selectedCurrency={selectedCurrency}
                onSelectCurrency={setSelectedCurrency}
                loading={analyticsLoading}
              />
            </div>
          )}
        </div>
      )}

      {/* AI Agents Tab Panel */}
      {activeTab === "agents" && (
        <div
          id="panel-agents"
          role="tabpanel"
          aria-labelledby="tab-agents"
          className="space-y-5"
        >
          <AiUsageCard
            organizationId={organizationId}
            role={role}
            roleReady={roleReady}
          />
          <AgentsDirectorySection
            role={role}
            onSelectAgent={handleSelectAgent}
            onRunAgent={(slug) => setRunnerAgentSlug(slug)}
            onOpenInsights={handleOpenInsightsTab}
          />
        </div>
      )}

      {/* Read-Only Agent Detail Drawer */}
      <AgentDetailSheet
        open={selectedAgentSlug !== null}
        onOpenChange={handleCloseAgentSheet}
        agentSlug={selectedAgentSlug}
        role={role}
        onOpenInsights={handleOpenInsightsFromSheet}
        onRunAgent={(slug) => {
          sheetCloseSeqRef.current += 1;
          updateUrlParams({ agent: null });
          setRunnerAgentSlug(slug);
        }}
      />

      {/* Interactive Specialized AI Agent Runner */}
      <AgentRunnerSheet
        open={runnerAgentSlug !== null}
        onOpenChange={(open) => {
          if (!open) setRunnerAgentSlug(null);
        }}
        agentSlug={runnerAgentSlug}
        organizationId={organizationId}
        role={role}
      />
    </div>
  );
}
