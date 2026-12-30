"use client";

import * as React from "react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { History, Info, Workflow } from "lucide-react";
import { ConfirmDialog } from "@/components/crm/crm-badges";
import { useSession } from "@/components/app/session-context";
import {
  ErrorBlock,
  LoadingBlock,
} from "@/components/app/state-blocks";
import { ExecutionSummaryStrip } from "@/components/automations/execution-summary-strip";
import { ExecutionsSection } from "@/components/automations/executions-section";
import { ReadinessStatusBar } from "@/components/automations/readiness-status-bar";
import { RunWorkflowSheet } from "@/components/automations/run-workflow-sheet";
import { WorkflowFormSheet } from "@/components/automations/workflow-form-sheet";
import { WorkflowsSection } from "@/components/automations/workflows-section";
import { ApiError, backendApi } from "@/lib/api-client";
import {
  fetchExecutionSummary,
  fetchReadiness,
} from "@/lib/automations-api";
import type { MemberRole, TeamMemberListResponse } from "@/types/api";
import {
  AUTOMATION_EXECUTION_STATUSES,
  AUTOMATION_TRIGGER_TYPES,
  type AutomationExecutionListResponse,
  type AutomationExecutionResponse,
  type AutomationExecutionStatus,
  type AutomationExecutionSummaryResponse,
  type AutomationTriggerType,
  type AutomationWorkflowListResponse,
  type AutomationWorkflowResponse,
  type ReadinessResponse,
} from "@/types/automations";
import { cn } from "@/lib/utils";

const PAGE_SIZE = 20;
const UUID_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

type AutomationsTab = "workflows" | "executions";

function parseTab(raw: string | null): AutomationsTab {
  return raw === "executions" ? "executions" : "workflows";
}

function parseTriggerType(raw: string | null): AutomationTriggerType | "" {
  return raw && (AUTOMATION_TRIGGER_TYPES as readonly string[]).includes(raw)
    ? (raw as AutomationTriggerType)
    : "";
}

function parseIsActive(raw: string | null): "all" | "active" | "inactive" {
  if (raw === "true") return "active";
  if (raw === "false") return "inactive";
  return "all";
}

function parseExecutionStatus(
  raw: string | null
): AutomationExecutionStatus | "" {
  return raw &&
    (AUTOMATION_EXECUTION_STATUSES as readonly string[]).includes(raw)
    ? (raw as AutomationExecutionStatus)
    : "";
}

function parseUuid(raw: string | null): string {
  return raw && UUID_PATTERN.test(raw) ? raw : "";
}

function parsePage(raw: string | null): number {
  const n = Number.parseInt(raw ?? "1", 10);
  return Number.isFinite(n) && n >= 1 ? n : 1;
}

interface AutomationsWorkspaceProps {
  organizationId: string;
  role: MemberRole | null;
}

