"use client";

import * as React from "react";
import Link from "next/link";
import { useParams } from "next/navigation";
import {
  ArrowLeft,
  Edit3,
  Info,
  Play,
  Power,
  PowerOff,
  RefreshCw,
  ShieldAlert,
} from "lucide-react";
import { CreateOrgCard } from "@/components/app/create-org-card";
import { useSession } from "@/components/app/session-context";
import {
  EmptyBlock,
  ErrorBlock,
  ForbiddenBlock,
  LoadingBlock,
  PageHeaderSkeleton,
  PanelSkeleton,
  TableSkeleton,
} from "@/components/app/state-blocks";
import {
  ActionPolicySummary,
  ExecutionStatusBadge,
  RiskLevelBadge,
  TriggerTypeBadge,
  WorkflowActiveBadge,
} from "@/components/automations/automation-badges";
import { RunWorkflowSheet } from "@/components/automations/run-workflow-sheet";
import { WorkflowFormSheet } from "@/components/automations/workflow-form-sheet";
import { ConfirmDialog } from "@/components/crm/crm-badges";
import { CrmPagination } from "@/components/crm/crm-pagination";
import { Badge } from "@/components/ui/badge";
import { Breadcrumbs } from "@/components/ui/breadcrumbs";
import { Button } from "@/components/ui/button";
import { JsonViewer } from "@/components/ui/json-viewer";
import { ApiError, backendApi } from "@/lib/api-client";
import {
  EXECUTION_STATUS_LABELS,
  formatAutomationTimestamp,
  formatTriggerSummary,
  shortId,
} from "@/lib/automation-helpers";
import type { TeamMemberListResponse } from "@/types/api";
import {
  AUTOMATION_EXECUTION_STATUSES,
  type AutomationExecutionListResponse,
  type AutomationExecutionResponse,
  type AutomationExecutionStatus,
  type AutomationWorkflowResponse,
} from "@/types/automations";

