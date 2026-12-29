"use client";

import * as React from "react";
import Link from "next/link";
import { useParams } from "next/navigation";
import {
  AlertCircle,
  ArrowLeft,
  CheckCircle2,
  ChevronDown,
  Info,
  RefreshCw,
  RotateCcw,
  ShieldAlert,
  XCircle,
} from "lucide-react";
import { CreateOrgCard } from "@/components/app/create-org-card";
import { useSession } from "@/components/app/session-context";
import {
  EmptyBlock,
  ErrorBlock,
  ForbiddenBlock,
  LoadingBlock,
} from "@/components/app/state-blocks";
import {
  ExecutionStatusBadge,
  LogLevelBadge,
  RiskLevelBadge,
} from "@/components/automations/automation-badges";
import { ExecutionActionDialog } from "@/components/automations/execution-action-dialog";
import { RejectExecutionDialog } from "@/components/automations/reject-execution-dialog";
import { ConfirmDialog } from "@/components/crm/crm-badges";
import { CrmPagination } from "@/components/crm/crm-pagination";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { ApiError, backendApi } from "@/lib/api-client";
import {
  cancelAutomationExecution,
  retryAutomationExecution,
} from "@/lib/automations-api";
import {
  canCancelExecution,
  canRetryExecution,
  formatAttemptCount,
  formatAutomationTimestamp,
  formatJsonPretty,
  getManualRetryGuidance,
  shortId,
} from "@/lib/automation-helpers";
import type { TeamMemberListResponse } from "@/types/api";
import type {
  AutomationExecutionLogListResponse,
  AutomationExecutionLogResponse,
  AutomationExecutionResponse,
  AutomationWorkflowResponse,
} from "@/types/automations";

