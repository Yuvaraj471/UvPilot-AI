"use client";

import * as React from "react";
import Link from "next/link";
import {
  AlertCircle,
  ArrowUpRight,
  CheckCircle2,
  ChevronDown,
  Info,
  Loader2,
  RefreshCw,
  ShieldAlert,
  XCircle,
} from "lucide-react";
import {
  ActionPolicySummary,
  ExecutionStatusBadge,
  LogLevelBadge,
  RiskLevelBadge,
} from "@/components/automations/automation-badges";
import { CrmPagination } from "@/components/crm/crm-pagination";
import {
  EmptyBlock,
  ErrorBlock,
  LoadingBlock,
} from "@/components/app/state-blocks";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetTitle,
} from "@/components/ui/sheet";
import { ApiError, backendApi } from "@/lib/api-client";
import {
  formatAutomationTimestamp,
  formatJsonPretty,
  formatTriggerSummary,
  shortId,
} from "@/lib/automation-helpers";
import type {
  AutomationExecutionLogListResponse,
  AutomationExecutionLogResponse,
  AutomationExecutionResponse,
  AutomationWorkflowResponse,
} from "@/types/automations";

const LOGS_PAGE_SIZE = 20;

interface ReviewExecutionSheetProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  organizationId: string;
  execution: AutomationExecutionResponse | null;
  workflowMap: Map<string, AutomationWorkflowResponse>;
  memberEmailMap: Map<string, string>;
  currentUserId: string;
  canReview: boolean;
  deciding: boolean;
  refreshSignal: number;
  onApproveClick: (execution: AutomationExecutionResponse) => void;
  onRejectClick: (execution: AutomationExecutionResponse) => void;
}

