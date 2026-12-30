"use client";

import * as React from "react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { AiInsightsPanel } from "@/components/dashboard/ai-insights-panel";
import { AttentionPanel } from "@/components/dashboard/attention-panel";
import { AutomationsActivityCard } from "@/components/dashboard/automations-activity-card";
import { DateRangeToolbar } from "@/components/dashboard/date-range-toolbar";
import { FinancialSummaryChart } from "@/components/dashboard/financial-summary-chart";
import { KpiSummaryRow } from "@/components/dashboard/kpi-summary-row";
import { OperationsProgressCard } from "@/components/dashboard/operations-progress-card";
import { QuickActions } from "@/components/dashboard/quick-actions";
import { RecentActivityStrip } from "@/components/dashboard/recent-activity-strip";
import { ErrorBlock, ForbiddenBlock } from "@/components/app/state-blocks";
import { canViewPendingApprovalBadge } from "@/lib/app-shell-helpers";
import { ApiError, backendApi } from "@/lib/api-client";
import { fetchExecutionSummary } from "@/lib/automations-api";
import { pickDefaultCurrency } from "@/lib/currency";
import {
  buildDateRangeSearchParams,
  formatShortDate,
  parseDateRangeFromSearchParams,
  validateDateRange,
  type DateRange,
  type DateRangePreset,
  type FixedDateRangePreset,
  getDateRangeForPreset,
} from "@/lib/date-ranges";
import type { MemberRole } from "@/types/api";
import type { AutomationExecutionSummaryResponse } from "@/types/automations";
import type {
  AgentAnalysisResponse,
  AutomationExecutionListResponse,
  AutomationExecutionResponse,
  AutomationWorkflowListResponse,
  BusinessAnalyticsResponse,
  BusinessInsightsResponse,
  DashboardLeadItem,
  DashboardLeadListResponse,
  DashboardProjectItem,
  DashboardProjectListResponse,
} from "@/types/dashboard";

interface OverviewDashboardProps {
  organizationId: string;
  role: MemberRole | null;
  loadingRole: boolean;
}

async function loadAutomationsData(
  orgId: string,
  includeApprovalsSummary: boolean,
  signal: AbortSignal
) {
  const [workflowsRes, recentExecsRes, summaryRes] = await Promise.all([
    backendApi<AutomationWorkflowListResponse>("/automations?skip=0&limit=100", {
      organizationId: orgId,
      signal,
    }),
    backendApi<AutomationExecutionListResponse>(
      "/automations/executions?skip=0&limit=5",
      {
        organizationId: orgId,
        signal,
      }
    ),
    includeApprovalsSummary
      ? fetchExecutionSummary(orgId, signal)
      : Promise.resolve(null),
  ]);

  const nameMap: Record<string, string> = {};
  let activeCount = 0;
  for (const wf of workflowsRes.items) {
    nameMap[wf.id] = wf.name;
    if (wf.is_active) activeCount += 1;
  }

  return {
    workflowNames: nameMap,
    activeWorkflowsCount: activeCount,
    executionSummary: summaryRes,
    pendingApprovalsCount: summaryRes ? summaryRes.awaiting_approval : null,
    executions: recentExecsRes.items,
  };
}