const LOGS_PAGE_SIZE = 20;
const UUID_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export default function ExecutionDetailPage() {
  const params = useParams<{ executionId: string }>();
  const executionId = params.executionId;
  const isValidExecutionId = UUID_PATTERN.test(executionId ?? "");

  const {
    user,
    organizations,
    activeOrg,
    activeRole,
    loadingOrgs,
    loadingRole,
    switchingOrg,
    roleError,
    roleErrorStatus,
    error: orgError,
    errorStatus: orgErrorStatus,
    refreshOrganizations,
    retryRoleVerification,
  } = useSession();

  const organizationId = activeOrg?.id ?? null;

  const roleReady =
    !loadingOrgs &&
    !loadingRole &&
    !switchingOrg &&
    !roleError &&
    activeRole !== null &&
    organizationId !== null;

  const canManage =
    roleReady &&
    (activeRole === "owner" ||
      activeRole === "admin" ||
      activeRole === "manager");

  const [execution, setExecution] =
    React.useState<AutomationExecutionResponse | null>(null);
  const [workflow, setWorkflow] =
    React.useState<AutomationWorkflowResponse | null>(null);
  const [loadingExecution, setLoadingExecution] = React.useState(true);
  const [executionError, setExecutionError] = React.useState<string | null>(
    null
  );
  const [executionErrorStatus, setExecutionErrorStatus] = React.useState<
    number | null
  >(null);

  const [logs, setLogs] = React.useState<AutomationExecutionLogResponse[]>([]);
  const [logsTotal, setLogsTotal] = React.useState(0);
  const [logsPage, setLogsPage] = React.useState(1);
  const [loadingLogs, setLoadingLogs] = React.useState(false);
  const [logsError, setLogsError] = React.useState<string | null>(null);

  const [memberEmailMap, setMemberEmailMap] = React.useState<
    Map<string, string>
  >(() => new Map());

  const [notice, setNotice] = React.useState<string | null>(null);
  const [permissionNotice, setPermissionNotice] = React.useState<string | null>(
    null
  );
  const [approveOpen, setApproveOpen] = React.useState(false);
  const [approveError, setApproveError] = React.useState<string | null>(null);
  const [rejectOpen, setRejectOpen] = React.useState(false);
  const [rejectError, setRejectError] = React.useState<string | null>(null);
  const [cancelOpen, setCancelOpen] = React.useState(false);
  const [cancelError, setCancelError] = React.useState<string | null>(null);
  const [retryOpen, setRetryOpen] = React.useState(false);
  const [retryError, setRetryError] = React.useState<string | null>(null);
  const [deciding, setDeciding] = React.useState(false);

  const exReqIdRef = React.useRef(0);
  const logsReqIdRef = React.useRef(0);
  const wfReqIdRef = React.useRef(0);
  const membersReqIdRef = React.useRef(0);
  const mutationSeqRef = React.useRef(0);
  const exAbortRef = React.useRef<AbortController | null>(null);
  const logsAbortRef = React.useRef<AbortController | null>(null);
  const wfAbortRef = React.useRef<AbortController | null>(null);
  const membersAbortRef = React.useRef<AbortController | null>(null);
  const orgIdRef = React.useRef<string | null>(organizationId);
  const executionIdRef = React.useRef(executionId);
  const canManageRef = React.useRef(canManage);
  const currentUserIdRef = React.useRef(user.id);
  const prevKeyRef = React.useRef<string>("");
  const prevCanManageRef = React.useRef(canManage);
  const roleReverifyTriggeredRef = React.useRef(false);

  orgIdRef.current = organizationId;
  executionIdRef.current = executionId;
  canManageRef.current = canManage;
  currentUserIdRef.current = user.id;

  React.useEffect(() => {
    const key = `${organizationId ?? "none"}:${executionId}`;
    if (prevKeyRef.current !== key) {
      prevKeyRef.current = key;
      exAbortRef.current?.abort();
      logsAbortRef.current?.abort();
      wfAbortRef.current?.abort();
      membersAbortRef.current?.abort();
      exReqIdRef.current += 1;
      logsReqIdRef.current += 1;
      wfReqIdRef.current += 1;
      membersReqIdRef.current += 1;
      mutationSeqRef.current += 1;

      setExecution(null);
      setWorkflow(null);
      setExecutionError(null);
      setExecutionErrorStatus(null);
      setLogs([]);
      setLogsTotal(0);
      setLogsPage(1);
      setLogsError(null);
      setMemberEmailMap(new Map());
      setNotice(null);
      setPermissionNotice(null);
      roleReverifyTriggeredRef.current = false;
      setApproveOpen(false);
      setApproveError(null);
      setRejectOpen(false);
      setRejectError(null);
      setCancelOpen(false);
      setCancelError(null);
      setRetryOpen(false);
      setRetryError(null);
      setDeciding(false);
    }
  }, [organizationId, executionId]);

  React.useEffect(() => {
    const wasCanManage = prevCanManageRef.current;
    prevCanManageRef.current = canManage;
    if (wasCanManage && !canManage) {
      mutationSeqRef.current += 1;
      setApproveOpen(false);
      setApproveError(null);
      setRejectOpen(false);
      setRejectError(null);
      setCancelOpen(false);
      setCancelError(null);
      setRetryOpen(false);
      setRetryError(null);
      setDeciding(false);
    }
  }, [canManage]);

  React.useEffect(() => {
    return () => {
      exAbortRef.current?.abort();
      logsAbortRef.current?.abort();
      wfAbortRef.current?.abort();
      membersAbortRef.current?.abort();
      mutationSeqRef.current += 1;
    };
  }, []);

  const fetchWorkflow = React.useCallback(
    async (workflowId: string) => {
      if (!organizationId) return;
      wfAbortRef.current?.abort();
      const controller = new AbortController();
      wfAbortRef.current = controller;
      const reqId = ++wfReqIdRef.current;
      try {
        const wf = await backendApi<AutomationWorkflowResponse>(
          `/automations/${workflowId}`,
          { organizationId, signal: controller.signal }
        );
        if (controller.signal.aborted || reqId !== wfReqIdRef.current) return;
        setWorkflow(wf);
      } catch {
        // Non-fatal; link still works using execution.workflow_id.
      }
    },
    [organizationId]
  );

  const fetchExecution = React.useCallback(async () => {
    if (!organizationId || !isValidExecutionId) return;
    exAbortRef.current?.abort();
    const controller = new AbortController();
    exAbortRef.current = controller;
    const reqId = ++exReqIdRef.current;

    setLoadingExecution(true);
    setExecutionError(null);
    setExecutionErrorStatus(null);

    try {
      const data = await backendApi<AutomationExecutionResponse>(
        `/automations/executions/${executionId}`,
        { organizationId, signal: controller.signal }
      );
      if (controller.signal.aborted || reqId !== exReqIdRef.current) return;
      setExecution(data);
      void fetchWorkflow(data.workflow_id);
    } catch (err) {
      if (err instanceof DOMException && err.name === "AbortError") return;
      if (reqId !== exReqIdRef.current) return;
      setExecution(null);
      setExecutionErrorStatus(err instanceof ApiError ? err.status : null);
      setExecutionError(
        err instanceof ApiError
          ? err.message
          : "Unable to load this execution right now."
      );
    } finally {
      if (reqId === exReqIdRef.current) {
        setLoadingExecution(false);
      }
    }
  }, [organizationId, executionId, isValidExecutionId, fetchWorkflow]);

  const fetchLogs = React.useCallback(async () => {
    if (!organizationId || !isValidExecutionId) return;
    logsAbortRef.current?.abort();
    const controller = new AbortController();
    logsAbortRef.current = controller;
    const reqId = ++logsReqIdRef.current;

    setLoadingLogs(true);
    setLogsError(null);

    const qs = new URLSearchParams();
    qs.set("skip", String((logsPage - 1) * LOGS_PAGE_SIZE));
    qs.set("limit", String(LOGS_PAGE_SIZE));

    try {
      const res = await backendApi<AutomationExecutionLogListResponse>(
        `/automations/executions/${executionId}/logs?${qs.toString()}`,
        { organizationId, signal: controller.signal }
      );
      if (controller.signal.aborted || reqId !== logsReqIdRef.current) return;
      setLogs(res.items);
      setLogsTotal(res.total);
    } catch (err) {
      if (err instanceof DOMException && err.name === "AbortError") return;
      if (reqId !== logsReqIdRef.current) return;
      setLogs([]);
      setLogsTotal(0);
      setLogsError(
        err instanceof ApiError
          ? err.message
          : "Unable to load execution logs right now."
      );
    } finally {
      if (reqId === logsReqIdRef.current) {
        setLoadingLogs(false);
      }
    }
  }, [organizationId, executionId, isValidExecutionId, logsPage]);

  const fetchMembers = React.useCallback(async () => {
    if (!organizationId) return;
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
      const map = new Map<string, string>();
      for (const m of res.members) map.set(m.user_id, m.email);
      setMemberEmailMap(map);
    } catch {
      // Best-effort member lookup.
    }
  }, [organizationId]);

  React.useEffect(() => {
    if (!roleReady || !isValidExecutionId) return;
    void fetchExecution();
    void fetchMembers();
  }, [roleReady, isValidExecutionId, fetchExecution, fetchMembers]);

  React.useEffect(() => {
    if (!roleReady || !isValidExecutionId) return;
    void fetchLogs();
  }, [roleReady, isValidExecutionId, fetchLogs]);

  function handleDecisionForbidden(
    message: string,
    action: "approve" | "reject" | "cancel" | "retry"
  ) {
    const isSelfApproval = action === "approve" && /own execution/i.test(message);
    if (isSelfApproval) {
      setApproveError(message);
      return;
    }
    setApproveOpen(false);
    setApproveError(null);
    setRejectOpen(false);
    setRejectError(null);
    setCancelOpen(false);
    setCancelError(null);
    setRetryOpen(false);
    setRetryError(null);
    setDeciding(false);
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

  async function handleConfirmApprove() {
    if (!organizationId || !execution || !canManage || deciding) return;
    if (
      execution.requested_by !== null &&
      execution.requested_by === user.id
    ) {
      return;
    }
    const reqOrgId = organizationId;
    const reqExecutionId = execution.id;
    const reqSeq = ++mutationSeqRef.current;

    const isStillCurrent = () =>
      mutationSeqRef.current === reqSeq &&
      orgIdRef.current === reqOrgId &&
      executionIdRef.current === reqExecutionId;

    setApproveError(null);
    setNotice(null);
    setPermissionNotice(null);
    setDeciding(true);
    try {
      const updated = await backendApi<AutomationExecutionResponse>(
        `/automations/executions/${reqExecutionId}/approve`,
        { method: "POST", organizationId: reqOrgId }
      );
      if (!isStillCurrent() || !canManageRef.current) return;
      if (
        updated.requested_by !== null &&
        updated.requested_by === currentUserIdRef.current
      ) {
        return;
      }
      roleReverifyTriggeredRef.current = false;
      setExecution(updated);
      setApproveOpen(false);
      setNotice(
        "Execution approved and moved to pending. The approval audit log has been recorded."
      );
      if (logsPage === 1) {
        void fetchLogs();
      } else {
        setLogsPage(1);
      }
    } catch (err) {
      if (!isStillCurrent()) return;
      if (err instanceof ApiError && err.status === 403) {
        handleDecisionForbidden(err.message, "approve");
      } else {
        setApproveError(
          err instanceof ApiError
            ? err.message
            : "Unable to approve this execution."
        );
      }
    } finally {
      if (isStillCurrent()) {
        setDeciding(false);
      }
    }
  }

  async function handleConfirmReject(reason: string) {
    if (!organizationId || !execution || !canManage || deciding) return;
    const reqOrgId = organizationId;
    const reqExecutionId = execution.id;
    const reqSeq = ++mutationSeqRef.current;

    const isStillCurrent = () =>
      mutationSeqRef.current === reqSeq &&
      orgIdRef.current === reqOrgId &&
      executionIdRef.current === reqExecutionId;

    setRejectError(null);
    setNotice(null);
    setPermissionNotice(null);
    setDeciding(true);
    try {
      const updated = await backendApi<AutomationExecutionResponse>(
        `/automations/executions/${reqExecutionId}/reject`,
        {
          method: "POST",
          organizationId: reqOrgId,
          body: { reason },
        }
      );
      if (!isStillCurrent() || !canManageRef.current) return;
      roleReverifyTriggeredRef.current = false;
      setExecution(updated);
      setRejectOpen(false);
      setNotice(
        "Execution rejected and cancelled. The reason has been recorded in the audit log."
      );
      if (logsPage === 1) {
        void fetchLogs();
      } else {
        setLogsPage(1);
      }
    } catch (err) {
      if (!isStillCurrent()) return;
      if (err instanceof ApiError && err.status === 403) {
        handleDecisionForbidden(err.message, "reject");
      } else {
        setRejectError(
          err instanceof ApiError
            ? err.message
            : "Unable to reject this execution."
        );
      }
    } finally {
      if (isStillCurrent()) {
        setDeciding(false);
      }
    }
  }

  async function handleConfirmCancel(reason: string | null) {
    if (
      !organizationId ||
      !execution ||
      !canManage ||
      deciding ||
      !canCancelExecution(execution)
    ) {
      return;
    }
    const reqOrgId = organizationId;
    const reqExecutionId = execution.id;
    const reqSeq = ++mutationSeqRef.current;

    const isStillCurrent = () =>
      mutationSeqRef.current === reqSeq &&
      orgIdRef.current === reqOrgId &&
      executionIdRef.current === reqExecutionId;

    setCancelError(null);
    setNotice(null);
    setPermissionNotice(null);
    setDeciding(true);
    try {
      const updated = await cancelAutomationExecution(
        reqExecutionId,
        reqOrgId,
        reason
      );
      if (!isStillCurrent() || !canManageRef.current) return;
      roleReverifyTriggeredRef.current = false;
      setExecution(updated);
      setCancelOpen(false);
      setNotice(
        "Execution cancelled. The cancellation has been recorded in the audit log."
      );
      if (logsPage === 1) {
        void fetchLogs();
      } else {
        setLogsPage(1);
      }
    } catch (err) {
      if (!isStillCurrent()) return;
      if (err instanceof ApiError && err.status === 403) {
        handleDecisionForbidden(err.message, "cancel");
      } else if (err instanceof ApiError && err.status === 409) {
        setCancelOpen(false);
        setCancelError(null);
        setPermissionNotice(
          `${err.message} Refreshing execution details to show the latest status.`
        );
        void fetchExecution();
        void fetchLogs();
      } else {
        setCancelError(
          err instanceof ApiError
            ? err.message
            : "Unable to cancel this execution."
        );
      }
    } finally {
      if (isStillCurrent()) {
        setDeciding(false);
      }
    }
  }

  async function handleConfirmRetry(reason: string | null) {
    if (
      !organizationId ||
      !execution ||
      !canManage ||
      deciding ||
      !canRetryExecution(execution)
    ) {
      return;
    }
    const reqOrgId = organizationId;
    const reqExecutionId = execution.id;
    const reqSeq = ++mutationSeqRef.current;

    const isStillCurrent = () =>
      mutationSeqRef.current === reqSeq &&
      orgIdRef.current === reqOrgId &&
      executionIdRef.current === reqExecutionId;

    setRetryError(null);
    setNotice(null);
    setPermissionNotice(null);
    setDeciding(true);
    try {
      const updated = await retryAutomationExecution(
        reqExecutionId,
        reqOrgId,
        reason
      );
      if (!isStillCurrent() || !canManageRef.current) return;
      roleReverifyTriggeredRef.current = false;
      setExecution(updated);
      setRetryOpen(false);
      setNotice(
        updated.status === "awaiting_approval"
          ? "Execution queued for manual retry with attempts reset. Previous approval was cleared—it is now awaiting approval before it can run."
          : "Execution queued for manual retry with attempts reset. It is now pending for the next runner cycle."
      );
      if (logsPage === 1) {
        void fetchLogs();
      } else {
        setLogsPage(1);
      }
    } catch (err) {
      if (!isStillCurrent()) return;
      if (err instanceof ApiError && err.status === 403) {
        handleDecisionForbidden(err.message, "retry");
      } else if (err instanceof ApiError && err.status === 409) {
        setRetryOpen(false);
        setRetryError(null);
        setPermissionNotice(
          `${err.message} Refreshing execution details to show the latest status.`
        );
        void fetchExecution();
        void fetchLogs();
      } else {
        setRetryError(
          err instanceof ApiError
            ? err.message
            : "Unable to retry this execution."
        );
      }
    } finally {
      if (isStillCurrent()) {
        setDeciding(false);
      }
    }
  }

  function resolveUserLabel(userId: string | null): string {
    if (!userId) return "Scheduler / Event";
    return memberEmailMap.get(userId) ?? shortId(userId);
  }

  if (loadingOrgs || loadingRole || switchingOrg) {
    return <LoadingBlock label="Verifying workspace permissions..." />;
  }

  if (orgError) {
    return orgErrorStatus === 403 ? (
      <ForbiddenBlock message={orgError} />
    ) : (
      <ErrorBlock
        title="Could not load organizations"
        message={orgError}
        onRetry={() => void refreshOrganizations()}
      />
    );
  }

  if (organizations.length === 0) {
    return <CreateOrgCard />;
  }

  if (roleError) {
    return (
      <ErrorBlock
        title={
          roleErrorStatus === 403
            ? "Workspace access denied"
            : "Could not verify your permissions"
        }
        message={`${roleError} Execution controls are unavailable until your role is verified.`}
        onRetry={retryRoleVerification}
      />
    );
  }

  const awaitingApproval =
    execution !== null &&
    execution.status === "awaiting_approval" &&
    execution.requires_approval;

  const isSelfRequester =
    execution !== null &&
    execution.requested_by !== null &&
    execution.requested_by === user.id;

  const canShowCancel = canManage && canCancelExecution(execution);
  const canShowRetry = canManage && canRetryExecution(execution);

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <Link
          href="/app/automations?tab=executions"
          className="inline-flex items-center gap-1.5 text-xs font-medium text-ink-muted hover:text-navy-900"
        >
          <ArrowLeft className="h-3.5 w-3.5" />
          Back to Executions
        </Link>
        {isValidExecutionId && (
          <Button
            type="button"
            variant="outline"
            size="sm"
            disabled={loadingExecution || loadingLogs}
            onClick={() => {
              roleReverifyTriggeredRef.current = false;
              void fetchExecution();
              void fetchLogs();
            }}
            className="h-9"
          >
            <RefreshCw
              className={`h-3.5 w-3.5 ${
                loadingExecution || loadingLogs ? "animate-spin" : ""
              }`}
            />
            Refresh
          </Button>
        )}
      </div>

      {!isValidExecutionId ? (
        <ErrorBlock
          title="Execution not found"
          message="The execution ID in this address is invalid."
        />
      ) : loadingExecution && !execution ? (
        <LoadingBlock label="Loading execution details..." />
      ) : executionError ? (
        executionErrorStatus === 403 ? (
          <ForbiddenBlock message={executionError} />
        ) : (
          <ErrorBlock
            title={
              executionErrorStatus === 404
                ? "Execution not found"
                : "Could not load execution"
            }
            message={executionError}
            onRetry={
              executionErrorStatus === 404
                ? undefined
                : () => void fetchExecution()
            }
          />
        )
      ) : execution && organizationId ? (
        <>
          {/* Header */}
          <div className="space-y-2">
            <div className="flex flex-wrap items-center gap-2">
              <ExecutionStatusBadge status={execution.status} />
              <RiskLevelBadge riskLevel={execution.risk_level} />
              {execution.requires_approval && (
                <Badge variant="default" className="text-[11px] font-medium">
                  <ShieldAlert className="h-3 w-3 text-accent-orange" />
                  Approval required
                </Badge>
              )}
            </div>
            <h1 className="break-words text-2xl font-semibold tracking-tight text-navy-900 sm:text-[28px]">
              {workflow ? workflow.name : `Execution ${shortId(execution.id)}`}
            </h1>
            <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-ink-muted">
              <span className="font-mono [overflow-wrap:anywhere]">
                ID: {execution.id}
              </span>
              <Link
                href={`/app/automations/${execution.workflow_id}`}
                className="font-medium text-navy-900 hover:text-accent-orange"
              >
                Open workflow details
              </Link>
            </div>
          </div>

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

          {/* Error Message Banner */}
          {execution.error_message && (
            <div
              role="alert"
              className="flex items-start gap-3 rounded-xl border border-status-crimson/25 bg-status-crimson-soft p-4"
            >
              <AlertCircle className="mt-0.5 h-5 w-5 shrink-0 text-status-crimson" />
              <div className="min-w-0">
                <p className="text-sm font-semibold text-navy-900">
                  Execution error
                </p>
                <p className="mt-1 text-xs leading-relaxed text-status-crimson [overflow-wrap:anywhere]">
                  {execution.error_message}
                </p>
              </div>
            </div>
          )}

          {/* Approval Control Panel */}
          {awaitingApproval && (
            <section className="space-y-4 rounded-xl border border-accent-orange-border bg-accent-orange-soft/55 p-4 sm:p-5">
              <div className="flex items-start gap-3">
                <ShieldAlert className="mt-0.5 h-5 w-5 shrink-0 text-accent-orange" />
                <div className="min-w-0 space-y-1">
                  <h2 className="text-sm font-semibold text-navy-900">
                    Human approval required
                  </h2>
                  <p className="text-xs leading-relaxed text-ink-secondary">
                    This execution is classified as{" "}
                    <strong className="font-medium text-navy-900">
                      {execution.risk_level} risk
                    </strong>{" "}
                    by server-side action policy. It cannot proceed until reviewed by an authorized workspace member.
                  </p>
                </div>
              </div>

              {canManage ? (
                <div className="space-y-3">
                  {isSelfRequester && (
                    <div className="flex items-start gap-2 rounded-lg border border-ivory-300 bg-white p-3 text-xs text-ink-secondary">
                      <Info className="mt-0.5 h-4 w-4 shrink-0 text-navy-700" />
                      <span>
                        You cannot approve an execution you requested. Another owner, admin, or manager must approve it. You may still reject it to cancel the request.
                      </span>
                    </div>
                  )}

                  <div className="flex flex-col gap-2 sm:flex-row">
                    <Button
                      type="button"
                      disabled={isSelfRequester || deciding}
                      onClick={() => {
                        if (!canManage || isSelfRequester) return;
                        setApproveError(null);
                        setApproveOpen(true);
                      }}
                      className="h-10 w-full sm:w-auto"
                    >
                      <CheckCircle2 className="h-4 w-4" />
                      Approve execution
                    </Button>
                    <Button
                      type="button"
                      variant="outline"
                      disabled={deciding}
                      onClick={() => {
                        if (!canManage) return;
                        setRejectError(null);
                        setRejectOpen(true);
                      }}
                      className="h-10 w-full border-status-crimson/35 text-status-crimson hover:bg-status-crimson-soft sm:w-auto"
                    >
                      <XCircle className="h-4 w-4" />
                      Reject & cancel
                    </Button>
                  </div>
                </div>
              ) : (
                <p className="rounded-lg border border-ivory-200 bg-white px-3 py-2 text-xs text-ink-secondary">
                  Awaiting review by a workspace owner, admin, or manager. Your current role has read-only access.
                </p>
              )}
            </section>
          )}

          {/* Pending Runner Transparency Note */}
          {execution.status === "pending" && (
            <div className="flex items-start gap-2.5 rounded-xl border border-ivory-300 bg-ivory-50/80 px-4 py-3 text-xs leading-relaxed text-ink-secondary">
              <Info className="mt-0.5 h-4 w-4 shrink-0 text-navy-700" />
              <p>
                {execution.next_retry_at ? (
                  <>
                    This execution is waiting for its scheduled retry at{" "}
                    <strong className="font-medium text-navy-900 tabular-nums">
                      {formatAutomationTimestamp(execution.next_retry_at)}
                    </strong>
                    . The background runner will claim it on the next cycle after that time.
                  </>
                ) : (
                  <>
                    This execution is queued in{" "}
                    <code className="rounded bg-ivory-100 px-1 py-0.5">
                      pending
                    </code>{" "}
                    status and is eligible for the background execution runner on its next cycle.
                  </>
                )}
              </p>
            </div>
          )}

          {/* Administrative Controls (Cancel / Manual Retry) */}
          {(canShowCancel || canShowRetry) && (
            <section
              aria-label="Execution controls"
              className="flex flex-col gap-3 rounded-xl border border-ivory-200 bg-white p-4 sm:flex-row sm:items-center sm:justify-between sm:p-5"
            >
              <div className="min-w-0">
                <h2 className="text-sm font-semibold text-navy-900">
                  Administrative Controls
                </h2>
                <p className="mt-0.5 text-xs text-ink-secondary">
                  {canShowRetry
                    ? execution.requires_approval
                      ? "Manually retry this failed execution. Previous approval will be cleared and re-approval will be required."
                      : "Manually retry this failed execution to reset attempts and return it to pending."
                    : "Cancel this unstarted execution to prevent it from running."}
                </p>
              </div>
              <div className="flex flex-col gap-2 sm:shrink-0 sm:flex-row">
                {canShowCancel && (
                  <Button
                    type="button"
                    variant="outline"
                    disabled={deciding}
                    onClick={() => {
                      if (!canManage || !canCancelExecution(execution)) return;
                      setCancelError(null);
                      setCancelOpen(true);
                    }}
                    className="h-10 w-full border-status-crimson/35 text-status-crimson hover:bg-status-crimson-soft sm:w-auto"
                  >
                    <XCircle className="h-4 w-4" />
                    Cancel execution
                  </Button>
                )}
                {canShowRetry && (
                  <Button
                    type="button"
                    variant="outline"
                    disabled={deciding}
                    onClick={() => {
                      if (!canManage || !canRetryExecution(execution)) return;
                      setRetryError(null);
                      setRetryOpen(true);
                    }}
                    className="h-10 w-full sm:w-auto"
                  >
                    <RotateCcw className="h-4 w-4" />
                    Retry execution
                  </Button>
                )}
              </div>
            </section>
          )}

          {/* Metadata Grid */}
          <section className="rounded-xl border border-ivory-200 bg-white p-4 sm:p-5">
            <h2 className="mb-3 text-sm font-semibold text-navy-900">
              Execution Lifecycle
            </h2>
            <dl className="grid grid-cols-1 gap-4 text-sm sm:grid-cols-2 lg:grid-cols-3">
              <div>
                <dt className="text-xs text-ink-muted">Requested by</dt>
                <dd className="mt-1 text-xs font-medium text-navy-900 [overflow-wrap:anywhere]">
                  {resolveUserLabel(execution.requested_by)}
                </dd>
              </div>
              <div>
                <dt className="text-xs text-ink-muted">Created</dt>
                <dd className="mt-1 text-xs font-medium text-navy-900 tabular-nums">
                  {formatAutomationTimestamp(execution.created_at)}
                </dd>
              </div>
              <div>
                <dt className="text-xs text-ink-muted">Trigger event ID</dt>
                <dd className="mt-1 font-mono text-[11px] text-navy-900 [overflow-wrap:anywhere]">
                  {execution.trigger_event_id ?? "—"}
                </dd>
              </div>
              <div>
                <dt className="text-xs text-ink-muted">Approved by</dt>
                <dd className="mt-1 text-xs font-medium text-navy-900 [overflow-wrap:anywhere]">
                  {execution.approved_by
                    ? resolveUserLabel(execution.approved_by)
                    : "—"}
                </dd>
              </div>
              <div>
                <dt className="text-xs text-ink-muted">Approved at</dt>
                <dd className="mt-1 text-xs font-medium text-navy-900 tabular-nums">
                  {formatAutomationTimestamp(execution.approved_at)}
                </dd>
              </div>
              <div>
                <dt className="text-xs text-ink-muted">Started at</dt>
                <dd className="mt-1 text-xs font-medium text-navy-900 tabular-nums">
                  {formatAutomationTimestamp(execution.started_at)}
                </dd>
              </div>
              <div>
                <dt className="text-xs text-ink-muted">Completed / cancelled at</dt>
                <dd className="mt-1 text-xs font-medium text-navy-900 tabular-nums">
                  {formatAutomationTimestamp(execution.completed_at)}
                </dd>
              </div>
              <div>
                <dt className="text-xs text-ink-muted">Attempts</dt>
                <dd className="mt-1 text-xs font-medium text-navy-900 tabular-nums">
                  {formatAttemptCount(
                    execution.attempt_count,
                    execution.max_attempts
                  )}
                </dd>
              </div>
              <div>
                <dt className="text-xs text-ink-muted">Next retry at</dt>
                <dd className="mt-1 text-xs font-medium text-navy-900 tabular-nums">
                  {formatAutomationTimestamp(execution.next_retry_at)}
                </dd>
              </div>
              <div>
                <dt className="text-xs text-ink-muted">Last updated</dt>
                <dd className="mt-1 text-xs font-medium text-navy-900 tabular-nums">
                  {formatAutomationTimestamp(execution.updated_at)}
                </dd>
              </div>
            </dl>
          </section>

          {/* Input & Output JSON */}
          <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
            <section className="space-y-2 rounded-xl border border-ivory-200 bg-white p-4 sm:p-5">
              <h2 className="text-sm font-semibold text-navy-900">
                Input Data
              </h2>
              <pre className="max-h-72 overflow-auto rounded-lg border border-ivory-200 bg-ivory-50 p-3 font-mono text-xs text-navy-900">
                {formatJsonPretty(execution.input_data)}
              </pre>
            </section>

            <section className="space-y-2 rounded-xl border border-ivory-200 bg-white p-4 sm:p-5">
              <h2 className="text-sm font-semibold text-navy-900">
                Output Data
              </h2>
              {execution.output_data ? (
                <pre className="max-h-72 overflow-auto rounded-lg border border-ivory-200 bg-ivory-50 p-3 font-mono text-xs text-navy-900">
                  {formatJsonPretty(execution.output_data)}
                </pre>
              ) : (
                <div className="flex min-h-[120px] items-center justify-center rounded-lg border border-dashed border-ivory-300 bg-ivory-50/60 p-4 text-xs text-ink-muted">
                  No output recorded yet.
                </div>
              )}
            </section>
          </div>

          {/* Execution Logs */}
          <section className="space-y-4 rounded-xl border border-ivory-200 bg-white p-4 sm:p-5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h2 className="text-sm font-semibold text-navy-900">
                  Execution Logs
                </h2>
                <p className="text-xs text-ink-muted">
                  Audit entries and step messages (newest first).
                </p>
              </div>
              <Button
                type="button"
                variant="outline"
                size="sm"
                disabled={loadingLogs}
                onClick={() => void fetchLogs()}
                className="h-9"
              >
                <RefreshCw
                  className={`h-3.5 w-3.5 ${loadingLogs ? "animate-spin" : ""}`}
                />
                Refresh logs
              </Button>
            </div>

            {loadingLogs && logs.length === 0 ? (
              <LoadingBlock label="Loading execution logs..." />
            ) : logsError ? (
              <ErrorBlock
                title="Could not load logs"
                message={logsError}
                onRetry={() => void fetchLogs()}
              />
            ) : logs.length === 0 ? (
              <EmptyBlock
                title="No log entries recorded yet"
                description="Approval, rejection, and step diagnostic entries appear here as events occur."
              />
            ) : (
              <div className="space-y-3">
                {logs.map((log) => {
                  const hasDetails =
                    log.details &&
                    typeof log.details === "object" &&
                    Object.keys(log.details).length > 0;

                  return (
                    <article
                      key={log.id}
                      className="space-y-2 rounded-xl border border-ivory-200 bg-ivory-50/40 p-3.5 sm:p-4"
                    >
                      <div className="flex flex-col gap-1.5 sm:flex-row sm:items-center sm:justify-between">
                        <div className="flex flex-wrap items-center gap-2">
                          <LogLevelBadge level={log.log_level} />
                          <span className="font-mono text-xs font-medium text-navy-900 [overflow-wrap:anywhere]">
                            {log.step_name}
                          </span>
                        </div>
                        <span className="text-[11px] text-ink-muted tabular-nums">
                          {formatAutomationTimestamp(log.created_at)}
                        </span>
                      </div>

                      <p className="text-xs leading-relaxed text-ink-secondary [overflow-wrap:anywhere]">
                        {log.message}
                      </p>

                      {hasDetails && (
                        <details className="group rounded-lg border border-ivory-200 bg-white">
                          <summary className="flex cursor-pointer list-none items-center justify-between px-3 py-2 text-[11px] font-medium text-ink-secondary hover:text-navy-900">
                            <span>View details (JSON)</span>
                            <ChevronDown className="h-3.5 w-3.5 transition-transform group-open:rotate-180" />
                          </summary>
                          <pre className="max-h-56 overflow-auto border-t border-ivory-200 bg-ivory-50 p-3 font-mono text-xs text-navy-900">
                            {formatJsonPretty(log.details)}
                          </pre>
                        </details>
                      )}
                    </article>
                  );
                })}

                <CrmPagination
                  total={logsTotal}
                  page={logsPage}
                  pageSize={LOGS_PAGE_SIZE}
                  label="log entries"
                  disabled={loadingLogs}
                  onPageChange={setLogsPage}
                />
              </div>
            )}
          </section>

          <ConfirmDialog
            open={approveOpen}
            onOpenChange={(next) => {
              if (!next) {
                setApproveOpen(false);
                setApproveError(null);
              }
            }}
            title="Approve this execution?"
            description="Approving records your decision in the audit log and moves this execution from awaiting approval to pending."
            confirmLabel="Approve"
            busy={deciding}
            error={approveError}
            onConfirm={handleConfirmApprove}
          />

          <RejectExecutionDialog
            open={rejectOpen}
            onOpenChange={(next) => {
              if (!next) {
                setRejectOpen(false);
                setRejectError(null);
              }
            }}
            busy={deciding}
            error={rejectError}
            onConfirm={handleConfirmReject}
          />

          <ExecutionActionDialog
            open={cancelOpen}
            onOpenChange={(next) => {
              if (!next) {
                setCancelOpen(false);
                setCancelError(null);
              }
            }}
            title="Cancel this execution?"
            description="Cancelling prevents this execution from proceeding and records your decision in the audit log."
            reasonLabel="Cancellation reason"
            reasonPlaceholder="Optional note explaining why this execution is being cancelled"
            confirmLabel="Cancel execution"
            confirmBusyLabel="Cancelling..."
            confirmVariant="destructive"
            busy={deciding}
            error={cancelError}
            onConfirm={handleConfirmCancel}
          />

          <ExecutionActionDialog
            open={retryOpen}
            onOpenChange={(next) => {
              if (!next) {
                setRetryOpen(false);
                setRetryError(null);
              }
            }}
            title="Retry this failed execution?"
            description="This reuses the existing execution record with its original workflow configuration snapshot and starts a fresh retry cycle."
            guidance={getManualRetryGuidance(execution)}
            guidanceTone={execution.requires_approval ? "warning" : "info"}
            reasonLabel="Retry reason"
            reasonPlaceholder="Optional note explaining why this execution is being retried"
            confirmLabel="Retry execution"
            confirmBusyLabel="Retrying..."
            busy={deciding}
            error={retryError}
            onConfirm={handleConfirmRetry}
          />
        </>
      ) : null}
    </div>
  );
}
