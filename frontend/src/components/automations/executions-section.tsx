"use client";

import Link from "next/link";
import { Play, RefreshCw, ShieldAlert, X } from "lucide-react";
import { CrmPagination } from "@/components/crm/crm-pagination";
import {
  ExecutionStatusBadge,
  RiskLevelBadge,
} from "@/components/automations/automation-badges";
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
  formatAttemptCount,
  formatAutomationTimestamp,
  isExecutionPotentiallyStale,
  shortId,
} from "@/lib/automation-helpers";
import {
  AUTOMATION_EXECUTION_STATUSES,
  type AutomationExecutionResponse,
  type AutomationExecutionStatus,
  type AutomationWorkflowResponse,
} from "@/types/automations";

interface ExecutionsSectionProps {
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
  canManage: boolean;
  hasActiveWorkflows: boolean;
  leaseTimeoutSeconds?: number | null;
  onWorkflowFilterChange: (workflowId: string) => void;
  onStatusFilterChange: (status: AutomationExecutionStatus | "") => void;
  onClearFilters: () => void;
  onPageChange: (nextPage: number) => void;
  onRefresh: () => void;
  onRunWorkflow: () => void;
}

export function ExecutionsSection({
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
  canManage,
  hasActiveWorkflows,
  leaseTimeoutSeconds = null,
  onWorkflowFilterChange,
  onStatusFilterChange,
  onClearFilters,
  onPageChange,
  onRefresh,
  onRunWorkflow,
}: ExecutionsSectionProps) {
  const hasActiveFilters = workflowFilterId !== "" || statusFilter !== "";

  function resolveWorkflowLabel(workflowId: string): string {
    return workflowMap.get(workflowId)?.name ?? `Workflow ${shortId(workflowId)}`;
  }

  function resolveRequesterLabel(requestedBy: string | null): string {
    if (!requestedBy) return "Scheduler / Event";
    return memberEmailMap.get(requestedBy) ?? shortId(requestedBy);
  }

  return (
    <div className="space-y-4">
      {/* Toolbar */}
      <div className="flex flex-col gap-3 rounded-xl border border-ivory-200 bg-white p-3.5 sm:p-4 lg:flex-row lg:items-center lg:justify-between">
        <div className="grid flex-1 grid-cols-1 gap-2.5 sm:grid-cols-2 lg:flex lg:flex-wrap lg:items-center">
          <div className="min-w-0">
            <select
              aria-label="Filter executions by workflow"
              value={workflowFilterId}
              onChange={(e) => onWorkflowFilterChange(e.target.value)}
              className="h-9 w-full rounded-lg border border-ivory-300 bg-white px-2.5 text-xs font-medium text-navy-900 focus:border-navy-900 focus:outline-none lg:max-w-[240px]"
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

          <select
            aria-label="Filter executions by status"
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

        <div className="flex flex-wrap items-center gap-2">
          <Button
            type="button"
            variant="outline"
            size="sm"
            disabled={loading}
            onClick={onRefresh}
            className="h-9 flex-1 sm:flex-none"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${loading ? "animate-spin" : ""}`} />
            Refresh
          </Button>
          {canManage && (
            <Button
              type="button"
              size="sm"
              disabled={!hasActiveWorkflows}
              onClick={onRunWorkflow}
              title={
                hasActiveWorkflows
                  ? "Request a workflow execution"
                  : "Create or activate a workflow first"
              }
              className="h-9 flex-1 sm:flex-none"
            >
              <Play className="h-3.5 w-3.5" />
              Run workflow
            </Button>
          )}
        </div>
      </div>

      {/* Content */}
      {loading && executions.length === 0 ? (
        <LoadingBlock label="Loading execution history..." />
      ) : error ? (
        errorStatus === 403 ? (
          <ForbiddenBlock message={error} />
        ) : (
          <ErrorBlock
            title="Could not load executions"
            message={error}
            onRetry={onRefresh}
          />
        )
      ) : executions.length === 0 ? (
        <EmptyBlock
          title={
            hasActiveFilters
              ? "No executions match your filters"
              : "No execution history yet"
          }
          description={
            hasActiveFilters
              ? "Try clearing the workflow or status filters to see all execution records."
              : "Execution records appear here when an owner, admin, or manager runs a workflow."
          }
          action={
            hasActiveFilters ? (
              <Button type="button" variant="outline" size="sm" onClick={onClearFilters}>
                Clear filters
              </Button>
            ) : canManage && hasActiveWorkflows ? (
              <Button type="button" size="sm" onClick={onRunWorkflow}>
                <Play className="h-3.5 w-3.5" />
                Run workflow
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
              Updating execution history...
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
                    <th className="px-4 py-3">Workflow</th>
                    <th className="px-4 py-3">Status</th>
                    <th className="px-4 py-3">Risk & Approval</th>
                    <th className="px-4 py-3">Event ID</th>
                    <th className="px-4 py-3">Requested By</th>
                    <th className="px-4 py-3">Created</th>
                    <th className="px-4 py-3 text-right">Action</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-ivory-100">
                  {executions.map((ex) => {
                    const needsReview =
                      ex.status === "awaiting_approval" && ex.requires_approval;
                    return (
                      <tr
                        key={ex.id}
                        className="transition-colors hover:bg-ivory-50/60"
                      >
                        <td className="max-w-[240px] px-4 py-3.5 align-top">
                          <Link
                            href={`/app/automations/${ex.workflow_id}`}
                            className="block font-medium text-navy-900 [overflow-wrap:anywhere] hover:text-accent-orange"
                          >
                            {resolveWorkflowLabel(ex.workflow_id)}
                          </Link>
                          <p className="mt-0.5 font-mono text-[11px] text-ink-muted">
                            {shortId(ex.id)}
                          </p>
                        </td>
                        <td className="px-4 py-3.5 align-top">
                          <div className="space-y-1">
                            <div className="flex flex-wrap items-center gap-1.5">
                              <ExecutionStatusBadge status={ex.status} />
                              {isExecutionPotentiallyStale(
                                ex,
                                leaseTimeoutSeconds
                              ) && (
                                <Badge
                                  variant="amber"
                                  title="Client-side heuristic based on started_at and backend lease_timeout_seconds. Check the summary card for authoritative stale count."
                                  className="text-[10px] font-medium"
                                >
                                  Potentially stale
                                </Badge>
                              )}
                            </div>
                            <p className="text-[11px] text-ink-muted tabular-nums">
                              Attempts:{" "}
                              {formatAttemptCount(
                                ex.attempt_count,
                                ex.max_attempts
                              )}
                            </p>
                            {ex.status === "pending" && ex.next_retry_at && (
                              <p className="text-[11px] text-status-amber tabular-nums">
                                Retry:{" "}
                                {formatAutomationTimestamp(ex.next_retry_at)}
                              </p>
                            )}
                          </div>
                        </td>
                        <td className="px-4 py-3.5 align-top">
                          <div className="flex flex-wrap items-center gap-1.5">
                            <RiskLevelBadge riskLevel={ex.risk_level} />
                            {ex.requires_approval && (
                              <Badge variant="default" className="text-[11px] font-medium">
                                <ShieldAlert className="h-3 w-3 text-accent-orange" />
                                Approval
                              </Badge>
                            )}
                          </div>
                        </td>
                        <td className="max-w-[180px] px-4 py-3.5 align-top text-xs text-ink-secondary">
                          {ex.trigger_event_id ? (
                            <span className="font-mono text-[11px] [overflow-wrap:anywhere]">
                              {ex.trigger_event_id}
                            </span>
                          ) : (
                            <span className="text-ink-muted">—</span>
                          )}
                        </td>
                        <td className="max-w-[180px] px-4 py-3.5 align-top text-xs text-ink-secondary [overflow-wrap:anywhere]">
                          {resolveRequesterLabel(ex.requested_by)}
                        </td>
                        <td className="px-4 py-3.5 align-top text-xs whitespace-nowrap text-ink-muted tabular-nums">
                          <p>{formatAutomationTimestamp(ex.created_at)}</p>
                          <p className="mt-0.5 text-[11px]">
                            Updated {formatAutomationTimestamp(ex.updated_at)}
                          </p>
                        </td>
                        <td className="px-4 py-3.5 align-top text-right">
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
          </div>

          {/* Mobile Cards */}
          <div
            className={`space-y-3 transition-opacity md:hidden ${
              loading ? "opacity-60" : ""
            }`}
          >
            {executions.map((ex) => {
              const needsReview =
                ex.status === "awaiting_approval" && ex.requires_approval;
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
                    <div className="flex shrink-0 flex-col items-end gap-1">
                      <ExecutionStatusBadge status={ex.status} />
                      {isExecutionPotentiallyStale(
                        ex,
                        leaseTimeoutSeconds
                      ) && (
                        <Badge
                          variant="amber"
                          title="Client-side heuristic based on started_at and backend lease_timeout_seconds."
                          className="text-[10px] font-medium"
                        >
                          Potentially stale
                        </Badge>
                      )}
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center gap-1.5 border-t border-ivory-100 pt-2.5">
                    <RiskLevelBadge riskLevel={ex.risk_level} />
                    {ex.requires_approval && (
                      <Badge variant="default" className="text-[11px] font-medium">
                        <ShieldAlert className="h-3 w-3 text-accent-orange" />
                        Approval required
                      </Badge>
                    )}
                  </div>

                  <div className="space-y-1 text-xs text-ink-secondary">
                    <p className="[overflow-wrap:anywhere]">
                      <span className="text-ink-muted">Requested by:</span>{" "}
                      {resolveRequesterLabel(ex.requested_by)}
                    </p>
                    {ex.trigger_event_id && (
                      <p className="[overflow-wrap:anywhere]">
                        <span className="text-ink-muted">Event ID:</span>{" "}
                        <span className="font-mono text-[11px]">
                          {ex.trigger_event_id}
                        </span>
                      </p>
                    )}
                    <p className="text-[11px] text-ink-secondary tabular-nums">
                      <span className="text-ink-muted">Attempts:</span>{" "}
                      {formatAttemptCount(ex.attempt_count, ex.max_attempts)}
                    </p>
                    {ex.status === "pending" && ex.next_retry_at && (
                      <p className="text-[11px] text-status-amber tabular-nums">
                        <span className="text-ink-muted">Next retry:</span>{" "}
                        {formatAutomationTimestamp(ex.next_retry_at)}
                      </p>
                    )}
                    <p className="text-[11px] text-ink-muted tabular-nums">
                      Created {formatAutomationTimestamp(ex.created_at)} ·
                      Updated {formatAutomationTimestamp(ex.updated_at)}
                    </p>
                  </div>

                  <div className="border-t border-ivory-100 pt-3">
                    <Button
                      asChild
                      variant={needsReview ? "accent" : "outline"}
                      size="sm"
                      className="h-10 w-full"
                    >
                      <Link href={`/app/automations/executions/${ex.id}`}>
                        {needsReview ? "Review & decide" : "Inspect execution"}
                      </Link>
                    </Button>
                  </div>
                </article>
              );
            })}
          </div>

          <CrmPagination
            total={total}
            page={page}
            pageSize={pageSize}
            label="executions"
            disabled={loading}
            onPageChange={onPageChange}
          />
        </div>
      )}
    </div>
  );
}