export function OverviewDashboard({
  organizationId,
  role,
  loadingRole,
}: OverviewDashboardProps) {
  const canViewApprovals = !loadingRole && canViewPendingApprovalBadge(role);
  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();

  // Derive stable URL key for Back/Forward synchronization without looping.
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
  const [selectedCurrency, setSelectedCurrency] = React.useState<string | null>(null);

  // Analytics state (strictly bound to appliedRange + organizationId)
  const [analytics, setAnalytics] = React.useState<BusinessAnalyticsResponse | null>(null);
  const [analyticsLoading, setAnalyticsLoading] = React.useState(true);
  const [analyticsError, setAnalyticsError] = React.useState<string | null>(null);
  const [analyticsErrorStatus, setAnalyticsErrorStatus] = React.useState<number | null>(
    null
  );

  // Automations / pending approvals state
  const [pendingApprovalsCount, setPendingApprovalsCount] = React.useState<number | null>(
    null
  );
  const [executionSummary, setExecutionSummary] =
    React.useState<AutomationExecutionSummaryResponse | null>(null);
  const [activeWorkflowsCount, setActiveWorkflowsCount] = React.useState(0);
  const [executions, setExecutions] = React.useState<AutomationExecutionResponse[]>([]);
  const [workflowNames, setWorkflowNames] = React.useState<Record<string, string>>({});
  const [automationsLoading, setAutomationsLoading] = React.useState(true);
  const [automationsError, setAutomationsError] = React.useState<string | null>(null);
  const [automationsErrorStatus, setAutomationsErrorStatus] = React.useState<
    number | null
  >(null);

  // Recent leads & projects state
  const [recentLeads, setRecentLeads] = React.useState<DashboardLeadItem[]>([]);
  const [recentProjects, setRecentProjects] = React.useState<DashboardProjectItem[]>([]);
  const [recentLoading, setRecentLoading] = React.useState(true);
  const [recentError, setRecentError] = React.useState<string | null>(null);
  const [recentErrorStatus, setRecentErrorStatus] = React.useState<number | null>(null);

  // On-demand AI insights state (never auto-fetched on load/date change)
  const [insights, setInsights] = React.useState<AgentAnalysisResponse | null>(null);
  const [insightsLoading, setInsightsLoading] = React.useState(false);
  const [insightsError, setInsightsError] = React.useState<string | null>(null);
  const [insightsErrorStatus, setInsightsErrorStatus] = React.useState<number | null>(
    null
  );

  // Request identity guards prevent stale cross-org or old-date responses.
  const analyticsReqRef = React.useRef(0);
  const automationsReqRef = React.useRef(0);
  const recentReqRef = React.useRef(0);
  const insightsReqRef = React.useRef(0);

  const analyticsAbortRef = React.useRef<AbortController | null>(null);
  const automationsAbortRef = React.useRef<AbortController | null>(null);
  const recentAbortRef = React.useRef<AbortController | null>(null);
  const insightsAbortRef = React.useRef<AbortController | null>(null);

  // One-way URL -> State synchronization for browser Back/Forward navigation.
  // Never writes back to the URL, making synchronization loops impossible.
  const lastSyncedUrlKeyRef = React.useRef<string>(urlDateKey);
  React.useEffect(() => {
    if (urlDateKey === lastSyncedUrlKeyRef.current) return;
    lastSyncedUrlKeyRef.current = urlDateKey;

    const next = parseDateRangeFromSearchParams(searchParams);
    setPreset(next.preset);
    setAppliedRange((prev) =>
      prev.startDate === next.range.startDate && prev.endDate === next.range.endDate
        ? prev
        : next.range
    );
    setDraftRange((prev) =>
      prev.startDate === next.range.startDate && prev.endDate === next.range.endDate
        ? prev
        : next.range
    );
  }, [urlDateKey, searchParams]);

  const draftValidationError = validateDateRange(draftRange);
  const hasUnappliedChanges =
    draftRange.startDate !== appliedRange.startDate ||
    draftRange.endDate !== appliedRange.endDate;
  const dateRangeLabel = `${formatShortDate(appliedRange.startDate)} - ${formatShortDate(appliedRange.endDate)}`;

  const fetchAnalytics = React.useCallback(
    async (orgId: string, activeRange: DateRange) => {
      if (validateDateRange(activeRange)) return;

      analyticsAbortRef.current?.abort();
      const controller = new AbortController();
      analyticsAbortRef.current = controller;
      const reqId = ++analyticsReqRef.current;

      // Immediately clear previous period analytics so stale values are never displayed
      // as if they belong to the newly selected date range or organization.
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
        const data = await backendApi<BusinessAnalyticsResponse>(`/analytics?${query}`, {
          organizationId: orgId,
          signal: controller.signal,
        });

        if (controller.signal.aborted || reqId !== analyticsReqRef.current) return;

        setAnalytics(data);
        const codes = data.financial.map((m) => m.currency.toUpperCase());
        setSelectedCurrency(pickDefaultCurrency(codes));
      } catch (err) {
        if (err instanceof DOMException && err.name === "AbortError") return;
        if (reqId !== analyticsReqRef.current) return;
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

  const fetchAutomations = React.useCallback(
    async (orgId: string, includeApprovalsSummary: boolean) => {
      automationsAbortRef.current?.abort();
      const controller = new AbortController();
      automationsAbortRef.current = controller;
      const reqId = ++automationsReqRef.current;

      setAutomationsLoading(true);
      setAutomationsError(null);
      setAutomationsErrorStatus(null);

      try {
        const result = await loadAutomationsData(
          orgId,
          includeApprovalsSummary,
          controller.signal
        );

        if (controller.signal.aborted || reqId !== automationsReqRef.current) return;

        setWorkflowNames(result.workflowNames);
        setActiveWorkflowsCount(result.activeWorkflowsCount);
        setExecutionSummary(result.executionSummary);
        setPendingApprovalsCount(result.pendingApprovalsCount);
        setExecutions(result.executions);
      } catch (err) {
        if (err instanceof DOMException && err.name === "AbortError") return;
        if (reqId !== automationsReqRef.current) return;
        setExecutionSummary(null);
        setPendingApprovalsCount(null);
        setAutomationsErrorStatus(err instanceof ApiError ? err.status : null);
        setAutomationsError(
          err instanceof ApiError
            ? err.message
            : "Unable to load automation activity right now."
        );
      } finally {
        if (reqId === automationsReqRef.current) {
          setAutomationsLoading(false);
        }
      }
    },
    []
  );

  const fetchRecent = React.useCallback(async (orgId: string) => {
    recentAbortRef.current?.abort();
    const controller = new AbortController();
    recentAbortRef.current = controller;
    const reqId = ++recentReqRef.current;

    setRecentLoading(true);
    setRecentError(null);
    setRecentErrorStatus(null);

    try {
      const [leadsRes, projectsRes] = await Promise.all([
        backendApi<DashboardLeadListResponse>("/leads?skip=0&limit=5", {
          organizationId: orgId,
          signal: controller.signal,
        }),
        backendApi<DashboardProjectListResponse>("/projects?skip=0&limit=5", {
          organizationId: orgId,
          signal: controller.signal,
        }),
      ]);

      if (controller.signal.aborted || reqId !== recentReqRef.current) return;

      setRecentLeads(leadsRes.items);
      setRecentProjects(projectsRes.items);
    } catch (err) {
      if (err instanceof DOMException && err.name === "AbortError") return;
      if (reqId !== recentReqRef.current) return;
      setRecentErrorStatus(err instanceof ApiError ? err.status : null);
      setRecentError(
        err instanceof ApiError
          ? err.message
          : "Unable to load recent leads and projects."
      );
    } finally {
      if (reqId === recentReqRef.current) {
        setRecentLoading(false);
      }
    }
  }, []);

  const generateInsights = React.useCallback(async () => {
    if (validateDateRange(appliedRange)) return;

    insightsAbortRef.current?.abort();
    const controller = new AbortController();
    insightsAbortRef.current = controller;
    const reqId = ++insightsReqRef.current;

    setInsightsLoading(true);
    setInsightsError(null);
    setInsightsErrorStatus(null);

    try {
      const query = new URLSearchParams({
        start_date: appliedRange.startDate,
        end_date: appliedRange.endDate,
      }).toString();
      const res = await backendApi<BusinessInsightsResponse>(
        `/analytics/insights?${query}`,
        {
          organizationId,
          signal: controller.signal,
        }
      );

      if (controller.signal.aborted || reqId !== insightsReqRef.current) return;

      setInsights(res.insights);
    } catch (err) {
      if (err instanceof DOMException && err.name === "AbortError") return;
      if (reqId !== insightsReqRef.current) return;
      setInsightsErrorStatus(err instanceof ApiError ? err.status : null);
      setInsightsError(
        err instanceof ApiError
          ? err.message
          : "Unable to generate AI insights right now."
      );
    } finally {
      if (reqId === insightsReqRef.current) {
        setInsightsLoading(false);
      }
    }
  }, [organizationId, appliedRange]);

  // Reset cached metrics on organization switch while preserving the URL & selected date range.
  React.useEffect(() => {
    analyticsAbortRef.current?.abort();
    automationsAbortRef.current?.abort();
    recentAbortRef.current?.abort();
    insightsAbortRef.current?.abort();
    insightsReqRef.current += 1;

    setAnalytics(null);
    setSelectedCurrency(null);
    setPendingApprovalsCount(null);
    setExecutionSummary(null);
    setActiveWorkflowsCount(0);
    setExecutions([]);
    setWorkflowNames({});
    setAutomationsLoading(true);
    setAutomationsError(null);
    setAutomationsErrorStatus(null);
    setRecentLeads([]);
    setRecentProjects([]);
    setInsights(null);
    setInsightsError(null);
    setInsightsErrorStatus(null);
    setInsightsLoading(false);

    void fetchRecent(organizationId);

    return () => {
      analyticsAbortRef.current?.abort();
      recentAbortRef.current?.abort();
      insightsAbortRef.current?.abort();
    };
  }, [organizationId, fetchRecent]);

  // Fetch automations independently so role verification never resets analytics or recent lists.
  React.useEffect(() => {
    automationsAbortRef.current?.abort();
    const controller = new AbortController();
    automationsAbortRef.current = controller;
    const reqId = ++automationsReqRef.current;

    loadAutomationsData(organizationId, canViewApprovals, controller.signal)
      .then((result) => {
        if (controller.signal.aborted || reqId !== automationsReqRef.current) return;
        setWorkflowNames(result.workflowNames);
        setActiveWorkflowsCount(result.activeWorkflowsCount);
        setExecutionSummary(result.executionSummary);
        setPendingApprovalsCount(result.pendingApprovalsCount);
        setExecutions(result.executions);
        setAutomationsError(null);
        setAutomationsErrorStatus(null);
      })
      .catch((err) => {
        if (err instanceof DOMException && err.name === "AbortError") return;
        if (reqId !== automationsReqRef.current) return;
        setExecutionSummary(null);
        setPendingApprovalsCount(null);
        setAutomationsErrorStatus(err instanceof ApiError ? err.status : null);
        setAutomationsError(
          err instanceof ApiError
            ? err.message
            : "Unable to load automation activity right now."
        );
      })
      .finally(() => {
        if (reqId === automationsReqRef.current) {
          setAutomationsLoading(false);
        }
      });

    return () => {
      controller.abort();
    };
  }, [organizationId, canViewApprovals]);

  // Re-fetch analytics whenever organization or appliedRange changes.
  React.useEffect(() => {
    insightsAbortRef.current?.abort();
    insightsReqRef.current += 1;
    setInsights(null);
    setInsightsError(null);
    setInsightsErrorStatus(null);
    setInsightsLoading(false);

    void fetchAnalytics(organizationId, appliedRange);
  }, [organizationId, appliedRange, fetchAnalytics]);

  const updateUrlSelection = (nextPreset: DateRangePreset, nextRange: DateRange) => {
    const nextQuery = buildDateRangeSearchParams(searchParams, {
      preset: nextPreset,
      range: nextRange,
    });
    const currentQuery = searchParams.toString();
    if (nextQuery === currentQuery) return;

    const nextKey =
      nextPreset === "custom"
        ? `|${nextRange.startDate}|${nextRange.endDate}`
        : `${nextPreset}||`;
    lastSyncedUrlKeyRef.current = nextKey;

    const targetUrl = nextQuery ? `${pathname}?${nextQuery}` : pathname;
    router.push(targetUrl, { scroll: false });
  };

  const handlePresetChange = (nextPreset: FixedDateRangePreset) => {
    const nextRange = getDateRangeForPreset(nextPreset);
    setPreset(nextPreset);
    setDraftRange(nextRange);
    setAppliedRange(nextRange);
    updateUrlSelection(nextPreset, nextRange);
  };

  // Custom date editing stays strictly draft-only until Apply is clicked.
  const handleDraftRangeChange = (nextRange: DateRange) => {
    setDraftRange(nextRange);
  };

  const handleApplyRange = () => {
    if (draftValidationError) return;
    const nextRange = { ...draftRange };
    setPreset("custom");
    setAppliedRange(nextRange);
    updateUrlSelection("custom", nextRange);
  };

  // Refresh re-fetches using the currently applied range without resetting or rewriting the URL.
  const handleRefreshAll = () => {
    void fetchAnalytics(organizationId, appliedRange);
    void fetchAutomations(organizationId, canViewApprovals);
    void fetchRecent(organizationId);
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

  const isRefreshing = analyticsLoading || automationsLoading || recentLoading;

  return (
    <div className="space-y-5">
      <div className="space-y-2">
        <DateRangeToolbar
          preset={preset}
          draftRange={draftRange}
          hasUnappliedChanges={hasUnappliedChanges}
          validationError={draftValidationError}
          refreshing={isRefreshing}
          onPresetChange={handlePresetChange}
          onDraftRangeChange={handleDraftRangeChange}
          onApplyRange={handleApplyRange}
          onRefresh={handleRefreshAll}
        />
        <p className="px-0.5 text-xs text-ink-muted">
          Showing activity for{" "}
          <span className="font-medium text-navy-900">{dateRangeLabel}</span>.
          {selectedMetric && (
            <>
              {" "}
              Financial figures shown in{" "}
              <span className="font-medium text-navy-900">{selectedMetric.currency}</span>.
            </>
          )}
        </p>
      </div>

      {analyticsError && (
        analyticsErrorStatus === 403 ? (
          <ForbiddenBlock message={analyticsError} />
        ) : (
          <ErrorBlock
            title="Could not load business analytics"
            message={analyticsError}
            onRetry={() => void fetchAnalytics(organizationId, appliedRange)}
          />
        )
      )}

      <KpiSummaryRow
        analytics={analytics}
        selectedMetric={selectedMetric}
        loading={analyticsLoading}
      />

      <AttentionPanel
        analytics={analytics}
        selectedMetric={selectedMetric}
        pendingApprovalsCount={pendingApprovalsCount}
        executionSummary={executionSummary}
        role={role}
        loadingRole={loadingRole}
        loading={analyticsLoading || automationsLoading}
        hasAnyError={Boolean(analyticsError || automationsError)}
        onRetry={handleRefreshAll}
      />

      <QuickActions role={role} loadingRole={loadingRole} />

      <div className="grid gap-4 lg:grid-cols-12">
        <div className="lg:col-span-7">
          <FinancialSummaryChart
            metrics={analytics?.financial ?? []}
            selectedCurrency={selectedCurrency}
            onSelectCurrency={setSelectedCurrency}
            loading={analyticsLoading}
          />
        </div>
        <div className="lg:col-span-5">
          <OperationsProgressCard analytics={analytics} loading={analyticsLoading} />
        </div>
      </div>

      <div className="grid gap-4 lg:grid-cols-2">
        <AutomationsActivityCard
          canViewApprovals={canViewApprovals}
          pendingApprovalsCount={pendingApprovalsCount}
          activeWorkflowsCount={activeWorkflowsCount}
          executions={executions}
          workflowNames={workflowNames}
          loading={automationsLoading}
          error={automationsError}
          errorStatus={automationsErrorStatus}
          onRetry={() => void fetchAutomations(organizationId, canViewApprovals)}
        />
        <AiInsightsPanel
          insights={insights}
          loading={insightsLoading}
          error={insightsError}
          errorStatus={insightsErrorStatus}
          disabled={analyticsLoading}
          dateRangeLabel={dateRangeLabel}
          onGenerate={() => void generateInsights()}
        />
      </div>

      <RecentActivityStrip
        leads={recentLeads}
        projects={recentProjects}
        loading={recentLoading}
        error={recentError}
        errorStatus={recentErrorStatus}
        onRetry={() => void fetchRecent(organizationId)}
      />
    </div>
  );
}