export function AutomationsWorkspace({
  organizationId,
  role,
}: AutomationsWorkspaceProps) {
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

  const canManage =
    roleReady && (role === "owner" || role === "admin" || role === "manager");

  // URL-derived state
  const activeTab = parseTab(searchParams.get("tab"));
  const urlSearch = searchParams.get("search") ?? "";
  const urlTriggerType = parseTriggerType(searchParams.get("trigger_type"));
  const urlIsActive = parseIsActive(searchParams.get("is_active"));
  const urlWorkflowId = parseUuid(searchParams.get("workflow_id"));
  const urlStatus = parseExecutionStatus(searchParams.get("status"));
  const urlPage = parsePage(searchParams.get("page"));

  const [searchInput, setSearchInput] = React.useState(urlSearch);
  React.useEffect(() => {
    setSearchInput(urlSearch);
  }, [urlSearch]);

  const updateUrl = React.useCallback(
    (patch: Record<string, string | null>, replace = false) => {
      const next = new URLSearchParams(searchParams.toString());
      for (const [k, v] of Object.entries(patch)) {
        if (v === null || v === "") next.delete(k);
        else next.set(k, v);
      }
      const query = next.toString();
      if (query === searchParams.toString()) return;
      const target = query ? `${pathname}?${query}` : pathname;
      if (replace) router.replace(target, { scroll: false });
      else router.push(target, { scroll: false });
    },
    [pathname, router, searchParams]
  );

  // Debounce search input into URL when on workflows tab
  React.useEffect(() => {
    if (activeTab !== "workflows") return;
    if (searchInput.trim() === urlSearch.trim()) return;
    const timer = setTimeout(() => {
      updateUrl({ search: searchInput.trim() || null, page: null }, true);
    }, 300);
    return () => clearTimeout(timer);
  }, [activeTab, searchInput, urlSearch, updateUrl]);

  // Org-scoped state: Workflows list
  const [workflows, setWorkflows] = React.useState<AutomationWorkflowResponse[]>([]);
  const [workflowsTotal, setWorkflowsTotal] = React.useState(0);
  const [loadingWorkflows, setLoadingWorkflows] = React.useState(false);
  const [workflowsError, setWorkflowsError] = React.useState<string | null>(null);
  const [workflowsErrorStatus, setWorkflowsErrorStatus] = React.useState<
    number | null
  >(null);

  // Org-scoped state: Executions list
  const [executions, setExecutions] = React.useState<AutomationExecutionResponse[]>([]);
  const [executionsTotal, setExecutionsTotal] = React.useState(0);
  const [loadingExecutions, setLoadingExecutions] = React.useState(false);
  const [executionsError, setExecutionsError] = React.useState<string | null>(null);
  const [executionsErrorStatus, setExecutionsErrorStatus] = React.useState<
    number | null
  >(null);

  // Org-scoped summary & system readiness (fetched only on executions tab)
  const [summary, setSummary] =
    React.useState<AutomationExecutionSummaryResponse | null>(null);
  const [loadingSummary, setLoadingSummary] = React.useState(false);
  const [summaryError, setSummaryError] = React.useState<string | null>(null);

  const [readiness, setReadiness] = React.useState<ReadinessResponse | null>(
    null
  );
  const [readinessHttpStatus, setReadinessHttpStatus] = React.useState<
    number | null
  >(null);
  const [loadingReadiness, setLoadingReadiness] = React.useState(false);
  const [readinessError, setReadinessError] = React.useState<string | null>(
    null
  );

  // Lookup caches (up to 100 workflows + fallback fetched workflows + members email map)
  const [workflowOptions, setWorkflowOptions] = React.useState<
    AutomationWorkflowResponse[]
  >([]);
  const [workflowLookupTruncated, setWorkflowLookupTruncated] = React.useState(false);
  const [extraWorkflows, setExtraWorkflows] = React.useState<
    Record<string, AutomationWorkflowResponse>
  >({});
  const [memberEmailMap, setMemberEmailMap] = React.useState<Map<string, string>>(
    () => new Map()
  );

  // Feedback banner
  const [notice, setNotice] = React.useState<string | null>(null);
  const [actionError, setActionError] = React.useState<string | null>(null);

  // Sheets & dialogs
  const [workflowSheetOpen, setWorkflowSheetOpen] = React.useState(false);
  const [editingWorkflow, setEditingWorkflow] =
    React.useState<AutomationWorkflowResponse | null>(null);
  const [runSheetOpen, setRunSheetOpen] = React.useState(false);
  const [runLockedWorkflow, setRunLockedWorkflow] =
    React.useState<AutomationWorkflowResponse | null>(null);
  const [deactivatingWorkflow, setDeactivatingWorkflow] =
    React.useState<AutomationWorkflowResponse | null>(null);
  const [deactivateError, setDeactivateError] = React.useState<string | null>(null);
  const [togglingId, setTogglingId] = React.useState<string | null>(null);

  // Request identity & abort controllers
  const workflowsReqIdRef = React.useRef(0);
  const executionsReqIdRef = React.useRef(0);
  const summaryReqIdRef = React.useRef(0);
  const readinessReqIdRef = React.useRef(0);
  const lookupReqIdRef = React.useRef(0);
  const membersReqIdRef = React.useRef(0);
  const mutationSeqRef = React.useRef(0);
  const fallbackGenRef = React.useRef(0);
  const workflowsAbortRef = React.useRef<AbortController | null>(null);
  const executionsAbortRef = React.useRef<AbortController | null>(null);
  const summaryAbortRef = React.useRef<AbortController | null>(null);
  const readinessAbortRef = React.useRef<AbortController | null>(null);
  const lookupAbortRef = React.useRef<AbortController | null>(null);
  const membersAbortRef = React.useRef<AbortController | null>(null);
  const fallbackAbortMapRef = React.useRef<Map<string, AbortController>>(new Map());
  const fallbackInFlightRef = React.useRef<Set<string>>(new Set());
  const fallbackPermanentSkipRef = React.useRef<Set<string>>(new Set());
  const orgIdRef = React.useRef(organizationId);
  const canManageRef = React.useRef(canManage);
  const deactivatingIdRef = React.useRef<string | null>(null);
  const prevOrgIdRef = React.useRef(organizationId);
  const prevCanManageRef = React.useRef(canManage);
  // State-driven org URL cleanup gate: evaluated during render so no frame
  // ever fires an old org's workflow_id or page filter with a new org header.
  const [syncedOrgId, setSyncedOrgId] = React.useState(organizationId);
  const hasStaleOrgUrlParams = Boolean(
    searchParams.get("workflow_id") || searchParams.get("page")
  );
  const awaitingOrgUrlCleanup =
    syncedOrgId !== organizationId && hasStaleOrgUrlParams;

  React.useEffect(() => {
    orgIdRef.current = organizationId;
    canManageRef.current = canManage;
    deactivatingIdRef.current = deactivatingWorkflow?.id ?? null;
  });

  // Reset immediately when organization changes
  React.useEffect(() => {
    if (prevOrgIdRef.current !== organizationId) {
      prevOrgIdRef.current = organizationId;
      workflowsAbortRef.current?.abort();
      executionsAbortRef.current?.abort();
      summaryAbortRef.current?.abort();
      readinessAbortRef.current?.abort();
      lookupAbortRef.current?.abort();
      membersAbortRef.current?.abort();
      for (const ctrl of fallbackAbortMapRef.current.values()) {
        ctrl.abort();
      }
      fallbackAbortMapRef.current.clear();
      fallbackInFlightRef.current.clear();
      fallbackPermanentSkipRef.current.clear();
      fallbackGenRef.current += 1;
      workflowsReqIdRef.current += 1;
      executionsReqIdRef.current += 1;
      summaryReqIdRef.current += 1;
      readinessReqIdRef.current += 1;
      lookupReqIdRef.current += 1;
      membersReqIdRef.current += 1;
      mutationSeqRef.current += 1;

      setWorkflows([]);
      setWorkflowsTotal(0);
      setWorkflowsError(null);
      setWorkflowsErrorStatus(null);
      setExecutions([]);
      setExecutionsTotal(0);
      setExecutionsError(null);
      setExecutionsErrorStatus(null);
      setSummary(null);
      setSummaryError(null);
      setLoadingSummary(false);
      setWorkflowOptions([]);
      setWorkflowLookupTruncated(false);
      setExtraWorkflows({});
      setMemberEmailMap(new Map());
      setNotice(null);
      setActionError(null);
      setWorkflowSheetOpen(false);
      setEditingWorkflow(null);
      setRunSheetOpen(false);
      setRunLockedWorkflow(null);
      setDeactivatingWorkflow(null);
      setDeactivateError(null);
      setTogglingId(null);

      // Clear org-specific URL filter and reset pagination on org switch.
      if (hasStaleOrgUrlParams) {
        updateUrl({ workflow_id: null, page: null }, true);
      }
    }
  }, [organizationId, hasStaleOrgUrlParams, updateUrl]);

  React.useEffect(() => {
    if (syncedOrgId !== organizationId && !hasStaleOrgUrlParams) {
      setSyncedOrgId(organizationId);
    }
  }, [syncedOrgId, organizationId, hasStaleOrgUrlParams]);

  // Immediately close mutation sheets/dialogs if permissions downgrade
  React.useEffect(() => {
    const wasCanManage = prevCanManageRef.current;
    prevCanManageRef.current = canManage;
    if (wasCanManage && !canManage) {
      mutationSeqRef.current += 1;
      setWorkflowSheetOpen(false);
      setEditingWorkflow(null);
      setRunSheetOpen(false);
      setRunLockedWorkflow(null);
      setDeactivatingWorkflow(null);
      setDeactivateError(null);
    }
  }, [canManage]);

  React.useEffect(() => {
    const fallbackAbortMap = fallbackAbortMapRef.current;
    const fallbackInFlight = fallbackInFlightRef.current;
    return () => {
      workflowsAbortRef.current?.abort();
      executionsAbortRef.current?.abort();
      summaryAbortRef.current?.abort();
      readinessAbortRef.current?.abort();
      lookupAbortRef.current?.abort();
      membersAbortRef.current?.abort();
      for (const ctrl of fallbackAbortMap.values()) {
        ctrl.abort();
      }
      fallbackAbortMap.clear();
      fallbackInFlight.clear();
      fallbackGenRef.current += 1;
      mutationSeqRef.current += 1;
    };
  }, []);

  const fetchWorkflowLookup = React.useCallback(async () => {
    lookupAbortRef.current?.abort();
    const controller = new AbortController();
    lookupAbortRef.current = controller;
    const reqId = ++lookupReqIdRef.current;

    try {
      const res = await backendApi<AutomationWorkflowListResponse>(
        "/automations?skip=0&limit=100",
        { organizationId, signal: controller.signal }
      );
      if (controller.signal.aborted || reqId !== lookupReqIdRef.current) return;
      setWorkflowOptions(res.items);
      setWorkflowLookupTruncated(res.total > res.items.length);
    } catch {
      // Best-effort lookup cache; primary views surface their own errors.
    }
  }, [organizationId]);

  const fetchMemberEmails = React.useCallback(async () => {
    membersAbortRef.current?.abort();
    const controller = new AbortController();
    membersAbortRef.current = controller;
    const reqId = ++membersReqIdRef.current;

    try {
      const res = await backendApi<TeamMemberListResponse>(
        `/organizations/${organizationId}/members`,
        { organizationId, signal: controller.signal }
      );
      if (controller.signal.aborted || reqId !== membersReqIdRef.current) return;
      const nextMap = new Map<string, string>();
      for (const m of res.members) {
        nextMap.set(m.user_id, m.email);
      }
      setMemberEmailMap(nextMap);
    } catch {
      // Best-effort email display cache.
    }
  }, [organizationId]);

  const fetchWorkflows = React.useCallback(async () => {
    if (awaitingOrgUrlCleanup) return;

    workflowsAbortRef.current?.abort();
    const controller = new AbortController();
    workflowsAbortRef.current = controller;
    const reqId = ++workflowsReqIdRef.current;

    setLoadingWorkflows(true);
    setWorkflowsError(null);
    setWorkflowsErrorStatus(null);

    const params = new URLSearchParams();
    params.set("skip", String((urlPage - 1) * PAGE_SIZE));
    params.set("limit", String(PAGE_SIZE));
    if (urlSearch.trim()) params.set("search", urlSearch.trim());
    if (urlTriggerType) params.set("trigger_type", urlTriggerType);
    if (urlIsActive === "active") params.set("is_active", "true");
    if (urlIsActive === "inactive") params.set("is_active", "false");

    try {
      const res = await backendApi<AutomationWorkflowListResponse>(
        `/automations?${params.toString()}`,
        { organizationId, signal: controller.signal }
      );
      if (controller.signal.aborted || reqId !== workflowsReqIdRef.current) return;
      setWorkflows(res.items);
      setWorkflowsTotal(res.total);
    } catch (err) {
      if (err instanceof DOMException && err.name === "AbortError") return;
      if (reqId !== workflowsReqIdRef.current) return;
      setWorkflows([]);
      setWorkflowsTotal(0);
      setWorkflowsErrorStatus(err instanceof ApiError ? err.status : null);
      setWorkflowsError(
        err instanceof ApiError
          ? err.message
          : "Unable to load automation workflows right now."
      );
    } finally {
      if (reqId === workflowsReqIdRef.current) {
        setLoadingWorkflows(false);
      }
    }
  }, [organizationId, awaitingOrgUrlCleanup, urlPage, urlSearch, urlTriggerType, urlIsActive]);

  const fetchExecutions = React.useCallback(async () => {
    if (awaitingOrgUrlCleanup) return;

    executionsAbortRef.current?.abort();
    const controller = new AbortController();
    executionsAbortRef.current = controller;
    const reqId = ++executionsReqIdRef.current;

    setLoadingExecutions(true);
    setExecutionsError(null);
    setExecutionsErrorStatus(null);

    const params = new URLSearchParams();
    params.set("skip", String((urlPage - 1) * PAGE_SIZE));
    params.set("limit", String(PAGE_SIZE));
    if (urlWorkflowId) params.set("workflow_id", urlWorkflowId);
    if (urlStatus) params.set("status", urlStatus);

    try {
      const res = await backendApi<AutomationExecutionListResponse>(
        `/automations/executions?${params.toString()}`,
        { organizationId, signal: controller.signal }
      );
      if (controller.signal.aborted || reqId !== executionsReqIdRef.current) return;
      setExecutions(res.items);
      setExecutionsTotal(res.total);
    } catch (err) {
      if (err instanceof DOMException && err.name === "AbortError") return;
      if (reqId !== executionsReqIdRef.current) return;
      setExecutions([]);
      setExecutionsTotal(0);
      setExecutionsErrorStatus(err instanceof ApiError ? err.status : null);
      setExecutionsError(
        err instanceof ApiError
          ? err.message
          : "Unable to load execution history right now."
      );
    } finally {
      if (reqId === executionsReqIdRef.current) {
        setLoadingExecutions(false);
      }
    }
  }, [organizationId, awaitingOrgUrlCleanup, urlPage, urlWorkflowId, urlStatus]);

  // Initial lookup & member fetch per org once role is verified
  React.useEffect(() => {
    if (!roleReady) return;
    void fetchWorkflowLookup();
    void fetchMemberEmails();
  }, [roleReady, fetchWorkflowLookup, fetchMemberEmails]);

  const loadSummary = React.useCallback(async () => {
    summaryAbortRef.current?.abort();
    const controller = new AbortController();
    summaryAbortRef.current = controller;
    const reqId = ++summaryReqIdRef.current;
    const reqOrgId = organizationId;

    setLoadingSummary(true);
    setSummaryError(null);
    try {
      const res = await fetchExecutionSummary(reqOrgId, controller.signal);
      if (
        controller.signal.aborted ||
        reqId !== summaryReqIdRef.current ||
        orgIdRef.current !== reqOrgId
      ) {
        return;
      }
      setSummary(res);
    } catch (err) {
      if (err instanceof DOMException && err.name === "AbortError") return;
      if (reqId !== summaryReqIdRef.current || orgIdRef.current !== reqOrgId) {
        return;
      }
      setSummaryError(
        err instanceof ApiError
          ? err.message
          : "Unable to load execution summary right now."
      );
    } finally {
      if (reqId === summaryReqIdRef.current && orgIdRef.current === reqOrgId) {
        setLoadingSummary(false);
      }
    }
  }, [organizationId]);

  const loadReadiness = React.useCallback(async () => {
    readinessAbortRef.current?.abort();
    const controller = new AbortController();
    readinessAbortRef.current = controller;
    const reqId = ++readinessReqIdRef.current;

    setLoadingReadiness(true);
    setReadinessError(null);
    try {
      const res = await fetchReadiness(controller.signal);
      if (controller.signal.aborted || reqId !== readinessReqIdRef.current) {
        return;
      }
      setReadiness(res.data);
      setReadinessHttpStatus(res.httpStatus);
    } catch (err) {
      if (err instanceof DOMException && err.name === "AbortError") return;
      if (reqId !== readinessReqIdRef.current) return;
      setReadiness(null);
      setReadinessHttpStatus(null);
      setReadinessError(
        err instanceof ApiError
          ? err.message
          : "Unable to verify readiness."
      );
    } finally {
      if (reqId === readinessReqIdRef.current) {
        setLoadingReadiness(false);
      }
    }
  }, []);

  // Tab data fetch (filters & pagination re-fetch list only, not org summary/readiness)
  React.useEffect(() => {
    if (!roleReady) return;
    if (activeTab === "workflows") {
      void fetchWorkflows();
    } else {
      void fetchExecutions();
    }
  }, [roleReady, activeTab, fetchWorkflows, fetchExecutions]);

  React.useEffect(() => {
    if (!roleReady || activeTab !== "executions" || awaitingOrgUrlCleanup) {
      return;
    }
    void loadSummary();
    void loadReadiness();
  }, [roleReady, activeTab, awaitingOrgUrlCleanup, loadSummary, loadReadiness]);

  const workflowMap = React.useMemo(() => {
    const map = new Map<string, AutomationWorkflowResponse>();
    for (const wf of workflowOptions) map.set(wf.id, wf);
    for (const wf of workflows) map.set(wf.id, wf);
    for (const wf of Object.values(extraWorkflows)) map.set(wf.id, wf);
    return map;
  }, [workflowOptions, workflows, extraWorkflows]);

  // Deduplicated fallback GET /automations/{id} for executions whose workflow
  // wasn't in the first 100 workflows. Unrelated lookups stay alive across
  // workflowMap updates, and transient errors are NOT permanently blacklisted.
  React.useEffect(() => {
    if (!roleReady || activeTab !== "executions" || executions.length === 0) {
      return;
    }
    const gen = fallbackGenRef.current;
    const reqOrgId = organizationId;
    const missingIds = Array.from(
      new Set(
        executions
          .map((e) => e.workflow_id)
          .filter(
            (id) =>
              !workflowMap.has(id) &&
              !fallbackInFlightRef.current.has(id) &&
              !fallbackPermanentSkipRef.current.has(id)
          )
      )
    );
    if (missingIds.length === 0) return;

    for (const id of missingIds) {
      const controller = new AbortController();
      fallbackAbortMapRef.current.set(id, controller);
      fallbackInFlightRef.current.add(id);

      void backendApi<AutomationWorkflowResponse>(`/automations/${id}`, {
        organizationId: reqOrgId,
        signal: controller.signal,
      })
        .then((wf) => {
          if (
            controller.signal.aborted ||
            fallbackGenRef.current !== gen ||
            orgIdRef.current !== reqOrgId
          ) {
            return;
          }
          setExtraWorkflows((prev) => ({ ...prev, [wf.id]: wf }));
        })
        .catch((err) => {
          if (
            fallbackGenRef.current !== gen ||
            orgIdRef.current !== reqOrgId
          ) {
            return;
          }
          // Permanently skip only definitive missing/forbidden responses.
          if (
            err instanceof ApiError &&
            (err.status === 404 || err.status === 403)
          ) {
            fallbackPermanentSkipRef.current.add(id);
          }
        })
        .finally(() => {
          if (fallbackGenRef.current === gen) {
            fallbackInFlightRef.current.delete(id);
            fallbackAbortMapRef.current.delete(id);
          }
        });
    }
  }, [roleReady, activeTab, executions, workflowMap, organizationId]);

  const hasActiveWorkflows = React.useMemo(
    () =>
      workflowOptions.some((w) => w.is_active) ||
      workflows.some((w) => w.is_active),
    [workflowOptions, workflows]
  );

  async function handleActivate(wf: AutomationWorkflowResponse) {
    if (!canManage || togglingId) return;
    const reqOrgId = organizationId;
    const reqWorkflowId = wf.id;
    const reqSeq = ++mutationSeqRef.current;

    const isStillCurrent = () =>
      mutationSeqRef.current === reqSeq && orgIdRef.current === reqOrgId;

    setActionError(null);
    setNotice(null);
    setTogglingId(reqWorkflowId);
    try {
      await backendApi<AutomationWorkflowResponse>(
        `/automations/${reqWorkflowId}/activate`,
        { method: "POST", organizationId: reqOrgId }
      );
      if (!isStillCurrent() || !canManageRef.current) return;
      setNotice(`"${wf.name}" is now active.`);
      void fetchWorkflows();
      void fetchWorkflowLookup();
    } catch (err) {
      if (!isStillCurrent()) return;
      setActionError(
        err instanceof ApiError
          ? err.message
          : "Unable to activate this workflow right now."
      );
    } finally {
      if (isStillCurrent()) {
        setTogglingId(null);
      }
    }
  }

  async function handleConfirmDeactivate() {
    if (!canManage || !deactivatingWorkflow || togglingId) return;
    const reqOrgId = organizationId;
    const reqWorkflowId = deactivatingWorkflow.id;
    const reqWorkflowName = deactivatingWorkflow.name;
    const reqSeq = ++mutationSeqRef.current;

    const isStillCurrent = () =>
      mutationSeqRef.current === reqSeq &&
      orgIdRef.current === reqOrgId &&
      deactivatingIdRef.current === reqWorkflowId;

    setDeactivateError(null);
    setTogglingId(reqWorkflowId);
    try {
      await backendApi<AutomationWorkflowResponse>(
        `/automations/${reqWorkflowId}/deactivate`,
        { method: "POST", organizationId: reqOrgId }
      );
      if (!isStillCurrent() || !canManageRef.current) return;
      setDeactivatingWorkflow(null);
      setNotice(`"${reqWorkflowName}" was deactivated. Execution history is preserved.`);
      void fetchWorkflows();
      void fetchWorkflowLookup();
    } catch (err) {
      if (!isStillCurrent()) return;
      setDeactivateError(
        err instanceof ApiError
          ? err.message
          : "Unable to deactivate this workflow right now."
      );
    } finally {
      if (isStillCurrent()) {
        setTogglingId(null);
      }
    }
  }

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
        message={`${roleError} Automation controls are unavailable until your role is verified.`}
        onRetry={retryRoleVerification}
      />
    );
  }

  if (!roleReady) {
    return <LoadingBlock label="Preparing automations workspace..." />;
  }

  return (
    <div className="space-y-5">
      {/* Honest Operational Notice */}
      <div className="flex items-start gap-2.5 rounded-xl border border-ivory-300 bg-ivory-50/80 px-4 py-3 text-xs leading-relaxed text-ink-secondary">
        <Info className="mt-0.5 h-4 w-4 shrink-0 text-navy-700" />
        <p>
          Workflow definitions, transactional business-event dispatch (6 events), scheduled triggers, manual execution requests, background runner execution, approval decisions, and audit logs are connected to the live backend.{" "}
          <strong className="font-medium text-navy-900">
            Safety defaults:
          </strong>{" "}
          AI actions such as <code className="rounded bg-ivory-100 px-1 py-0.5">qualify_lead_ai</code> are advisory only and require human approval, and outbound SMTP notification delivery stays disabled by default (<code className="rounded bg-ivory-100 px-1 py-0.5">AUTOMATION_NOTIFICATIONS_ENABLED=false</code>).
        </p>
      </div>

      {/* Transient feedback banners */}
      {notice && (
        <div
          role="status"
          className="flex items-center justify-between gap-3 rounded-xl border border-status-sage/25 bg-status-sage-soft/75 px-4 py-3 text-xs font-medium text-navy-900"
        >
          <span>{notice}</span>
          <button
            type="button"
            onClick={() => setNotice(null)}
            className="text-xs font-medium text-ink-muted hover:text-navy-900 cursor-pointer"
          >
            Dismiss
          </button>
        </div>
      )}

      {actionError && (
        <ErrorBlock
          title="Action could not be completed"
          message={actionError}
          onRetry={() => setActionError(null)}
        />
      )}

      {/* Tab Bar */}
      <div
        role="tablist"
        aria-label="Automations sections"
        className="flex w-full gap-1 rounded-xl border border-ivory-200 bg-ivory-100 p-1 sm:inline-flex sm:w-auto"
      >
        <button
          type="button"
          role="tab"
          aria-selected={activeTab === "workflows"}
          onClick={() =>
            updateUrl({
              tab: "workflows",
              workflow_id: null,
              status: null,
              page: null,
            })
          }
          className={cn(
            "inline-flex flex-1 items-center justify-center gap-2 rounded-lg px-4 py-2 text-xs font-semibold whitespace-nowrap transition-colors cursor-pointer sm:flex-none",
            activeTab === "workflows"
              ? "bg-white text-navy-900 shadow-sm"
              : "text-ink-secondary hover:text-navy-900"
          )}
        >
          <Workflow className="h-3.5 w-3.5" />
          Workflows
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={activeTab === "executions"}
          onClick={() =>
            updateUrl({
              tab: "executions",
              search: null,
              trigger_type: null,
              is_active: null,
              page: null,
            })
          }
          className={cn(
            "inline-flex flex-1 items-center justify-center gap-2 rounded-lg px-4 py-2 text-xs font-semibold whitespace-nowrap transition-colors cursor-pointer sm:flex-none",
            activeTab === "executions"
              ? "bg-white text-navy-900 shadow-sm"
              : "text-ink-secondary hover:text-navy-900"
          )}
        >
          <History className="h-3.5 w-3.5" />
          Executions
        </button>
      </div>

      {/* Tab Panels */}
      {activeTab === "workflows" ? (
        <WorkflowsSection
          workflows={workflows}
          total={workflowsTotal}
          page={urlPage}
          pageSize={PAGE_SIZE}
          loading={loadingWorkflows}
          error={workflowsError}
          errorStatus={workflowsErrorStatus}
          searchInput={searchInput}
          triggerTypeFilter={urlTriggerType}
          isActiveFilter={urlIsActive}
          canManage={canManage}
          togglingId={togglingId}
          onSearchChange={setSearchInput}
          onTriggerTypeChange={(value) =>
            updateUrl({ trigger_type: value || null, page: null })
          }
          onIsActiveChange={(value) =>
            updateUrl({
              is_active:
                value === "active"
                  ? "true"
                  : value === "inactive"
                    ? "false"
                    : null,
              page: null,
            })
          }
          onClearFilters={() => {
            setSearchInput("");
            updateUrl({
              search: null,
              trigger_type: null,
              is_active: null,
              page: null,
            });
          }}
          onPageChange={(nextPage) =>
            updateUrl({ page: nextPage > 1 ? String(nextPage) : null })
          }
          onRefresh={() => {
            void fetchWorkflows();
            void fetchWorkflowLookup();
          }}
          onCreate={() => {
            setEditingWorkflow(null);
            setWorkflowSheetOpen(true);
          }}
          onEdit={(wf) => {
            setEditingWorkflow(wf);
            setWorkflowSheetOpen(true);
          }}
          onRun={(wf) => {
            setRunLockedWorkflow(wf);
            setRunSheetOpen(true);
          }}
          onToggleActive={(wf) => {
            if (wf.is_active) {
              setDeactivateError(null);
              setDeactivatingWorkflow(wf);
            } else {
              void handleActivate(wf);
            }
          }}
        />
      ) : (
        <div className="space-y-4">
          <ReadinessStatusBar
            readiness={readiness}
            httpStatus={readinessHttpStatus}
            loading={loadingReadiness}
            error={readinessError}
            onRefresh={() => {
              void loadReadiness();
            }}
          />
          <ExecutionSummaryStrip
            summary={summary}
            loading={loadingSummary}
            error={summaryError}
            onRetry={() => {
              void loadSummary();
            }}
          />
          <ExecutionsSection
            executions={executions}
            total={executionsTotal}
            page={urlPage}
            pageSize={PAGE_SIZE}
            loading={loadingExecutions}
            error={executionsError}
            errorStatus={executionsErrorStatus}
            workflowFilterId={urlWorkflowId}
            statusFilter={urlStatus}
            workflowOptions={workflowOptions}
            workflowLookupTruncated={workflowLookupTruncated}
            workflowMap={workflowMap}
            memberEmailMap={memberEmailMap}
            canManage={canManage}
            hasActiveWorkflows={hasActiveWorkflows}
            leaseTimeoutSeconds={summary?.lease_timeout_seconds ?? null}
            onWorkflowFilterChange={(workflowId) =>
              updateUrl({ workflow_id: workflowId || null, page: null })
            }
            onStatusFilterChange={(status) =>
              updateUrl({ status: status || null, page: null })
            }
            onClearFilters={() =>
              updateUrl({ workflow_id: null, status: null, page: null })
            }
            onPageChange={(nextPage) =>
              updateUrl({ page: nextPage > 1 ? String(nextPage) : null })
            }
            onRefresh={() => {
              void fetchExecutions();
              void fetchWorkflowLookup();
              void loadSummary();
              void loadReadiness();
            }}
            onRunWorkflow={() => {
              setRunLockedWorkflow(null);
              setRunSheetOpen(true);
            }}
          />
        </div>
      )}

      {/* Sheets & Dialogs */}
      <WorkflowFormSheet
        open={workflowSheetOpen}
        onOpenChange={(next) => {
          setWorkflowSheetOpen(next);
          if (!next) setEditingWorkflow(null);
        }}
        organizationId={organizationId}
        workflow={editingWorkflow}
        canManage={canManage}
        onSaved={(saved, mode) => {
          setNotice(
            mode === "create"
              ? `Workflow "${saved.name}" created.`
              : `Workflow "${saved.name}" updated.`
          );
          void fetchWorkflows();
          void fetchWorkflowLookup();
        }}
      />

      <RunWorkflowSheet
        open={runSheetOpen}
        onOpenChange={(next) => {
          setRunSheetOpen(next);
          if (!next) setRunLockedWorkflow(null);
        }}
        organizationId={organizationId}
        workflows={workflowOptions.length > 0 ? workflowOptions : workflows}
        lockedWorkflow={runLockedWorkflow}
        canManage={canManage}
        onCreated={() => {
          const alreadyOnCleanExecutions =
            activeTab === "executions" &&
            urlPage === 1 &&
            urlWorkflowId === "" &&
            urlStatus === "";
          updateUrl(
            {
              tab: "executions",
              search: null,
              trigger_type: null,
              is_active: null,
              workflow_id: null,
              status: null,
              page: null,
            },
            true
          );
          if (alreadyOnCleanExecutions) {
            void fetchExecutions();
            void loadSummary();
          }
        }}
      />

      <ConfirmDialog
        open={deactivatingWorkflow !== null}
        onOpenChange={(next) => {
          if (!next) {
            setDeactivatingWorkflow(null);
            setDeactivateError(null);
          }
        }}
        title="Deactivate workflow?"
        description={
          deactivatingWorkflow
            ? `Deactivating "${deactivatingWorkflow.name}" stops new executions from being requested. Existing execution history and logs remain preserved, and you can reactivate it anytime.`
            : ""
        }
        confirmLabel="Deactivate"
        confirmVariant="destructive"
        busy={deactivatingWorkflow !== null && togglingId === deactivatingWorkflow.id}
        error={deactivateError}
        onConfirm={handleConfirmDeactivate}
      />
    </div>
  );
}