const PAGE_SIZE = 15;
const UUID_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export default function WorkflowDetailPage() {
  const params = useParams<{ workflowId: string }>();
  const workflowId = params.workflowId;
  const isValidWorkflowId = UUID_PATTERN.test(workflowId ?? "");

  const {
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

  const [workflow, setWorkflow] =
    React.useState<AutomationWorkflowResponse | null>(null);
  const [loadingWorkflow, setLoadingWorkflow] = React.useState(true);
  const [workflowError, setWorkflowError] = React.useState<string | null>(null);
  const [workflowErrorStatus, setWorkflowErrorStatus] = React.useState<
    number | null
  >(null);

  const [executions, setExecutions] = React.useState<
    AutomationExecutionResponse[]
  >([]);
  const [executionsTotal, setExecutionsTotal] = React.useState(0);
  const [executionsPage, setExecutionsPage] = React.useState(1);
  const [statusFilter, setStatusFilter] = React.useState<
    AutomationExecutionStatus | ""
  >("");
  const [loadingExecutions, setLoadingExecutions] = React.useState(false);
  const [executionsError, setExecutionsError] = React.useState<string | null>(
    null
  );
  const [memberEmailMap, setMemberEmailMap] = React.useState<
    Map<string, string>
  >(() => new Map());

  const [notice, setNotice] = React.useState<string | null>(null);
  const [actionError, setActionError] = React.useState<string | null>(null);
  const [editOpen, setEditOpen] = React.useState(false);
  const [runOpen, setRunOpen] = React.useState(false);
  const [confirmDeactivate, setConfirmDeactivate] = React.useState(false);
  const [deactivateError, setDeactivateError] = React.useState<string | null>(
    null
  );
  const [toggling, setToggling] = React.useState(false);

  const wfReqIdRef = React.useRef(0);
  const exReqIdRef = React.useRef(0);
  const membersReqIdRef = React.useRef(0);
  const mutationSeqRef = React.useRef(0);
  const wfAbortRef = React.useRef<AbortController | null>(null);
  const exAbortRef = React.useRef<AbortController | null>(null);
  const membersAbortRef = React.useRef<AbortController | null>(null);
  const orgIdRef = React.useRef<string | null>(organizationId);
  const workflowIdRef = React.useRef(workflowId);
  const canManageRef = React.useRef(canManage);
  const prevKeyRef = React.useRef<string>("");
  const prevCanManageRef = React.useRef(canManage);

  React.useEffect(() => {
    orgIdRef.current = organizationId;
    workflowIdRef.current = workflowId;
    canManageRef.current = canManage;
  });

  React.useEffect(() => {
    const key = `${organizationId ?? "none"}:${workflowId}`;
    if (prevKeyRef.current !== key) {
      prevKeyRef.current = key;
      wfAbortRef.current?.abort();
      exAbortRef.current?.abort();
      membersAbortRef.current?.abort();
      wfReqIdRef.current += 1;
      exReqIdRef.current += 1;
      membersReqIdRef.current += 1;
      mutationSeqRef.current += 1;

      setWorkflow(null);
      setWorkflowError(null);
      setWorkflowErrorStatus(null);
      setExecutions([]);
      setExecutionsTotal(0);
      setExecutionsPage(1);
      setStatusFilter("");
      setExecutionsError(null);
      setMemberEmailMap(new Map());
      setNotice(null);
      setActionError(null);
      setEditOpen(false);
      setRunOpen(false);
      setConfirmDeactivate(false);
      setDeactivateError(null);
      setToggling(false);
    }
  }, [organizationId, workflowId]);

  React.useEffect(() => {
    const wasCanManage = prevCanManageRef.current;
    prevCanManageRef.current = canManage;
    if (wasCanManage && !canManage) {
      mutationSeqRef.current += 1;
      setEditOpen(false);
      setRunOpen(false);
      setConfirmDeactivate(false);
      setDeactivateError(null);
    }
  }, [canManage]);

  React.useEffect(() => {
    return () => {
      wfAbortRef.current?.abort();
      exAbortRef.current?.abort();
      membersAbortRef.current?.abort();
      mutationSeqRef.current += 1;
    };
  }, []);

  const fetchWorkflow = React.useCallback(async () => {
    if (!organizationId || !isValidWorkflowId) return;
    wfAbortRef.current?.abort();
    const controller = new AbortController();
    wfAbortRef.current = controller;
    const reqId = ++wfReqIdRef.current;

    setLoadingWorkflow(true);
    setWorkflowError(null);
    setWorkflowErrorStatus(null);

    try {
      const data = await backendApi<AutomationWorkflowResponse>(
        `/automations/${workflowId}`,
        { organizationId, signal: controller.signal }
      );
      if (controller.signal.aborted || reqId !== wfReqIdRef.current) return;
      setWorkflow(data);
    } catch (err) {
      if (err instanceof DOMException && err.name === "AbortError") return;
      if (reqId !== wfReqIdRef.current) return;
      setWorkflow(null);
      setWorkflowErrorStatus(err instanceof ApiError ? err.status : null);
      setWorkflowError(
        err instanceof ApiError
          ? err.message
          : "Unable to load this workflow right now."
      );
    } finally {
      if (reqId === wfReqIdRef.current) {
        setLoadingWorkflow(false);
      }
    }
  }, [organizationId, workflowId, isValidWorkflowId]);

  const fetchExecutions = React.useCallback(async () => {
    if (!organizationId || !isValidWorkflowId) return;
    exAbortRef.current?.abort();
    const controller = new AbortController();
    exAbortRef.current = controller;
    const reqId = ++exReqIdRef.current;

    setLoadingExecutions(true);
    setExecutionsError(null);

    const qs = new URLSearchParams();
    qs.set("skip", String((executionsPage - 1) * PAGE_SIZE));
    qs.set("limit", String(PAGE_SIZE));
    qs.set("workflow_id", workflowId);
    if (statusFilter) qs.set("status", statusFilter);

    try {
      const res = await backendApi<AutomationExecutionListResponse>(
        `/automations/executions?${qs.toString()}`,
        { organizationId, signal: controller.signal }
      );
      if (controller.signal.aborted || reqId !== exReqIdRef.current) return;
      setExecutions(res.items);
      setExecutionsTotal(res.total);
    } catch (err) {
      if (err instanceof DOMException && err.name === "AbortError") return;
      if (reqId !== exReqIdRef.current) return;
      setExecutions([]);
      setExecutionsTotal(0);
      setExecutionsError(
        err instanceof ApiError
          ? err.message
          : "Unable to load execution history for this workflow."
      );
    } finally {
      if (reqId === exReqIdRef.current) {
        setLoadingExecutions(false);
      }
    }
  }, [organizationId, workflowId, isValidWorkflowId, executionsPage, statusFilter]);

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
      // Best-effort member email cache.
    }
  }, [organizationId]);

  React.useEffect(() => {
    if (!roleReady || !isValidWorkflowId) return;
    void fetchWorkflow();
    void fetchMembers();
  }, [roleReady, isValidWorkflowId, fetchWorkflow, fetchMembers]);

  React.useEffect(() => {
    if (!roleReady || !isValidWorkflowId) return;
    void fetchExecutions();
  }, [roleReady, isValidWorkflowId, fetchExecutions]);

  async function handleActivate() {
    if (!organizationId || !workflow || !canManage || toggling) return;
    const reqOrgId = organizationId;
    const reqWorkflowId = workflow.id;
    const reqSeq = ++mutationSeqRef.current;

    const isStillCurrent = () =>
      mutationSeqRef.current === reqSeq &&
      orgIdRef.current === reqOrgId &&
      workflowIdRef.current === reqWorkflowId;

    setActionError(null);
    setNotice(null);
    setToggling(true);
    try {
      const updated = await backendApi<AutomationWorkflowResponse>(
        `/automations/${reqWorkflowId}/activate`,
        { method: "POST", organizationId: reqOrgId }
      );
      if (!isStillCurrent() || !canManageRef.current) return;
      setWorkflow(updated);
      setNotice("Workflow activated.");
    } catch (err) {
      if (!isStillCurrent()) return;
      setActionError(
        err instanceof ApiError
          ? err.message
          : "Unable to activate this workflow."
      );
    } finally {
      if (isStillCurrent()) {
        setToggling(false);
      }
    }
  }

  async function handleConfirmDeactivate() {
    if (!organizationId || !workflow || !canManage || toggling) return;
    const reqOrgId = organizationId;
    const reqWorkflowId = workflow.id;
    const reqSeq = ++mutationSeqRef.current;

    const isStillCurrent = () =>
      mutationSeqRef.current === reqSeq &&
      orgIdRef.current === reqOrgId &&
      workflowIdRef.current === reqWorkflowId;

    setDeactivateError(null);
    setToggling(true);
    try {
      const updated = await backendApi<AutomationWorkflowResponse>(
        `/automations/${reqWorkflowId}/deactivate`,
        { method: "POST", organizationId: reqOrgId }
      );
      if (!isStillCurrent() || !canManageRef.current) return;
      setWorkflow(updated);
      setConfirmDeactivate(false);
      setRunOpen(false);
      setNotice("Workflow deactivated. Execution history is preserved.");
    } catch (err) {
      if (!isStillCurrent()) return;
      setDeactivateError(
        err instanceof ApiError
          ? err.message
          : "Unable to deactivate this workflow."
      );
    } finally {
      if (isStillCurrent()) {
        setToggling(false);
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
        message={`${roleError} Workflow controls are unavailable until your role is verified.`}
        onRetry={retryRoleVerification}
      />
    );
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <Breadcrumbs
          items={[
            { label: "Automations", href: "/app/automations" },
            { label: workflow ? workflow.name : "Workflow Detail" },
          ]}
        />
        <Link
          href="/app/automations"
          className="inline-flex items-center gap-1.5 text-xs font-medium text-ink-muted hover:text-navy-900"
        >
          <ArrowLeft className="h-3.5 w-3.5" aria-hidden="true" />
          Back to Automations
        </Link>
      </div>

      {!isValidWorkflowId ? (
        <ErrorBlock
          title="Workflow not found"
          message="The workflow ID in this address is invalid."
        />
      ) : loadingWorkflow && !workflow ? (
        <div className="space-y-6">
          <PageHeaderSkeleton />
          <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
            <PanelSkeleton lines={5} />
            <PanelSkeleton lines={5} />
          </div>
        </div>
      ) : workflowError ? (
        workflowErrorStatus === 403 ? (
          <ForbiddenBlock message={workflowError} />
        ) : (
          <ErrorBlock
            title={
              workflowErrorStatus === 404
                ? "Workflow not found"
                : "Could not load workflow"
            }
            message={workflowError}
            onRetry={workflowErrorStatus === 404 ? undefined : () => void fetchWorkflow()}
          />
        )
      ) : workflow && organizationId ? (
        <>
          {/* Header */}
          <div className="flex flex-col gap-4 lg:flex-row lg:items-start lg:justify-between">
            <div className="min-w-0 space-y-2">
              <div className="flex flex-wrap items-center gap-2">
                <WorkflowActiveBadge isActive={workflow.is_active} />
                <TriggerTypeBadge triggerType={workflow.trigger_type} />
              </div>
              <h1 className="break-words text-2xl font-semibold tracking-tight text-navy-900 sm:text-[28px]">
                {workflow.name}
              </h1>
              {workflow.description && (
                <p className="max-w-2xl text-sm leading-relaxed text-ink-secondary [overflow-wrap:anywhere]">
                  {workflow.description}
                </p>
              )}
            </div>

            {canManage && (
              <div className="flex flex-wrap items-center gap-2">
                {workflow.is_active && (
                  <Button
                    type="button"
                    size="sm"
                    disabled={toggling}
                    onClick={() => setRunOpen(true)}
                    className="h-9 flex-1 sm:flex-none"
                  >
                    <Play className="h-3.5 w-3.5" />
                    Run workflow
                  </Button>
                )}
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  disabled={toggling}
                  onClick={() => setEditOpen(true)}
                  className="h-9 flex-1 sm:flex-none"
                >
                  <Edit3 className="h-3.5 w-3.5" />
                  Edit
                </Button>
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  disabled={toggling}
                  onClick={() => {
                    if (workflow.is_active) {
                      setDeactivateError(null);
                      setConfirmDeactivate(true);
                    } else {
                      void handleActivate();
                    }
                  }}
                  className="h-9 w-full sm:w-auto"
                >
                  {workflow.is_active ? (
                    <>
                      <PowerOff className="h-3.5 w-3.5" />
                      Deactivate
                    </>
                  ) : (
                    <>
                      <Power className="h-3.5 w-3.5 text-status-sage" />
                      Activate
                    </>
                  )}
                </Button>
              </div>
            )}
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

          {actionError && (
            <ErrorBlock
              title="Action failed"
              message={actionError}
              onRetry={() => setActionError(null)}
            />
          )}

          {/* Honest Operational Notice */}
          <div className="flex items-start gap-2.5 rounded-xl border border-ivory-300 bg-ivory-50/80 px-4 py-3 text-xs leading-relaxed text-ink-secondary">
            {workflow.trigger_type === "scheduled" ? (
              <ShieldAlert className="mt-0.5 h-4 w-4 shrink-0 text-accent-orange" />
            ) : (
              <Info className="mt-0.5 h-4 w-4 shrink-0 text-navy-700" />
            )}
            <p>
              {workflow.trigger_type === "scheduled" &&
                "Scheduled dispatch checks every 60 seconds in UTC, but automatic persistence currently requires a backend commit fix. "}
              {workflow.trigger_type === "event" &&
                "Automatic business-event emission is not yet wired in CRM, Projects, or Finance; submit event executions manually with an event ID for testing. "}
              A background execution runner is not yet active on the server, so executions remain in{" "}
              <code className="rounded bg-ivory-100 px-1 py-0.5">pending</code>{" "}
              (or{" "}
              <code className="rounded bg-ivory-100 px-1 py-0.5">
                awaiting_approval
              </code>{" "}
              until reviewed).
            </p>
          </div>

          {/* Config Summary Grid */}
          <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
            <section className="space-y-3 rounded-xl border border-ivory-200 bg-white p-4 sm:p-5">
              <h2 className="text-sm font-semibold text-navy-900">
                Trigger & Action Summary
              </h2>
              <dl className="grid grid-cols-1 gap-3 text-sm sm:grid-cols-2">
                <div className="sm:col-span-2">
                  <dt className="text-xs text-ink-muted">Trigger rule</dt>
                  <dd className="mt-1 font-medium text-navy-900 [overflow-wrap:anywhere]">
                    {formatTriggerSummary(
                      workflow.trigger_type,
                      workflow.trigger_config
                    )}
                  </dd>
                </div>
                <div className="sm:col-span-2">
                  <dt className="text-xs text-ink-muted">Action & policy</dt>
                  <dd className="mt-1">
                    <ActionPolicySummary workflowConfig={workflow.workflow_config} />
                  </dd>
                </div>
                <div>
                  <dt className="text-xs text-ink-muted">Created by</dt>
                  <dd className="mt-1 text-xs font-medium text-navy-900 [overflow-wrap:anywhere]">
                    {resolveUserLabel(workflow.created_by)}
                  </dd>
                </div>
                <div>
                  <dt className="text-xs text-ink-muted">Last updated</dt>
                  <dd className="mt-1 text-xs font-medium text-navy-900 tabular-nums">
                    {formatAutomationTimestamp(workflow.updated_at)}
                  </dd>
                </div>
                <div>
                  <dt className="text-xs text-ink-muted">Created at</dt>
                  <dd className="mt-1 text-xs font-medium text-navy-900 tabular-nums">
                    {formatAutomationTimestamp(workflow.created_at)}
                  </dd>
                </div>
                <div>
                  <dt className="text-xs text-ink-muted">Workflow ID</dt>
                  <dd className="mt-1 font-mono text-[11px] text-ink-secondary [overflow-wrap:anywhere]">
                    {workflow.id}
                  </dd>
                </div>
              </dl>
            </section>

            <section className="space-y-3 rounded-xl border border-ivory-200 bg-white p-4 sm:p-5">
              <h2 className="text-sm font-semibold text-navy-900">
                Saved Configuration (JSON)
              </h2>
              <div className="space-y-3">
                <JsonViewer
                  label="trigger_config"
                  value={workflow.trigger_config}
                  emptyLabel="No trigger configuration recorded."
                  preClassName="max-h-48"
                />
                <JsonViewer
                  label="workflow_config"
                  value={workflow.workflow_config}
                  emptyLabel="No workflow configuration recorded."
                  preClassName="max-h-48"
                />
              </div>
            </section>
          </div>

          {/* Scoped Execution History */}
          <section className="space-y-4 rounded-xl border border-ivory-200 bg-white p-4 sm:p-5">
            <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
              <div>
                <h2 className="text-sm font-semibold text-navy-900">
                  Execution History
                </h2>
                <p className="text-xs text-ink-muted">
                  Recent runs scoped to this workflow.
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <select
                  aria-label="Filter workflow executions by status"
                  value={statusFilter}
                  onChange={(e) => {
                    setStatusFilter(
                      e.target.value as AutomationExecutionStatus | ""
                    );
                    setExecutionsPage(1);
                  }}
                  className="h-9 flex-1 rounded-lg border border-ivory-300 bg-white px-2.5 text-xs font-medium text-navy-900 focus:border-navy-900 focus:outline-none sm:flex-none"
                >
                  <option value="">All statuses</option>
                  {AUTOMATION_EXECUTION_STATUSES.map((status) => (
                    <option key={status} value={status}>
                      {EXECUTION_STATUS_LABELS[status]}
                    </option>
                  ))}
                </select>
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  disabled={loadingExecutions}
                  onClick={() => void fetchExecutions()}
                  className="h-9"
                >
                  <RefreshCw
                    className={`h-3.5 w-3.5 ${
                      loadingExecutions ? "animate-spin" : ""
                    }`}
                  />
                  Refresh
                </Button>
              </div>
            </div>

            {loadingExecutions && executions.length === 0 ? (
              <TableSkeleton rows={5} columns={4} />
            ) : executionsError ? (
              <ErrorBlock
                title="Could not load executions"
                message={executionsError}
                onRetry={() => void fetchExecutions()}
              />
            ) : executions.length === 0 ? (
              <EmptyBlock
                title={
                  statusFilter
                    ? "No executions with this status"
                    : "No executions yet"
                }
                description={
                  statusFilter
                    ? "Try selecting a different status filter."
                    : workflow.is_active
                      ? "Run this workflow to create your first execution record."
                      : "Activate this workflow before requesting executions."
                }
                action={
                  statusFilter ? (
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      onClick={() => {
                        setStatusFilter("");
                        setExecutionsPage(1);
                      }}
                    >
                      Show all statuses
                    </Button>
                  ) : canManage && workflow.is_active ? (
                    <Button
                      type="button"
                      size="sm"
                      onClick={() => setRunOpen(true)}
                    >
                      <Play className="h-3.5 w-3.5" />
                      Run workflow
                    </Button>
                  ) : undefined
                }
              />
            ) : (
              <div className="space-y-4">
                {/* Desktop table */}
                <div className="hidden overflow-x-auto md:block">
                  <table className="w-full text-left text-sm">
                    <thead className="border-b border-ivory-200 bg-ivory-50 text-[11px] font-semibold uppercase tracking-wide text-ink-muted">
                      <tr>
                        <th className="px-3 py-2.5">Execution</th>
                        <th className="px-3 py-2.5">Status</th>
                        <th className="px-3 py-2.5">Risk & Approval</th>
                        <th className="px-3 py-2.5">Requested By</th>
                        <th className="px-3 py-2.5">Created</th>
                        <th className="px-3 py-2.5 text-right">Action</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-ivory-100">
                      {executions.map((ex) => {
                        const needsReview =
                          ex.status === "awaiting_approval" &&
                          ex.requires_approval;
                        return (
                          <tr key={ex.id} className="hover:bg-ivory-50/60">
                            <td className="px-3 py-3 font-mono text-xs text-navy-900">
                              {shortId(ex.id)}
                              {ex.trigger_event_id && (
                                <p className="mt-0.5 text-[11px] text-ink-muted [overflow-wrap:anywhere]">
                                  {ex.trigger_event_id}
                                </p>
                              )}
                            </td>
                            <td className="px-3 py-3">
                              <ExecutionStatusBadge status={ex.status} />
                            </td>
                            <td className="px-3 py-3">
                              <div className="flex flex-wrap items-center gap-1.5">
                                <RiskLevelBadge riskLevel={ex.risk_level} />
                                {ex.requires_approval && (
                                  <Badge
                                    variant="default"
                                    className="text-[11px] font-medium"
                                  >
                                    Approval
                                  </Badge>
                                )}
                              </div>
                            </td>
                            <td className="px-3 py-3 text-xs text-ink-secondary [overflow-wrap:anywhere]">
                              {resolveUserLabel(ex.requested_by)}
                            </td>
                            <td className="px-3 py-3 text-xs whitespace-nowrap text-ink-muted tabular-nums">
                              {formatAutomationTimestamp(ex.created_at)}
                            </td>
                            <td className="px-3 py-3 text-right">
                              <Button
                                asChild
                                variant={needsReview ? "accent" : "outline"}
                                size="sm"
                                className="h-8"
                              >
                                <Link href={`/app/automations/executions/${ex.id}`}>
                                  {needsReview ? "Review" : "Inspect"}
                                </Link>
                              </Button>
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>

                {/* Mobile cards */}
                <div className="space-y-3 md:hidden">
                  {executions.map((ex) => {
                    const needsReview =
                      ex.status === "awaiting_approval" && ex.requires_approval;
                    return (
                      <article
                        key={ex.id}
                        className="space-y-2.5 rounded-xl border border-ivory-200 bg-ivory-50/40 p-3.5"
                      >
                        <div className="flex items-start justify-between gap-2">
                          <span className="font-mono text-xs font-medium text-navy-900">
                            {shortId(ex.id)}
                          </span>
                          <ExecutionStatusBadge status={ex.status} />
                        </div>
                        <div className="flex flex-wrap items-center gap-1.5">
                          <RiskLevelBadge riskLevel={ex.risk_level} />
                          {ex.requires_approval && (
                            <Badge variant="default" className="text-[11px]">
                              Approval required
                            </Badge>
                          )}
                        </div>
                        <p className="text-xs text-ink-secondary [overflow-wrap:anywhere]">
                          {resolveUserLabel(ex.requested_by)}
                        </p>
                        <p className="text-[11px] text-ink-muted tabular-nums">
                          {formatAutomationTimestamp(ex.created_at)}
                        </p>
                        <Button
                          asChild
                          variant={needsReview ? "accent" : "outline"}
                          size="sm"
                          className="h-9 w-full"
                        >
                          <Link href={`/app/automations/executions/${ex.id}`}>
                            {needsReview ? "Review & decide" : "Inspect"}
                          </Link>
                        </Button>
                      </article>
                    );
                  })}
                </div>

                <CrmPagination
                  total={executionsTotal}
                  page={executionsPage}
                  pageSize={PAGE_SIZE}
                  label="executions"
                  disabled={loadingExecutions}
                  onPageChange={setExecutionsPage}
                />
              </div>
            )}
          </section>

          <WorkflowFormSheet
            open={editOpen}
            onOpenChange={setEditOpen}
            organizationId={organizationId}
            workflow={workflow}
            canManage={canManage}
            onSaved={(updated) => {
              setWorkflow(updated);
              setNotice("Workflow updated.");
            }}
          />

          <RunWorkflowSheet
            open={runOpen}
            onOpenChange={setRunOpen}
            organizationId={organizationId}
            workflows={[workflow]}
            lockedWorkflow={workflow}
            canManage={canManage}
            onCreated={() => {
              if (executionsPage === 1) {
                void fetchExecutions();
              } else {
                setExecutionsPage(1);
              }
            }}
          />

          <ConfirmDialog
            open={confirmDeactivate}
            onOpenChange={(next) => {
              if (!next) {
                setConfirmDeactivate(false);
                setDeactivateError(null);
              }
            }}
            title="Deactivate workflow?"
            description={`Deactivating "${workflow.name}" stops new executions from being requested. Existing execution history and logs remain preserved, and you can reactivate it anytime.`}
            confirmLabel="Deactivate"
            confirmVariant="destructive"
            busy={toggling}
            error={deactivateError}
            onConfirm={handleConfirmDeactivate}
          />
        </>
      ) : null}
    </div>
  );
}
