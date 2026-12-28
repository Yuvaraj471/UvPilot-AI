"use client";

import * as React from "react";
import Link from "next/link";
import {
  CheckCircle2,
  Eye,
  Info,
  RefreshCw,
  ShieldAlert,
  X,
  XCircle,
} from "lucide-react";
import {
  ExecutionStatusBadge,
  RiskLevelBadge,
} from "@/components/automations/automation-badges";
import { CrmPagination } from "@/components/crm/crm-pagination";
import {
  EmptyBlock,
  ErrorBlock,
  ForbiddenBlock,
  LoadingBlock,
} from "@/components/app/state-blocks";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  EXECUTION_STATUS_LABELS,
  formatAutomationTimestamp,
  shortId,
} from "@/lib/automation-helpers";
import {
  AUTOMATION_EXECUTION_STATUSES,
  type AutomationExecutionResponse,
  type AutomationExecutionStatus,
  type AutomationWorkflowResponse,
} from "@/types/automations";

interface ApprovalsQueueSectionProps {
  mode: "review" | "history";
  executions: AutomationExecutionResponse[];
  total: number;
  page: number;
  pageSize: number;
  loading: boolean;
  error: string | null;
  errorStatus: number | null;
  workflowFilterId: string;
  statusFilter: AutomationExecutionStatus | "";
  workflowOptions: AutomationWorkflowResponse[];
  workflowLookupTruncated: boolean;
  workflowMap: Map<string, AutomationWorkflowResponse>;
  memberEmailMap: Map<string, string>;
  currentUserId: string;
  canReview: boolean;
  decidingId: string | null;
  onWorkflowFilterChange: (workflowId: string) => void;
  onStatusFilterChange: (status: AutomationExecutionStatus | "") => void;
  onClearFilters: () => void;
  onPageChange: (nextPage: number) => void;
  onRefresh: () => void;
  onReview: (execution: AutomationExecutionResponse) => void;
  onApprove: (execution: AutomationExecutionResponse) => void;
  onReject: (execution: AutomationExecutionResponse) => void;
  onSwitchToHistory?: () => void;
}

