"use client";

import Link from "next/link";
import {
  Edit3,
  Play,
  Plus,
  Power,
  PowerOff,
  RefreshCw,
  Search,
  X,
} from "lucide-react";
import { CrmPagination } from "@/components/crm/crm-pagination";
import {
  ActionPolicySummary,
  TriggerTypeBadge,
  WorkflowActiveBadge,
} from "@/components/automations/automation-badges";
import {
  EmptyBlock,
  ErrorBlock,
  ForbiddenBlock,
  LoadingBlock,
} from "@/components/app/state-blocks";
import { Button } from "@/components/ui/button";
import {
  TRIGGER_TYPE_LABELS,
  formatAutomationTimestamp,
  formatTriggerSummary,
} from "@/lib/automation-helpers";
import {
  AUTOMATION_TRIGGER_TYPES,
  type AutomationTriggerType,
  type AutomationWorkflowResponse,
} from "@/types/automations";

interface WorkflowsSectionProps {
  workflows: AutomationWorkflowResponse[];
  total: number;
  page: number;
  pageSize: number;
  loading: boolean;
  error: string | null;
  errorStatus: number | null;
  searchInput: string;
  triggerTypeFilter: AutomationTriggerType | "";
  isActiveFilter: "all" | "active" | "inactive";
  canManage: boolean;
  togglingId: string | null;
  onSearchChange: (value: string) => void;
  onTriggerTypeChange: (value: AutomationTriggerType | "") => void;
  onIsActiveChange: (value: "all" | "active" | "inactive") => void;
  onClearFilters: () => void;
  onPageChange: (nextPage: number) => void;
  onRefresh: () => void;
  onCreate: () => void;
  onEdit: (workflow: AutomationWorkflowResponse) => void;
  onRun: (workflow: AutomationWorkflowResponse) => void;
  onToggleActive: (workflow: AutomationWorkflowResponse) => void;
}

