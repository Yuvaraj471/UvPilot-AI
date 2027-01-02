"use client";

import * as React from "react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { CheckCircle2, History, Info, RefreshCw, ShieldCheck } from "lucide-react";
import { ApprovalsQueueSection } from "@/components/approvals/approvals-queue-section";
import { ReviewExecutionSheet } from "@/components/approvals/review-execution-sheet";
import { RejectExecutionDialog } from "@/components/automations/reject-execution-dialog";
import { ConfirmDialog } from "@/components/crm/crm-badges";
import { useSession } from "@/components/app/session-context";
import { ErrorBlock, LoadingBlock } from "@/components/app/state-blocks";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { ApiError, backendApi } from "@/lib/api-client";
import type { MemberRole, TeamMemberListResponse } from "@/types/api";
import {
  AUTOMATION_EXECUTION_STATUSES,
  type AutomationExecutionListResponse,
  type AutomationExecutionResponse,
  type AutomationExecutionStatus,
  type AutomationWorkflowListResponse,
  type AutomationWorkflowResponse,
} from "@/types/automations";
import { cn } from "@/lib/utils";

const PAGE_SIZE = 20;
const UUID_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

type ApprovalsTab = "review" | "history";

function parseTab(raw: string | null): ApprovalsTab {
  return raw === "history" ? "history" : "review";
}

function parseUuid(raw: string | null): string {
  return raw && UUID_PATTERN.test(raw) ? raw : "";
}

function parseExecutionStatus(
  raw: string | null
): AutomationExecutionStatus | "" {
  return raw &&
    (AUTOMATION_EXECUTION_STATUSES as readonly string[]).includes(raw)
    ? (raw as AutomationExecutionStatus)
    : "";
}

function parsePage(raw: string | null): number {
  const n = Number.parseInt(raw ?? "1", 10);
  return Number.isFinite(n) && n >= 1 ? n : 1;
}

interface ApprovalsWorkspaceProps {
  organizationId: string;
  role: MemberRole | null;
}