export function ApprovalsQueueSection({
  mode,
  executions,
  total,
  page,
  pageSize,
  loading,
  error,
  errorStatus,
  workflowFilterId,
  statusFilter,
  workflowOptions,
  workflowLookupTruncated,
  workflowMap,
  memberEmailMap,
  currentUserId,
  canReview,
  decidingId,
  onWorkflowFilterChange,
  onStatusFilterChange,
  onClearFilters,
  onPageChange,
  onRefresh,
  onReview,
  onApprove,
  onReject,
  onSwitchToHistory,
}: ApprovalsQueueSectionProps) {
  const hasActiveFilters =
    workflowFilterId !== "" || (mode === "history" && statusFilter !== "");

  function resolveWorkflowLabel(workflowId: string): string {
    return workflowMap.get(workflowId)?.name ?? `Workflow ${shortId(workflowId)}`;
  }

  function resolveUserLabel(userId: string | null): string {
    if (!userId) return "Scheduler / Event";
    return memberEmailMap.get(userId) ?? shortId(userId);
  }

  return (
    <div className="space-y-4">
      {/* Toolbar */}
      <div className="flex flex-col gap-3 rounded-xl border border-ivory-200 bg-white p-3.5 sm:p-4 lg:flex-row lg:items-center lg:justify-between">
        <div className="grid flex-1 grid-cols-1 gap-2.5 sm:grid-cols-2 lg:flex lg:flex-wrap lg:items-center">
          <div className="min-w-0">
            <select
              aria-label="Filter approvals by workflow"
              value={workflowFilterId}
              onChange={(e) => onWorkflowFilterChange(e.target.value)}
              className="h-9 w-full rounded-lg border border-ivory-300 bg-white px-2.5 text-xs font-medium text-navy-900 focus:border-navy-900 focus:outline-none lg:max-w-[260px]"
            >
              <option value="">All workflows</option>
              {workflowOptions.map((wf) => (
                <option key={wf.id} value={wf.id}>
                  {wf.name}
                </option>
              ))}
            </select>
            {workflowLookupTruncated && (
              <p className="mt-1 text-[10px] text-ink-muted">
                Showing first 100 workflows in filter list.
              </p>
            )}
          </div>

          {mode === "history" && (
            <select
              aria-label="Filter execution history by status"
              value={statusFilter}
              onChange={(e) =>
                onStatusFilterChange(
                  e.target.value as AutomationExecutionStatus | ""
                )
              }
              className="h-9 w-full rounded-lg border border-ivory-300 bg-white px-2.5 text-xs font-medium text-navy-900 focus:border-navy-900 focus:outline-none lg:w-auto"
            >
              <option value="">All statuses</option>
              {AUTOMATION_EXECUTION_STATUSES.map((status) => (
                <option key={status} value={status}>
                  {EXECUTION_STATUS_LABELS[status]}
                </option>
              ))}
            </select>
          )}

          {hasActiveFilters && (
            <Button
              type="button"
              variant="ghost"
              size="sm"
              onClick={onClearFilters}
              className="h-9 justify-center text-ink-secondary sm:col-span-2 lg:col-span-1 lg:w-auto"
            >
              <X className="h-3.5 w-3.5" />
              Clear filters
            </Button>
          )}
        </div>

        <Button
          type="button"
          variant="outline"
          size="sm"
          disabled={loading}
          onClick={onRefresh}
          className="h-9 w-full sm:w-auto"
        >
          <RefreshCw className={`h-3.5 w-3.5 ${loading ? "animate-spin" : ""}`} />
          Refresh
        </Button>
      </div>

      {mode === "history" && (
        <div className="flex items-start gap-2 rounded-lg border border-ivory-200 bg-ivory-50/70 px-3.5 py-2.5 text-[11px] leading-relaxed text-ink-secondary">
          <Info className="mt-0.5 h-3.5 w-3.5 shrink-0 text-navy-700" />
          <p>
            Showing all server-paginated execution records. Approved high-risk runs are labeled{" "}
            <strong className="font-medium text-navy-900">Approved</strong>{" "}
            while remaining in <code className="rounded bg-ivory-100 px-1">pending</code>{" "}
            status; rejection reasons for cancelled runs appear inside{" "}
            <strong className="font-medium text-navy-900">Details</strong>.
          </p>
        </div>
      )}

      {/* Content */}
      {loading && executions.length === 0 ? (
        <LoadingBlock
          label={
            mode === "review"
              ? "Loading pending approvals..."
              : "Loading decision history..."
          }
        />
      ) : error ? (
        errorStatus === 403 ? (
          <ForbiddenBlock message={error} />
        ) : (
          <ErrorBlock
            title={
              mode === "review"
                ? "Could not load pending approvals"
                : "Could not load decision history"
            }
            message={error}
            onRetry={onRefresh}
          />
        )
      ) : executions.length === 0 ? (
        <EmptyBlock
          title={
            hasActiveFilters
              ? mode === "review"
                ? "No pending approvals for this workflow"
                : "No executions match your filters"
              : mode === "review"
                ? "All caught up"
                : "No execution records yet"
          }
          description={
            hasActiveFilters
              ? "Try clearing your filters to view the full list."
              : mode === "review"
                ? "No automation executions are currently awaiting approval."
                : "Execution decisions and run records will appear here."
          }
          action={
            hasActiveFilters ? (
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={onClearFilters}
              >
                Clear filters
              </Button>
            ) : mode === "review" && onSwitchToHistory ? (
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={onSwitchToHistory}
              >
                View decision history
              </Button>
            ) : undefined
          }
        />
      ) : (
        <div className="space-y-4">
          {loading && (
            <div
              role="status"
              aria-live="polite"
              className="flex items-center gap-2 rounded-lg border border-ivory-200 bg-ivory-50 px-3 py-2 text-xs text-ink-secondary"
            >
              <RefreshCw className="h-3.5 w-3.5 animate-spin text-navy-700" />
              Updating approvals...
            </div>
          )}

          {/* Desktop Table */}
          <div
            className={`hidden overflow-hidden rounded-xl border border-ivory-200 bg-white transition-opacity md:block ${
              loading ? "opacity-60" : ""
            }`}
          >
            <div className="overflow-x-auto">
              <table className="w-full text-left text-sm">
                <thead className="border-b border-ivory-200 bg-ivory-50 text-[11px] font-semibold uppercase tracking-wide text-ink-muted">
                  <tr>
                    <th scope="col" className="px-4 py-3">
                      Workflow
                    </th>
                    <th scope="col" className="px-4 py-3">
                      {mode === "history" ? "Status" : "Risk & Policy"}
                    </th>
                    {mode === "history" && (
                      <th scope="col" className="px-4 py-3">
                        Risk
                      </th>
                    )}
                    <th scope="col" className="px-4 py-3">
                      Requested By
                    </th>
                    <th scope="col" className="px-4 py-3">
                      Created
                    </th>
                    <th scope="col" className="px-4 py-3 text-right">
                      Actions
                    </th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-ivory-100">
                  {executions.map((ex) => {
                    const awaiting =
                      ex.status === "awaiting_approval" && ex.requires_approval;
                    const isSelf =
                      ex.requested_by !== null &&
                      ex.requested_by === currentUserId;
                    const isApprovedPending =
                      ex.status === "pending" && ex.approved_at !== null;
                    const isRejected =
                      ex.status === "cancelled" && ex.requires_approval;
                    const rowBusy = decidingId !== null;

                    return (
                      <tr
                        key={ex.id}
                        className="transition-colors hover:bg-ivory-50/60"
                      >
                        <td className="max-w-[260px] px-4 py-3.5 align-top">
                          <Link
                            href={`/app/automations/${ex.workflow_id}`}
                            className="block font-medium text-navy-900 [overflow-wrap:anywhere] hover:text-accent-orange"
                          >
                            {resolveWorkflowLabel(ex.workflow_id)}
                          </Link>
                          <div className="mt-1 flex flex-wrap items-center gap-1.5">
                            <span className="font-mono text-[11px] text-ink-muted">
                              {shortId(ex.id)}
                            </span>
                            {ex.trigger_event_id && (
                              <span className="truncate rounded bg-ivory-100 px-1.5 py-0.5 font-mono text-[10px] text-ink-secondary">
                                {ex.trigger_event_id}
                              </span>
                            )}
                          </div>
                        </td>

                        <td className="px-4 py-3.5 align-top">
                          {mode === "history" ? (
                            <div className="flex flex-wrap items-center gap-1.5">
                              <ExecutionStatusBadge status={ex.status} />
                              {isApprovedPending && (
                                <Badge
                                  variant="sage"
                                  className="text-[10.5px] font-medium"
                                >
                                  Approved
                                </Badge>
                              )}
                              {isRejected && (
                                <span className="text-[10.5px] text-ink-muted">
                                  See rejection log
                                </span>
                              )}
                            </div>
                          ) : (
                            <div className="space-y-1">
                              <div className="flex flex-wrap items-center gap-1.5">
                                <RiskLevelBadge riskLevel={ex.risk_level} />
                                {isSelf && (
                                  <Badge
                                    variant="amber"
                                    className="text-[10.5px] font-medium"
                                  >
                                    Requested by you
                                  </Badge>
                                )}
                              </div>
                              {isSelf && (
                                <p className="text-[11px] text-ink-muted">
                                  Needs another reviewer to approve
                                </p>
                              )}
                            </div>
                          )}
                        </td>

                        {mode === "history" && (
                          <td className="px-4 py-3.5 align-top">
                            <RiskLevelBadge riskLevel={ex.risk_level} />
                          </td>
                        )}

                        <td className="max-w-[190px] px-4 py-3.5 align-top text-xs text-ink-secondary [overflow-wrap:anywhere]">
                          {resolveUserLabel(ex.requested_by)}
                        </td>

                        <td className="px-4 py-3.5 align-top text-xs whitespace-nowrap text-ink-muted tabular-nums">
                          {formatAutomationTimestamp(ex.created_at)}
                        </td>

                        <td className="px-4 py-3.5 align-top text-right">
                          <div className="inline-flex flex-wrap items-center justify-end gap-1.5">
                            <Button
                              type="button"
                              variant="outline"
                              size="sm"
                              onClick={() => onReview(ex)}
                              className="h-8"
                            >
                              <Eye className="h-3.5 w-3.5" />
                              {mode === "review" ? "Review" : "Details"}
                            </Button>

                            {canReview && awaiting && (
                              <>
                                <Button
                                  type="button"
                                  size="sm"
                                  disabled={isSelf || rowBusy}
                                  onClick={() => onApprove(ex)}
                                  title={
                                    isSelf
                                      ? "You cannot approve your own execution"
                                      : "Approve execution"
                                  }
                                  className="h-8"
                                >
                                  <CheckCircle2 className="h-3.5 w-3.5" />
                                  Approve
                                </Button>
                                <Button
                                  type="button"
                                  variant="outline"
                                  size="sm"
                                  disabled={rowBusy}
                                  onClick={() => onReject(ex)}
                                  className="h-8 border-status-crimson/35 text-status-crimson hover:bg-status-crimson-soft"
                                >
                                  <XCircle className="h-3.5 w-3.5" />
                                  Reject
                                </Button>
                              </>
                            )}
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>

          {/* Mobile Cards */}
          <div
            className={`space-y-3 transition-opacity md:hidden ${
              loading ? "opacity-60" : ""
            }`}
          >
            {executions.map((ex) => {
              const awaiting =
                ex.status === "awaiting_approval" && ex.requires_approval;
              const isSelf =
                ex.requested_by !== null && ex.requested_by === currentUserId;
              const isApprovedPending =
                ex.status === "pending" && ex.approved_at !== null;
              const isRejected =
                ex.status === "cancelled" && ex.requires_approval;
              const rowBusy = decidingId !== null;

              return (
                <article
                  key={ex.id}
                  className="space-y-3 rounded-xl border border-ivory-200 bg-white p-4"
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <Link
                        href={`/app/automations/${ex.workflow_id}`}
                        className="block text-sm font-semibold text-navy-900 [overflow-wrap:anywhere] hover:text-accent-orange"
                      >
                        {resolveWorkflowLabel(ex.workflow_id)}
                      </Link>
                      <p className="mt-0.5 font-mono text-[11px] text-ink-muted">
                        {shortId(ex.id)}
                      </p>
                    </div>
                    <ExecutionStatusBadge status={ex.status} />
                  </div>

                  <div className="flex flex-wrap items-center gap-1.5 border-t border-ivory-100 pt-2.5">
                    <RiskLevelBadge riskLevel={ex.risk_level} />
                    {isApprovedPending && (
                      <Badge variant="sage" className="text-[11px] font-medium">
                        Approved
                      </Badge>
                    )}
                    {isSelf && awaiting && (
                      <Badge variant="amber" className="text-[11px] font-medium">
                        Requested by you
                      </Badge>
                    )}
                    {isRejected && (
                      <span className="text-[11px] text-ink-muted">
                        See rejection log
                      </span>
                    )}
                  </div>

                  {isSelf && awaiting && (
                    <div className="flex items-start gap-2 rounded-lg border border-ivory-200 bg-ivory-50 p-2.5 text-[11px] leading-relaxed text-ink-secondary">
                      <ShieldAlert className="mt-0.5 h-3.5 w-3.5 shrink-0 text-accent-orange" />
                      <span>
                        Another owner, admin, or manager must approve your request. You may reject it to cancel.
                      </span>
                    </div>
                  )}

                  <div className="space-y-1 text-xs text-ink-secondary">
                    <p className="[overflow-wrap:anywhere]">
                      <span className="text-ink-muted">Requested by:</span>{" "}
                      {resolveUserLabel(ex.requested_by)}
                    </p>
                    {ex.trigger_event_id && (
                      <p className="[overflow-wrap:anywhere]">
                        <span className="text-ink-muted">Event ID:</span>{" "}
                        <span className="font-mono text-[11px]">
                          {ex.trigger_event_id}
                        </span>
                      </p>
                    )}
                    <p className="text-[11px] text-ink-muted tabular-nums">
                      Created {formatAutomationTimestamp(ex.created_at)}
                    </p>
                  </div>

                  <div className="space-y-2 border-t border-ivory-100 pt-3">
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      onClick={() => onReview(ex)}
                      className="h-10 w-full"
                    >
                      <Eye className="h-3.5 w-3.5" />
                      {mode === "review" ? "Review details" : "Inspect details"}
                    </Button>

                    {canReview && awaiting && (
                      <div className="grid grid-cols-1 gap-2 min-[360px]:grid-cols-2">
                        <Button
                          type="button"
                          size="sm"
                          disabled={isSelf || rowBusy}
                          onClick={() => onApprove(ex)}
                          className="h-10 w-full"
                        >
                          <CheckCircle2 className="h-3.5 w-3.5" />
                          Approve
                        </Button>
                        <Button
                          type="button"
                          variant="outline"
                          size="sm"
                          disabled={rowBusy}
                          onClick={() => onReject(ex)}
                          className="h-10 w-full border-status-crimson/35 text-status-crimson hover:bg-status-crimson-soft"
                        >
                          <XCircle className="h-3.5 w-3.5" />
                          Reject
                        </Button>
                      </div>
                    )}
                  </div>
                </article>
              );
            })}
          </div>

          <CrmPagination
            total={total}
            page={page}
            pageSize={pageSize}
            label={mode === "review" ? "pending approvals" : "executions"}
            disabled={loading}
            onPageChange={onPageChange}
          />
        </div>
      )}
    </div>
  );
}