export function WorkflowsSection({
  workflows,
  total,
  page,
  pageSize,
  loading,
  error,
  errorStatus,
  searchInput,
  triggerTypeFilter,
  isActiveFilter,
  canManage,
  togglingId,
  onSearchChange,
  onTriggerTypeChange,
  onIsActiveChange,
  onClearFilters,
  onPageChange,
  onRefresh,
  onCreate,
  onEdit,
  onRun,
  onToggleActive,
}: WorkflowsSectionProps) {
  const hasActiveFilters =
    searchInput.trim().length > 0 ||
    triggerTypeFilter !== "" ||
    isActiveFilter !== "all";

  return (
    <div className="space-y-4">
      {/* Toolbar */}
      <div className="flex flex-col gap-3 rounded-xl border border-ivory-200 bg-white p-3.5 sm:p-4 lg:flex-row lg:items-center lg:justify-between">
        <div className="grid flex-1 grid-cols-1 gap-2.5 sm:grid-cols-2 lg:flex lg:flex-wrap lg:items-center">
          <div className="relative min-w-0 flex-1 sm:col-span-2 lg:max-w-xs">
            <Search className="pointer-events-none absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 text-ink-muted" />
            <input
              type="search"
              aria-label="Search workflows"
              value={searchInput}
              maxLength={150}
              onChange={(e) => onSearchChange(e.target.value)}
              placeholder="Search workflows by name..."
              className="h-9 w-full rounded-lg border border-ivory-300 bg-white pr-3 pl-9 text-sm text-navy-900 placeholder:text-ink-muted focus:border-navy-900 focus:outline-none"
            />
          </div>

          <select
            aria-label="Filter by trigger type"
            value={triggerTypeFilter}
            onChange={(e) =>
              onTriggerTypeChange(e.target.value as AutomationTriggerType | "")
            }
            className="h-9 w-full rounded-lg border border-ivory-300 bg-white px-2.5 text-xs font-medium text-navy-900 focus:border-navy-900 focus:outline-none lg:w-auto"
          >
            <option value="">All triggers</option>
            {AUTOMATION_TRIGGER_TYPES.map((type) => (
              <option key={type} value={type}>
                {TRIGGER_TYPE_LABELS[type]}
              </option>
            ))}
          </select>

          <select
            aria-label="Filter by workflow status"
            value={isActiveFilter}
            onChange={(e) =>
              onIsActiveChange(e.target.value as "all" | "active" | "inactive")
            }
            className="h-9 w-full rounded-lg border border-ivory-300 bg-white px-2.5 text-xs font-medium text-navy-900 focus:border-navy-900 focus:outline-none lg:w-auto"
          >
            <option value="all">All statuses</option>
            <option value="active">Active</option>
            <option value="inactive">Inactive</option>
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
              onClick={onCreate}
              className="h-9 flex-1 sm:flex-none"
            >
              <Plus className="h-3.5 w-3.5" />
              New workflow
            </Button>
          )}
        </div>
      </div>

      {/* Content */}
      {loading && workflows.length === 0 ? (
        <LoadingBlock label="Loading automation workflows..." />
      ) : error ? (
        errorStatus === 403 ? (
          <ForbiddenBlock message={error} />
        ) : (
          <ErrorBlock
            title="Could not load workflows"
            message={error}
            onRetry={onRefresh}
          />
        )
      ) : workflows.length === 0 ? (
        <EmptyBlock
          title={
            hasActiveFilters
              ? "No workflows match your filters"
              : "No automation workflows yet"
          }
          description={
            hasActiveFilters
              ? "Try adjusting your search or filter selections."
              : "Create your first workflow to configure manual, event, or scheduled automation rules."
          }
          action={
            hasActiveFilters ? (
              <Button type="button" variant="outline" size="sm" onClick={onClearFilters}>
                Clear filters
              </Button>
            ) : canManage ? (
              <Button type="button" size="sm" onClick={onCreate}>
                <Plus className="h-3.5 w-3.5" />
                New workflow
              </Button>
            ) : undefined
          }
        />
      ) : (
        <div className="space-y-4">
          {/* Desktop Table */}
          <div className="hidden overflow-hidden rounded-xl border border-ivory-200 bg-white md:block">
            <div className="overflow-x-auto">
              <table className="w-full text-left text-sm">
                <thead className="border-b border-ivory-200 bg-ivory-50 text-[11px] font-semibold uppercase tracking-wide text-ink-muted">
                  <tr>
                    <th className="px-4 py-3">Workflow</th>
                    <th className="px-4 py-3">Trigger</th>
                    <th className="px-4 py-3">Action & Policy</th>
                    <th className="px-4 py-3">Status</th>
                    <th className="px-4 py-3">Updated</th>
                    <th className="px-4 py-3 text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-ivory-100">
                  {workflows.map((wf) => {
                    const isToggling = togglingId === wf.id;
                    return (
                      <tr
                        key={wf.id}
                        className="transition-colors hover:bg-ivory-50/60"
                      >
                        <td className="max-w-[260px] px-4 py-3.5 align-top">
                          <Link
                            href={`/app/automations/${wf.id}`}
                            className="block font-medium text-navy-900 hover:text-accent-orange"
                          >
                            <span className="[overflow-wrap:anywhere]">{wf.name}</span>
                          </Link>
                          {wf.description && (
                            <p className="mt-0.5 line-clamp-2 text-xs text-ink-muted">
                              {wf.description}
                            </p>
                          )}
                        </td>
                        <td className="px-4 py-3.5 align-top">
                          <div className="space-y-1">
                            <TriggerTypeBadge triggerType={wf.trigger_type} />
                            <p className="max-w-[220px] text-xs leading-snug text-ink-secondary">
                              {formatTriggerSummary(wf.trigger_type, wf.trigger_config)}
                            </p>
                          </div>
                        </td>
                        <td className="px-4 py-3.5 align-top">
                          <ActionPolicySummary
                            workflowConfig={wf.workflow_config}
                            compact
                          />
                        </td>
                        <td className="px-4 py-3.5 align-top">
                          <WorkflowActiveBadge isActive={wf.is_active} />
                        </td>
                        <td className="px-4 py-3.5 align-top text-xs whitespace-nowrap text-ink-muted tabular-nums">
                          {formatAutomationTimestamp(wf.updated_at)}
                        </td>
                        <td className="px-4 py-3.5 align-top text-right">
                          <div className="inline-flex flex-wrap items-center justify-end gap-1.5">
                            <Button asChild variant="outline" size="sm" className="h-8">
                              <Link href={`/app/automations/${wf.id}`}>View</Link>
                            </Button>
                            {canManage && (
                              <>
                                {wf.is_active && (
                                  <Button
                                    type="button"
                                    variant="outline"
                                    size="sm"
                                    disabled={isToggling}
                                    onClick={() => onRun(wf)}
                                    title="Run workflow"
                                    className="h-8 px-2.5"
                                  >
                                    <Play className="h-3.5 w-3.5" />
                                    <span className="sr-only lg:not-sr-only">Run</span>
                                  </Button>
                                )}
                                <Button
                                  type="button"
                                  variant="outline"
                                  size="sm"
                                  disabled={isToggling}
                                  onClick={() => onEdit(wf)}
                                  aria-label={`Edit ${wf.name}`}
                                  className="h-8 px-2.5"
                                >
                                  <Edit3 className="h-3.5 w-3.5" />
                                </Button>
                                <Button
                                  type="button"
                                  variant="outline"
                                  size="sm"
                                  disabled={togglingId !== null}
                                  onClick={() => onToggleActive(wf)}
                                  aria-label={
                                    wf.is_active
                                      ? `Deactivate ${wf.name}`
                                      : `Activate ${wf.name}`
                                  }
                                  title={wf.is_active ? "Deactivate" : "Activate"}
                                  className="h-8 px-2.5"
                                >
                                  {wf.is_active ? (
                                    <PowerOff className="h-3.5 w-3.5 text-ink-secondary" />
                                  ) : (
                                    <Power className="h-3.5 w-3.5 text-status-sage" />
                                  )}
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
          <div className="space-y-3 md:hidden">
            {workflows.map((wf) => {
              const isToggling = togglingId === wf.id;
              return (
                <article
                  key={wf.id}
                  className="rounded-xl border border-ivory-200 bg-white p-4 space-y-3"
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <Link
                        href={`/app/automations/${wf.id}`}
                        className="block text-sm font-semibold text-navy-900 [overflow-wrap:anywhere] hover:text-accent-orange"
                      >
                        {wf.name}
                      </Link>
                      {wf.description && (
                        <p className="mt-0.5 text-xs text-ink-muted [overflow-wrap:anywhere]">
                          {wf.description}
                        </p>
                      )}
                    </div>
                    <WorkflowActiveBadge isActive={wf.is_active} />
                  </div>

                  <div className="space-y-2 border-t border-ivory-100 pt-2.5">
                    <div className="flex flex-wrap items-center gap-2">
                      <TriggerTypeBadge triggerType={wf.trigger_type} />
                      <span className="text-xs text-ink-secondary [overflow-wrap:anywhere]">
                        {formatTriggerSummary(wf.trigger_type, wf.trigger_config)}
                      </span>
                    </div>

                    <ActionPolicySummary
                      workflowConfig={wf.workflow_config}
                      compact
                    />

                    <p className="text-[11px] text-ink-muted tabular-nums">
                      Updated {formatAutomationTimestamp(wf.updated_at)}
                    </p>
                  </div>

                  <div className="flex flex-wrap gap-2 border-t border-ivory-100 pt-3">
                    <Button asChild variant="outline" size="sm" className="h-10 flex-1">
                      <Link href={`/app/automations/${wf.id}`}>View</Link>
                    </Button>
                    {canManage && (
                      <>
                        {wf.is_active && (
                          <Button
                            type="button"
                            variant="outline"
                            size="sm"
                            disabled={isToggling}
                            onClick={() => onRun(wf)}
                            className="h-10 flex-1"
                          >
                            <Play className="h-3.5 w-3.5" />
                            Run
                          </Button>
                        )}
                        <Button
                          type="button"
                          variant="outline"
                          size="sm"
                          disabled={isToggling}
                          onClick={() => onEdit(wf)}
                          className="h-10 flex-1"
                        >
                          <Edit3 className="h-3.5 w-3.5" />
                          Edit
                        </Button>
                        <Button
                          type="button"
                          variant="outline"
                          size="sm"
                          disabled={togglingId !== null}
                          onClick={() => onToggleActive(wf)}
                          className="h-10 w-full"
                        >
                          {wf.is_active ? (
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
                      </>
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
            label="workflows"
            disabled={loading}
            onPageChange={onPageChange}
          />
        </div>
      )}
    </div>
  );
}