export function ApprovalsWorkspace({
  organizationId,
  role,
}: ApprovalsWorkspaceProps) {
  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const {
    user,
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

  const canReview =
    roleReady && (role === "owner" || role === "admin" || role === "manager");

  // URL-derived state
  const activeTab = parseTab(searchParams.get("tab"));
  const urlWorkflowId = parseUuid(searchParams.get("workflow_id"));
  const urlStatus = parseExecutionStatus(searchParams.get("status"));
  const urlPage = parsePage(searchParams.get("page"));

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

  // State-driven org URL cleanup gate: evaluated during render so no frame
  // ever sends Org A's workflow_id or page filter with Org B's header.
  const [syncedOrgId, setSyncedOrgId] = React.useState(organizationId);
  const hasStaleOrgUrlParams = Boolean(
    searchParams.get("workflow_id") || searchParams.get("page")
  );
  const awaitingOrgUrlCleanup =
    syncedOrgId !== organizationId && hasStaleOrgUrlParams;

  // Data state
  const [executions, setExecutions] = React.useState<
    AutomationExecutionResponse[]
  >([]);
  const [executionsTotal, setExecutionsTotal] = React.useState(0);
  const [loadingExecutions, setLoadingExecutions] = React.useState(false);
  const [executionsError, setExecutionsError] = React.useState<string | null>(
    null
  );
  const [executionsErrorStatus, setExecutionsErrorStatus] = React.useState<
    number | null
  >(null);

  const [pendingCount, setPendingCount] = React.useState<number | null>(null);
  const [loadingCount, setLoadingCount] = React.useState(false);

  const [workflowOptions, setWorkflowOptions] = React.useState<
    AutomationWorkflowResponse[]
  >([]);
  const [workflowLookupTruncated, setWorkflowLookupTruncated] =
    React.useState(false);
  const [extraWorkflows, setExtraWorkflows] = React.useState<
    Record<string, AutomationWorkflowResponse>
  >({});
  const [memberEmailMap, setMemberEmailMap] = React.useState<
    Map<string, string>
  >(() => new Map());

  // Feedback banners
  const [notice, setNotice] = React.useState<string | null>(null);
  const [conflictNotice, setConflictNotice] = React.useState<string | null>(
    null
  );
  const [permissionNotice, setPermissionNotice] = React.useState<string | null>(
    null
  );

  // Drawer & decision dialogs
  const [reviewExecution, setReviewExecution] =
    React.useState<AutomationExecutionResponse | null>(null);
  const [drawerRefreshSignal, setDrawerRefreshSignal] = React.useState(0);
  const [approveTarget, setApproveTarget] =
    React.useState<AutomationExecutionResponse | null>(null);
  const [approveError, setApproveError] = React.useState<string | null>(null);
  const [rejectTarget, setRejectTarget] =
    React.useState<AutomationExecutionResponse | null>(null);
  const [rejectError, setRejectError] = React.useState<string | null>(null);
  const [decidingId, setDecidingId] = React.useState<string | null>(null);

  // Request identity & abort controllers
  const executionsReqIdRef = React.useRef(0);
  const countReqIdRef = React.useRef(0);
  const lookupReqIdRef = React.useRef(0);
  const membersReqIdRef = React.useRef(0);
  const mutationSeqRef = React.useRef(0);
  const fallbackGenRef = React.useRef(0);

  const executionsAbortRef = React.useRef<AbortController | null>(null);
  const countAbortRef = React.useRef<AbortController | null>(null);
  const lookupAbortRef = React.useRef<AbortController | null>(null);
  const membersAbortRef = React.useRef<AbortController | null>(null);
  const fallbackAbortMapRef = React.useRef<Map<string, AbortController>>(
    new Map()
  );
  const fallbackInFlightRef = React.useRef<Set<string>>(new Set());
  const fallbackPermanentSkipRef = React.useRef<Set<string>>(new Set());

  const orgIdRef = React.useRef(organizationId);
  const canReviewRef = React.useRef(canReview);
  const currentUserIdRef = React.useRef(user.id);
  const approveTargetIdRef = React.useRef<string | null>(null);
  const rejectTargetIdRef = React.useRef<string | null>(null);
  const prevOrgIdRef = React.useRef(organizationId);
  const prevCanReviewRef = React.useRef(canReview);
  const roleReverifyTriggeredRef = React.useRef(false);

  React.useEffect(() => {
    orgIdRef.current = organizationId;
    canReviewRef.current = canReview;
    currentUserIdRef.current = user.id;
    approveTargetIdRef.current = approveTarget?.id ?? null;
    rejectTargetIdRef.current = rejectTarget?.id ?? null;
  });

  // Reset immediately on organization change
  React.useEffect(() => {
    if (prevOrgIdRef.current !== organizationId) {
      prevOrgIdRef.current = organizationId;
      executionsAbortRef.current?.abort();
      countAbortRef.current?.abort();
      lookupAbortRef.current?.abort();
      membersAbortRef.current?.abort();
      for (const ctrl of fallbackAbortMapRef.current.values()) {
        ctrl.abort();
      }
      fallbackAbortMapRef.current.clear();
      fallbackInFlightRef.current.clear();
      fallbackPermanentSkipRef.current.clear();
      fallbackGenRef.current += 1;
      executionsReqIdRef.current += 1;
      countReqIdRef.current += 1;
      lookupReqIdRef.current += 1;
      membersReqIdRef.current += 1;
      mutationSeqRef.current += 1;

      setExecutions([]);
      setExecutionsTotal(0);
      setExecutionsError(null);
      setExecutionsErrorStatus(null);
      setPendingCount(null);
      setWorkflowOptions([]);
      setWorkflowLookupTruncated(false);
      setExtraWorkflows({});
      setMemberEmailMap(new Map());
      setNotice(null);
      setConflictNotice(null);
      setPermissionNotice(null);
      roleReverifyTriggeredRef.current = false;
      setReviewExecution(null);
      setApproveTarget(null);
      setApproveError(null);
      setRejectTarget(null);
      setRejectError(null);
      setDecidingId(null);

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

  // Close decision dialogs and clear pending decision state immediately if permissions downgrade
  React.useEffect(() => {
    const wasCanReview = prevCanReviewRef.current;
    prevCanReviewRef.current = canReview;
    if (wasCanReview && !canReview) {
      mutationSeqRef.current += 1;
      setApproveTarget(null);
      setApproveError(null);
      setRejectTarget(null);
      setRejectError(null);
      setDecidingId(null);
    }
  }, [canReview]);

  // Unmount cleanup (StrictMode-safe)
  React.useEffect(() => {
    const fallbackAbortMap = fallbackAbortMapRef.current;
    const fallbackInFlight = fallbackInFlightRef.current;
    return () => {
      executionsAbortRef.current?.abort();
      countAbortRef.current?.abort();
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

  const fetchPendingCount = React.useCallback(async () => {
    countAbortRef.current?.abort();
    const controller = new AbortController();
    countAbortRef.current = controller;
    const reqId = ++countReqIdRef.current;

    setLoadingCount(true);
    try {
      const res = await backendApi<AutomationExecutionListResponse>(
        "/automations/executions?status=awaiting_approval&skip=0&limit=1",
        { organizationId, signal: controller.signal }
      );
      if (
        controller.signal.aborted ||
        reqId !== countReqIdRef.current ||
        orgIdRef.current !== organizationId
      ) {
        return;
      }
      setPendingCount(res.total);
    } catch (err) {
      if (err instanceof DOMException && err.name === "AbortError") return;
      if (reqId !== countReqIdRef.current) return;
      setPendingCount(null);
    } finally {
      if (reqId === countReqIdRef.current) {
        setLoadingCount(false);
      }
    }
  }, [organizationId]);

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
      if (
        controller.signal.aborted ||
        reqId !== lookupReqIdRef.current ||
        orgIdRef.current !== organizationId
      ) {
        return;
      }
      setWorkflowOptions(res.items);
      setWorkflowLookupTruncated(res.total > res.items.length);
    } catch {
      // Best-effort lookup cache; primary queue surfaces its own errors.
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
      if (
        controller.signal.aborted ||
        reqId !== membersReqIdRef.current ||
        orgIdRef.current !== organizationId
      ) {
        return;
      }
      const nextMap = new Map<string, string>();
      for (const m of res.members) nextMap.set(m.user_id, m.email);
      setMemberEmailMap(nextMap);
    } catch {
      // Best-effort email display lookup.
    }
  }, [organizationId]);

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

    if (activeTab === "review") {
      params.set("status", "awaiting_approval");
    } else if (urlStatus) {
      params.set("status", urlStatus);
    }

    try {
      const res = await backendApi<AutomationExecutionListResponse>(
        `/automations/executions?${params.toString()}`,
        { organizationId, signal: controller.signal }
      );
      if (
        controller.signal.aborted ||
        reqId !== executionsReqIdRef.current ||
        orgIdRef.current !== organizationId
      ) {
        return;
      }
      setExecutions(res.items);
      setExecutionsTotal(res.total);
      if (activeTab === "review" && !urlWorkflowId) {
        setPendingCount(res.total);
      }
    } catch (err) {
      if (err instanceof DOMException && err.name === "AbortError") return;
      if (reqId !== executionsReqIdRef.current) return;
      setExecutions([]);
      setExecutionsTotal(0);
      setExecutionsErrorStatus(err instanceof ApiError ? err.status : null);
      setExecutionsError(
        err instanceof ApiError
          ? err.message
          : activeTab === "review"
            ? "Unable to load pending approvals right now."
            : "Unable to load decision history right now."
      );
    } finally {
      if (reqId === executionsReqIdRef.current) {
        setLoadingExecutions(false);
      }
    }
  }, [organizationId, awaitingOrgUrlCleanup, activeTab, urlPage, urlWorkflowId, urlStatus]);

  React.useEffect(() => {
    if (!roleReady) return;
    void fetchPendingCount();
    void fetchWorkflowLookup();
    void fetchMemberEmails();
  }, [roleReady, fetchPendingCount, fetchWorkflowLookup, fetchMemberEmails]);

  React.useEffect(() => {
    if (!roleReady) return;
    void fetchExecutions();
  }, [roleReady, fetchExecutions]);

  const workflowMap = React.useMemo(() => {
    const map = new Map<string, AutomationWorkflowResponse>();
    for (const wf of workflowOptions) map.set(wf.id, wf);
    for (const wf of Object.values(extraWorkflows)) map.set(wf.id, wf);
    return map;
  }, [workflowOptions, extraWorkflows]);

  // Safe non-blacklisting fallback lookup for workflows outside the first 100
  React.useEffect(() => {
    if (!roleReady || executions.length === 0) return;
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
  }, [roleReady, executions, workflowMap, organizationId]);

  const refreshAfterDecision = React.useCallback(
    (stepBackIfLastOnPage: boolean) => {
      void fetchPendingCount();
      setDrawerRefreshSignal((v) => v + 1);
      if (
        stepBackIfLastOnPage &&
        activeTab === "review" &&
        executions.length === 1 &&
        urlPage > 1
      ) {
        updateUrl(
          { page: urlPage - 1 > 1 ? String(urlPage - 1) : null },
          true
        );
      } else {
        void fetchExecutions();
      }
    },
    [fetchPendingCount, fetchExecutions, activeTab, executions.length, urlPage, updateUrl]
  );

  function handleRefreshAll() {
    roleReverifyTriggeredRef.current = false;
    void fetchExecutions();
    void fetchPendingCount();
    void fetchWorkflowLookup();
  }

  function handleDecisionForbidden(
    message: string,
    action: "approve" | "reject"
  ) {
    const isSelfApproval =
      action === "approve" &&
      /own execution/i.test(message);
    if (isSelfApproval) {
      setApproveError(message);
      return;
    }
    setApproveTarget(null);
    setApproveError(null);
    setRejectTarget(null);
    setRejectError(null);
    setDecidingId(null);
    if (!roleReverifyTriggeredRef.current && !loadingRole) {
      roleReverifyTriggeredRef.current = true;
      setPermissionNotice(
        `${message} Re-verifying your workspace permissions.`
      );
      retryRoleVerification();
    } else {
      setPermissionNotice(message);
    }
  }

  function openApproveDialog(execution: AutomationExecutionResponse) {
    if (!canReview) return;
    if (
      execution.requested_by !== null &&
      execution.requested_by === user.id
    ) {
      return;
    }
    setApproveError(null);
    setApproveTarget(execution);
  }

  function openRejectDialog(execution: AutomationExecutionResponse) {
    if (!canReview) return;
    setRejectError(null);
    setRejectTarget(execution);
  }

  async function handleConfirmApprove() {
    if (!approveTarget || !canReview || decidingId) return;
    if (
      approveTarget.requested_by !== null &&
      approveTarget.requested_by === user.id
    ) {
      return;
    }

    const reqOrgId = organizationId;
    const reqExecutionId = approveTarget.id;
    const reqSeq = ++mutationSeqRef.current;

    const isStillCurrent = () =>
      mutationSeqRef.current === reqSeq &&
      orgIdRef.current === reqOrgId &&
      approveTargetIdRef.current === reqExecutionId;

    setApproveError(null);
    setNotice(null);
    setConflictNotice(null);
    setPermissionNotice(null);
    setDecidingId(reqExecutionId);

    try {
      const updated = await backendApi<AutomationExecutionResponse>(
        `/automations/executions/${reqExecutionId}/approve`,
        { method: "POST", organizationId: reqOrgId }
      );
      if (!isStillCurrent() || !canReviewRef.current) return;
      if (
        updated.requested_by !== null &&
        updated.requested_by === currentUserIdRef.current
      ) {
        return;
      }
      roleReverifyTriggeredRef.current = false;
      setApproveTarget(null);
      setReviewExecution((prev) => (prev?.id === updated.id ? updated : prev));
      setNotice(
        "Execution approved and moved to pending. The approval audit log has been recorded."
      );
      refreshAfterDecision(true);
    } catch (err) {
      if (!isStillCurrent()) return;
      if (err instanceof ApiError && err.status === 409) {
        setApproveTarget(null);
        setApproveError(null);
        setConflictNotice(
          "This execution was already decided by another reviewer. Refreshing the queue."
        );
        refreshAfterDecision(true);
      } else if (err instanceof ApiError && err.status === 403) {
        handleDecisionForbidden(err.message, "approve");
      } else {
        setApproveError(
          err instanceof ApiError
            ? err.message
            : "Unable to approve this execution right now."
        );
      }
    } finally {
      if (isStillCurrent()) {
        setDecidingId(null);
      }
    }
  }

  async function handleConfirmReject(reason: string) {
    if (!rejectTarget || !canReview || decidingId) return;

    const reqOrgId = organizationId;
    const reqExecutionId = rejectTarget.id;
    const reqSeq = ++mutationSeqRef.current;

    const isStillCurrent = () =>
      mutationSeqRef.current === reqSeq &&
      orgIdRef.current === reqOrgId &&
      rejectTargetIdRef.current === reqExecutionId;

    setRejectError(null);
    setNotice(null);
    setConflictNotice(null);
    setPermissionNotice(null);
    setDecidingId(reqExecutionId);

    try {
      const updated = await backendApi<AutomationExecutionResponse>(
        `/automations/executions/${reqExecutionId}/reject`,
        {
          method: "POST",
          organizationId: reqOrgId,
          body: { reason },
        }
      );
      if (!isStillCurrent() || !canReviewRef.current) return;
      roleReverifyTriggeredRef.current = false;
      setRejectTarget(null);
      setReviewExecution((prev) => (prev?.id === updated.id ? updated : prev));
      setNotice(
        "Execution rejected and cancelled. Your reason has been recorded in the audit log."
      );
      refreshAfterDecision(true);
    } catch (err) {
      if (!isStillCurrent()) return;
      if (err instanceof ApiError && err.status === 409) {
        setRejectTarget(null);
        setRejectError(null);
        setConflictNotice(
          "This execution was already decided by another reviewer. Refreshing the queue."
        );
        refreshAfterDecision(true);
      } else if (err instanceof ApiError && err.status === 403) {
        handleDecisionForbidden(err.message, "reject");
      } else {
        setRejectError(
          err instanceof ApiError
            ? err.message
            : "Unable to reject this execution right now."
        );
      }
    } finally {
      if (isStillCurrent()) {
        setDecidingId(null);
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
        message={`${roleError} Approval controls are unavailable until your role is verified.`}
        onRetry={retryRoleVerification}
      />
    );
  }

  if (!roleReady) {
    return <LoadingBlock label="Preparing approvals workspace..." />;
  }

  return (
    <div className="space-y-5">
      {/* Header Summary Strip */}
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex flex-wrap items-center gap-2.5">
          {pendingCount !== null ? (
            <Badge
              variant={pendingCount > 0 ? "orange" : "sage"}
              className="text-xs font-medium tabular-nums"
            >
              {pendingCount > 0 ? (
                <ShieldCheck className="h-3.5 w-3.5" />
              ) : (
                <CheckCircle2 className="h-3.5 w-3.5" />
              )}
              {pendingCount} awaiting approval
            </Badge>
          ) : (
            <Badge variant="default" className="text-xs font-medium">
              {loadingCount ? "Checking count..." : "Count unavailable"}
            </Badge>
          )}
          <span className="text-xs text-ink-muted">
            {canReview
              ? "You can review eligible requests (self-approval is blocked)."
              : "Read-only view for your current role."}
          </span>
        </div>

        <Button
          type="button"
          variant="outline"
          size="sm"
          disabled={loadingExecutions || loadingCount}
          onClick={handleRefreshAll}
          className="h-9 w-full sm:w-auto"
        >
          <RefreshCw
            className={`h-3.5 w-3.5 ${
              loadingExecutions || loadingCount ? "animate-spin" : ""
            }`}
          />
          Refresh queue
        </Button>
      </div>

      {/* Honest Operational Notice */}
      <div className="flex items-start gap-2.5 rounded-xl border border-ivory-300 bg-ivory-50/80 px-4 py-3 text-xs leading-relaxed text-ink-secondary">
        <Info className="mt-0.5 h-4 w-4 shrink-0 text-navy-700" />
        <p>
          Approving an execution moves its status to{" "}
          <code className="rounded bg-ivory-100 px-1 py-0.5">pending</code>{" "}
          so the background execution runner can pick it up and run it. Check{" "}
          <strong className="font-medium text-navy-900">
            Automations → Executions
          </strong>{" "}
          for live runner readiness, execution logs, and retry status. Outbound
          SMTP notifications stay disabled by default (
          <code className="rounded bg-ivory-100 px-1 py-0.5">
            AUTOMATION_NOTIFICATIONS_ENABLED=false
          </code>
          ), and this approvals queue covers automation executions only.
        </p>
      </div>

      {/* Feedback Banners */}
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

      {conflictNotice && (
        <div
          role="alert"
          className="flex items-center justify-between gap-3 rounded-xl border border-accent-orange-border bg-accent-orange-soft/70 px-4 py-3 text-xs font-medium text-navy-900"
        >
          <span>{conflictNotice}</span>
          <button
            type="button"
            onClick={() => setConflictNotice(null)}
            className="text-xs font-medium text-ink-muted hover:text-navy-900 cursor-pointer"
          >
            Dismiss
          </button>
        </div>
      )}

      {permissionNotice && (
        <div
          role="alert"
          className="flex items-center justify-between gap-3 rounded-xl border border-status-crimson/25 bg-status-crimson-soft px-4 py-3 text-xs font-medium text-status-crimson"
        >
          <span className="[overflow-wrap:anywhere]">{permissionNotice}</span>
          <button
            type="button"
            onClick={() => setPermissionNotice(null)}
            className="shrink-0 text-xs font-medium text-ink-muted hover:text-navy-900 cursor-pointer"
          >
            Dismiss
          </button>
        </div>
      )}

      {/* Tab Bar */}
      <div
        role="tablist"
        aria-label="Approvals sections"
        className="flex w-full gap-1 rounded-xl border border-ivory-200 bg-ivory-100 p-1 sm:inline-flex sm:w-auto"
      >
        <button
          type="button"
          role="tab"
          aria-selected={activeTab === "review"}
          onClick={() =>
            updateUrl({
              tab: "review",
              status: null,
              page: null,
            })
          }
          className={cn(
            "inline-flex flex-1 items-center justify-center gap-2 rounded-lg px-4 py-2 text-xs font-semibold whitespace-nowrap transition-colors cursor-pointer sm:flex-none",
            activeTab === "review"
              ? "bg-white text-navy-900 shadow-sm"
              : "text-ink-secondary hover:text-navy-900"
          )}
        >
          <ShieldCheck className="h-3.5 w-3.5" />
          Needs Review
          {pendingCount !== null && pendingCount > 0 && (
            <span className="rounded-full bg-accent-orange-soft px-1.5 py-0.5 text-[10px] font-semibold text-accent-orange tabular-nums">
              {pendingCount}
            </span>
          )}
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={activeTab === "history"}
          onClick={() =>
            updateUrl({
              tab: "history",
              page: null,
            })
          }
          className={cn(
            "inline-flex flex-1 items-center justify-center gap-2 rounded-lg px-4 py-2 text-xs font-semibold whitespace-nowrap transition-colors cursor-pointer sm:flex-none",
            activeTab === "history"
              ? "bg-white text-navy-900 shadow-sm"
              : "text-ink-secondary hover:text-navy-900"
          )}
        >
          <History className="h-3.5 w-3.5" />
          Decision History
        </button>
      </div>

      {/* Queue Section */}
      <ApprovalsQueueSection
        mode={activeTab}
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
        currentUserId={user.id}
        canReview={canReview}
        decidingId={decidingId}
        onWorkflowFilterChange={(workflowId) =>
          updateUrl({ workflow_id: workflowId || null, page: null })
        }
        onStatusFilterChange={(status) =>
          updateUrl({ status: status || null, page: null })
        }
        onClearFilters={() =>
          updateUrl({
            workflow_id: null,
            status: null,
            page: null,
          })
        }
        onPageChange={(nextPage) =>
          updateUrl({ page: nextPage > 1 ? String(nextPage) : null })
        }
        onRefresh={handleRefreshAll}
        onReview={(ex) => setReviewExecution(ex)}
        onApprove={openApproveDialog}
        onReject={openRejectDialog}
        onSwitchToHistory={() => updateUrl({ tab: "history", page: null })}
      />

      {/* Review Drawer */}
      <ReviewExecutionSheet
        open={reviewExecution !== null}
        onOpenChange={(next) => {
          if (!next) setReviewExecution(null);
        }}
        organizationId={organizationId}
        execution={reviewExecution}
        workflowMap={workflowMap}
        memberEmailMap={memberEmailMap}
        currentUserId={user.id}
        canReview={canReview}
        deciding={decidingId !== null}
        refreshSignal={drawerRefreshSignal}
        onApproveClick={openApproveDialog}
        onRejectClick={openRejectDialog}
      />

      {/* Approve Confirmation Dialog */}
      <ConfirmDialog
        open={approveTarget !== null}
        onOpenChange={(next) => {
          if (!next && decidingId === null) {
            setApproveTarget(null);
            setApproveError(null);
          }
        }}
        title="Approve this execution?"
        description="Approving records your decision in the audit log and moves this execution from awaiting approval to pending. It will not run automatically until the background execution runner is enabled."
        confirmLabel="Approve"
        busy={approveTarget !== null && decidingId === approveTarget.id}
        error={approveError}
        onConfirm={handleConfirmApprove}
      />

      {/* Reject Reason Dialog */}
      <RejectExecutionDialog
        open={rejectTarget !== null}
        onOpenChange={(next) => {
          if (!next && decidingId === null) {
            setRejectTarget(null);
            setRejectError(null);
          }
        }}
        busy={rejectTarget !== null && decidingId === rejectTarget.id}
        error={rejectError}
        onConfirm={handleConfirmReject}
      />
    </div>
  );
}