export function ReviewExecutionSheet({
  open,
  onOpenChange,
  organizationId,
  execution,
  workflowMap,
  memberEmailMap,
  currentUserId,
  canReview,
  deciding,
  refreshSignal,
  onApproveClick,
  onRejectClick,
}: ReviewExecutionSheetProps) {
  const [detail, setDetail] =
    React.useState<AutomationExecutionResponse | null>(execution);
  const [workflow, setWorkflow] =
    React.useState<AutomationWorkflowResponse | null>(null);
  const [loadingDetail, setLoadingDetail] = React.useState(false);
  const [detailError, setDetailError] = React.useState<string | null>(null);

  const [logs, setLogs] = React.useState<AutomationExecutionLogResponse[]>([]);
  const [logsTotal, setLogsTotal] = React.useState(0);
  const [logsPage, setLogsPage] = React.useState(1);
  const [loadingLogs, setLoadingLogs] = React.useState(false);
  const [logsError, setLogsError] = React.useState<string | null>(null);

  const detailAbortRef = React.useRef<AbortController | null>(null);
  const logsAbortRef = React.useRef<AbortController | null>(null);
  const wfAbortRef = React.useRef<AbortController | null>(null);
  const detailReqIdRef = React.useRef(0);
  const logsReqIdRef = React.useRef(0);
  const wfReqIdRef = React.useRef(0);
  const orgIdRef = React.useRef(organizationId);
  const execIdRef = React.useRef<string | null>(execution?.id ?? null);
  const lastKeyRef = React.useRef<string | null>(null);
  const lastRefreshSignalRef = React.useRef(refreshSignal);

  React.useEffect(() => {
    orgIdRef.current = organizationId;
    execIdRef.current = execution?.id ?? null;
  });

  const fetchWorkflow = React.useCallback(
    async (orgId: string, execId: string, workflowId: string) => {
      wfAbortRef.current?.abort();
      const controller = new AbortController();
      wfAbortRef.current = controller;
      const reqId = ++wfReqIdRef.current;

      try {
        const wf = await backendApi<AutomationWorkflowResponse>(
          `/automations/${workflowId}`,
          { organizationId: orgId, signal: controller.signal }
        );
        if (
          controller.signal.aborted ||
          reqId !== wfReqIdRef.current ||
          orgIdRef.current !== orgId ||
          execIdRef.current !== execId
        ) {
          return;
        }
        setWorkflow(wf);
      } catch {
        // Non-fatal: queue lookup map provides fallback workflow name.
      }
    },
    []
  );

  const fetchDetail = React.useCallback(
    async (orgId: string, execId: string) => {
      detailAbortRef.current?.abort();
      const controller = new AbortController();
      detailAbortRef.current = controller;
      const reqId = ++detailReqIdRef.current;

      setLoadingDetail(true);
      setDetailError(null);
      try {
        const fresh = await backendApi<AutomationExecutionResponse>(
          `/automations/executions/${execId}`,
          { organizationId: orgId, signal: controller.signal }
        );
        if (
          controller.signal.aborted ||
          reqId !== detailReqIdRef.current ||
          orgIdRef.current !== orgId ||
          execIdRef.current !== execId
        ) {
          return;
        }
        setDetail(fresh);
        void fetchWorkflow(orgId, execId, fresh.workflow_id);
      } catch (err) {
        if (err instanceof DOMException && err.name === "AbortError") return;
        if (
          reqId !== detailReqIdRef.current ||
          orgIdRef.current !== orgId ||
          execIdRef.current !== execId
        ) {
          return;
        }
        setDetailError(
          err instanceof ApiError
            ? err.message
            : "Could not refresh execution details."
        );
      } finally {
        if (
          reqId === detailReqIdRef.current &&
          orgIdRef.current === orgId &&
          execIdRef.current === execId
        ) {
          setLoadingDetail(false);
        }
      }
    },
    [fetchWorkflow]
  );

  const fetchLogs = React.useCallback(
    async (orgId: string, execId: string, page: number) => {
      logsAbortRef.current?.abort();
      const controller = new AbortController();
      logsAbortRef.current = controller;
      const reqId = ++logsReqIdRef.current;

      setLoadingLogs(true);
      setLogsError(null);

      const qs = new URLSearchParams();
      qs.set("skip", String((page - 1) * LOGS_PAGE_SIZE));
      qs.set("limit", String(LOGS_PAGE_SIZE));

      try {
        const res = await backendApi<AutomationExecutionLogListResponse>(
          `/automations/executions/${execId}/logs?${qs.toString()}`,
          { organizationId: orgId, signal: controller.signal }
        );
        if (
          controller.signal.aborted ||
          reqId !== logsReqIdRef.current ||
          orgIdRef.current !== orgId ||
          execIdRef.current !== execId
        ) {
          return;
        }
        setLogs(res.items);
        setLogsTotal(res.total);
      } catch (err) {
        if (err instanceof DOMException && err.name === "AbortError") return;
        if (
          reqId !== logsReqIdRef.current ||
          orgIdRef.current !== orgId ||
          execIdRef.current !== execId
        ) {
          return;
        }
        setLogs([]);
        setLogsTotal(0);
        setLogsError(
          err instanceof ApiError
            ? err.message
            : "Unable to load execution logs right now."
        );
      } finally {
        if (
          reqId === logsReqIdRef.current &&
          orgIdRef.current === orgId &&
          execIdRef.current === execId
        ) {
          setLoadingLogs(false);
        }
      }
    },
    []
  );

  React.useEffect(() => {
    return () => {
      detailAbortRef.current?.abort();
      logsAbortRef.current?.abort();
      wfAbortRef.current?.abort();
    };
  }, []);

  React.useEffect(() => {
    if (!open || !execution) {
      detailAbortRef.current?.abort();
      logsAbortRef.current?.abort();
      wfAbortRef.current?.abort();
      lastKeyRef.current = null;
      return;
    }

    const key = `${organizationId}:${execution.id}`;
    if (lastKeyRef.current !== key) {
      lastKeyRef.current = key;
      lastRefreshSignalRef.current = refreshSignal;
      setDetail(execution);
      setWorkflow(workflowMap.get(execution.workflow_id) ?? null);
      setDetailError(null);
      setLogs([]);
      setLogsTotal(0);
      setLogsPage(1);
      setLogsError(null);
      void fetchDetail(organizationId, execution.id);
      void fetchLogs(organizationId, execution.id, 1);
    }
  }, [
    open,
    organizationId,
    execution,
    refreshSignal,
    workflowMap,
    fetchDetail,
    fetchLogs,
  ]);

  // Refetch detail & logs after an approve/reject/409 decision completes.
  React.useEffect(() => {
    if (!open || !execution) return;
    if (lastRefreshSignalRef.current === refreshSignal) return;
    lastRefreshSignalRef.current = refreshSignal;
    void fetchDetail(organizationId, execution.id);
    if (logsPage === 1) {
      void fetchLogs(organizationId, execution.id, 1);
    } else {
      setLogsPage(1);
    }
  }, [open, organizationId, execution, refreshSignal, logsPage, fetchDetail, fetchLogs]);

  // Refetch logs when page changes while drawer is open.
  React.useEffect(() => {
    if (!open || !execution || !lastKeyRef.current) return;
    if (logsPage === 1) return;
    void fetchLogs(organizationId, execution.id, logsPage);
  }, [open, organizationId, execution, logsPage, fetchLogs]);

  const active = detail ?? execution;
  const resolvedWorkflow =
    workflow ?? (active ? workflowMap.get(active.workflow_id) ?? null : null);

  function resolveUserLabel(userId: string | null): string {
    if (!userId) return "Scheduler / Event";
    return memberEmailMap.get(userId) ?? shortId(userId);
  }

  const awaitingApproval =
    active !== null &&
    active.status === "awaiting_approval" &&
    active.requires_approval;

  const isSelfRequester =
    active !== null &&
    active.requested_by !== null &&
    active.requested_by === currentUserId;

  const isApprovedPending =
    active !== null &&
    active.status === "pending" &&
    active.approved_at !== null;

  return (
    <Sheet
      open={open}
      onOpenChange={(next) => {
        if (!deciding) onOpenChange(next);
      }}
    >
      <SheetContent className="flex h-dvh w-full max-w-xl flex-col gap-0 overflow-y-auto bg-white p-0">
        <div className="border-b border-ivory-200 px-5 py-4 pr-16 sm:px-6">
          <div className="flex flex-wrap items-center gap-2">
            {active && <ExecutionStatusBadge status={active.status} />}
            {active && <RiskLevelBadge riskLevel={active.risk_level} />}
            {isApprovedPending && (
              <Badge variant="sage" className="text-[11px] font-medium">
                Approved
              </Badge>
            )}
            {isSelfRequester && awaitingApproval && (
              <Badge variant="amber" className="text-[11px] font-medium">
                Requested by you
              </Badge>
            )}
          </div>
          <SheetTitle className="mt-2 font-sans text-base font-semibold text-navy-900 [overflow-wrap:anywhere]">
            {resolvedWorkflow
              ? resolvedWorkflow.name
              : active
                ? `Execution ${shortId(active.id)}`
                : "Execution review"}
          </SheetTitle>
          <SheetDescription className="mt-0.5 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-ink-muted">
            {active && (
              <span className="font-mono [overflow-wrap:anywhere]">
                {shortId(active.id)}
              </span>
            )}
            {active && (
              <Link
                href={`/app/automations/executions/${active.id}`}
                onClick={() => onOpenChange(false)}
                className="inline-flex items-center gap-1 font-medium text-navy-900 hover:text-accent-orange"
              >
                Open full execution page
                <ArrowUpRight className="h-3.5 w-3.5" />
              </Link>
            )}
          </SheetDescription>
        </div>

        {active && (
          <div className="flex-1 space-y-5 px-5 py-5 sm:px-6">
            {(loadingDetail || loadingLogs) && (
              <div
                role="status"
                aria-live="polite"
                className="flex items-center gap-2 text-xs text-ink-muted"
              >
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
                Refreshing execution details...
              </div>
            )}

            {detailError && (
              <div
                role="alert"
                className="flex items-start gap-2 rounded-lg border border-status-crimson/25 bg-status-crimson-soft p-3 text-xs text-status-crimson"
              >
                <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
                <span className="[overflow-wrap:anywhere]">{detailError}</span>
              </div>
            )}

            {active.error_message && (
              <div
                role="alert"
                className="flex items-start gap-2.5 rounded-xl border border-status-crimson/25 bg-status-crimson-soft p-3.5 text-xs text-status-crimson"
              >
                <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
                <div className="min-w-0">
                  <p className="font-semibold text-navy-900">Execution error</p>
                  <p className="mt-0.5 leading-relaxed [overflow-wrap:anywhere]">
                    {active.error_message}
                  </p>
                </div>
              </div>
            )}

            {/* Approval Decision Controls */}
            {awaitingApproval && (
              <section className="space-y-3 rounded-xl border border-accent-orange-border bg-accent-orange-soft/55 p-4">
                <div className="flex items-start gap-2.5">
                  <ShieldAlert className="mt-0.5 h-5 w-5 shrink-0 text-accent-orange" />
                  <div className="min-w-0 space-y-1">
                    <h3 className="text-sm font-semibold text-navy-900">
                      Human approval required
                    </h3>
                    <p className="text-xs leading-relaxed text-ink-secondary">
                      Classified as{" "}
                      <strong className="font-medium text-navy-900">
                        {active.risk_level} risk
                      </strong>{" "}
                      by server policy. Approving moves status to{" "}
                      <code className="rounded bg-white px-1 py-0.5">
                        pending
                      </code>{" "}
                      without auto-running (background runner not yet active).
                    </p>
                  </div>
                </div>

                {canReview ? (
                  <div className="space-y-2.5">
                    {isSelfRequester && (
                      <div className="flex items-start gap-2 rounded-lg border border-ivory-300 bg-white p-2.5 text-xs leading-relaxed text-ink-secondary">
                        <Info className="mt-0.5 h-3.5 w-3.5 shrink-0 text-navy-700" />
                        <span>
                          You cannot approve an execution you requested. Another owner, admin, or manager must approve it. You may still reject it to cancel.
                        </span>
                      </div>
                    )}
                    <div className="flex flex-col gap-2 sm:flex-row">
                      <Button
                        type="button"
                        disabled={isSelfRequester || deciding}
                        onClick={() => onApproveClick(active)}
                        className="h-10 w-full sm:flex-1"
                      >
                        <CheckCircle2 className="h-4 w-4" />
                        Approve execution
                      </Button>
                      <Button
                        type="button"
                        variant="outline"
                        disabled={deciding}
                        onClick={() => onRejectClick(active)}
                        className="h-10 w-full border-status-crimson/35 bg-white text-status-crimson hover:bg-status-crimson-soft sm:flex-1"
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

            {/* Lifecycle & Workflow Metadata */}
            <section className="space-y-3 rounded-xl border border-ivory-200 bg-ivory-50/70 p-4">
              <h3 className="text-xs font-semibold uppercase tracking-wide text-ink-muted">
                Execution & Workflow Details
              </h3>
              <dl className="grid grid-cols-1 gap-3 text-xs sm:grid-cols-2">
                <div>
                  <dt className="text-ink-muted">Requested by</dt>
                  <dd className="mt-0.5 font-medium text-navy-900 [overflow-wrap:anywhere]">
                    {resolveUserLabel(active.requested_by)}
                  </dd>
                </div>
                <div>
                  <dt className="text-ink-muted">Created</dt>
                  <dd className="mt-0.5 font-medium text-navy-900 tabular-nums">
                    {formatAutomationTimestamp(active.created_at)}
                  </dd>
                </div>
                <div>
                  <dt className="text-ink-muted">Approved by</dt>
                  <dd className="mt-0.5 font-medium text-navy-900 [overflow-wrap:anywhere]">
                    {active.approved_by
                      ? resolveUserLabel(active.approved_by)
                      : "—"}
                  </dd>
                </div>
                <div>
                  <dt className="text-ink-muted">Approved at</dt>
                  <dd className="mt-0.5 font-medium text-navy-900 tabular-nums">
                    {formatAutomationTimestamp(active.approved_at)}
                  </dd>
                </div>
                <div>
                  <dt className="text-ink-muted">Completed / cancelled</dt>
                  <dd className="mt-0.5 font-medium text-navy-900 tabular-nums">
                    {formatAutomationTimestamp(active.completed_at)}
                  </dd>
                </div>
                <div>
                  <dt className="text-ink-muted">Trigger event ID</dt>
                  <dd className="mt-0.5 font-mono text-[11px] text-navy-900 [overflow-wrap:anywhere]">
                    {active.trigger_event_id ?? "—"}
                  </dd>
                </div>
                {resolvedWorkflow && (
                  <>
                    <div className="sm:col-span-2">
                      <dt className="text-ink-muted">Trigger rule</dt>
                      <dd className="mt-0.5 font-medium text-navy-900 [overflow-wrap:anywhere]">
                        {formatTriggerSummary(
                          resolvedWorkflow.trigger_type,
                          resolvedWorkflow.trigger_config
                        )}
                      </dd>
                    </div>
                    <div className="sm:col-span-2">
                      <dt className="text-ink-muted">Action policy</dt>
                      <dd className="mt-1">
                        <ActionPolicySummary
                          workflowConfig={resolvedWorkflow.workflow_config}
                          compact
                        />
                      </dd>
                    </div>
                  </>
                )}
              </dl>
            </section>

            {/* Input & Output JSON */}
            <div className="space-y-3">
              <section className="space-y-1.5">
                <h3 className="text-xs font-semibold text-navy-900">
                  Input Data
                </h3>
                <pre className="max-h-44 overflow-auto rounded-lg border border-ivory-200 bg-ivory-50 p-3 font-mono text-xs text-navy-900">
                  {formatJsonPretty(active.input_data)}
                </pre>
              </section>
              {active.output_data && (
                <section className="space-y-1.5">
                  <h3 className="text-xs font-semibold text-navy-900">
                    Output Data
                  </h3>
                  <pre className="max-h-44 overflow-auto rounded-lg border border-ivory-200 bg-ivory-50 p-3 font-mono text-xs text-navy-900">
                    {formatJsonPretty(active.output_data)}
                  </pre>
                </section>
              )}
            </div>

            {/* Execution Logs (shows approval / rejection reasons) */}
            <section className="space-y-3 border-t border-ivory-200 pt-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h3 className="text-sm font-semibold text-navy-900">
                    Audit & Execution Logs
                  </h3>
                  <p className="text-[11px] text-ink-muted">
                    Newest first. Rejection reasons and approval entries appear here.
                  </p>
                </div>
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  disabled={loadingLogs}
                  onClick={() =>
                    void fetchLogs(organizationId, active.id, logsPage)
                  }
                  className="h-8"
                >
                  <RefreshCw
                    className={`h-3.5 w-3.5 ${
                      loadingLogs ? "animate-spin" : ""
                    }`}
                  />
                  Refresh
                </Button>
              </div>

              {loadingLogs && logs.length === 0 ? (
                <LoadingBlock label="Loading audit logs..." />
              ) : logsError ? (
                <ErrorBlock
                  title="Could not load logs"
                  message={logsError}
                  onRetry={() =>
                    void fetchLogs(organizationId, active.id, logsPage)
                  }
                />
              ) : logs.length === 0 ? (
                <EmptyBlock
                  title="No log entries yet"
                  description="Approval, rejection, and step diagnostic records appear here once recorded."
                />
              ) : (
                <div className="space-y-2.5">
                  {logs.map((log) => {
                    const hasDetails =
                      log.details &&
                      typeof log.details === "object" &&
                      Object.keys(log.details).length > 0;
                    return (
                      <article
                        key={log.id}
                        className="space-y-1.5 rounded-lg border border-ivory-200 bg-ivory-50/50 p-3"
                      >
                        <div className="flex flex-col gap-1 sm:flex-row sm:items-center sm:justify-between">
                          <div className="flex flex-wrap items-center gap-1.5">
                            <LogLevelBadge level={log.log_level} />
                            <span className="font-mono text-[11px] font-medium text-navy-900 [overflow-wrap:anywhere]">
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
                          <details className="group rounded border border-ivory-200 bg-white">
                            <summary className="flex cursor-pointer list-none items-center justify-between px-2.5 py-1.5 text-[11px] font-medium text-ink-secondary hover:text-navy-900">
                              <span>View details</span>
                              <ChevronDown className="h-3.5 w-3.5 transition-transform group-open:rotate-180" />
                            </summary>
                            <pre className="max-h-40 overflow-auto border-t border-ivory-200 bg-ivory-50 p-2.5 font-mono text-[11px] text-navy-900">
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
          </div>
        )}

        <div className="sticky bottom-0 flex justify-end border-t border-ivory-200 bg-white px-5 py-4 sm:px-6">
          <Button
            type="button"
            variant="outline"
            disabled={deciding}
            onClick={() => onOpenChange(false)}
            className="w-full sm:w-auto"
          >
            Close
          </Button>
        </div>
      </SheetContent>
    </Sheet>
  );
}
