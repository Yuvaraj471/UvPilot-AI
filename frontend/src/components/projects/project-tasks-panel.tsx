"use client";

import * as React from "react";
import { Plus, RefreshCw, Search, Trash2, X } from "lucide-react";
import { ConfirmDialog } from "@/components/crm/crm-badges";
import { CrmPagination } from "@/components/crm/crm-pagination";
import {
  PriorityBadge,
  TASK_STATUS_LABELS,
  TaskStatusBadge,
} from "@/components/projects/projects-badges";
import { TaskFormSheet } from "@/components/projects/task-form-sheet";
import {
  EmptyBlock,
  ErrorBlock,
  ForbiddenBlock,
  TableSkeleton,
} from "@/components/app/state-blocks";
import { Button } from "@/components/ui/button";
import { useToast } from "@/components/ui/toast";
import { ApiError, backendApi } from "@/lib/api-client";
import { formatShortDate } from "@/lib/date-ranges";
import type { MemberRole, TeamMemberResponse } from "@/types/api";
import {
  TASK_STATUSES,
  type ProjectResponse,
  type TaskListResponse,
  type TaskResponse,
  type TaskStatus,
} from "@/types/projects";
import { cn } from "@/lib/utils";

const PAGE_SIZE = 20;

export interface TaskSummarySnapshot {
  total: number;
  statusCounts: Record<TaskStatus, number> | null;
}

interface ProjectTasksPanelProps {
  organizationId: string;
  project: ProjectResponse;
  role: MemberRole | null;
  members: TeamMemberResponse[];
  projectsLookup: ProjectResponse[];
  projectsMap: Record<string, string>;
  projectsHasMore?: boolean;
  onSummaryChange?: (summary: TaskSummarySnapshot | null) => void;
  openCreateSignal?: number;
}

export function ProjectTasksPanel({
  organizationId,
  project,
  role,
  members,
  projectsLookup,
  projectsMap,
  projectsHasMore = false,
  onSummaryChange,
  openCreateSignal = 0,
}: ProjectTasksPanelProps) {
  const { toast } = useToast();
  const canModify = role === "owner" || role === "admin" || role === "manager";
  const canDelete = role === "owner" || role === "admin";

  const [tasks, setTasks] = React.useState<TaskResponse[]>([]);
  const [total, setTotal] = React.useState(0);
  const [page, setPage] = React.useState(1);
  const [searchInput, setSearchInput] = React.useState("");
  const [appliedSearch, setAppliedSearch] = React.useState("");
  const [statusFilter, setStatusFilter] = React.useState<TaskStatus | "">("");

  const [loading, setLoading] = React.useState(true);
  const [error, setError] = React.useState<string | null>(null);
  const [errorStatus, setErrorStatus] = React.useState<number | null>(null);
  const [feedback, setFeedback] = React.useState<string | null>(null);

  const [sheetOpen, setSheetOpen] = React.useState(false);
  const [editingTask, setEditingTask] = React.useState<TaskResponse | null>(null);

  const [deleteTarget, setDeleteTarget] = React.useState<TaskResponse | null>(null);
  const [deleteBusy, setDeleteBusy] = React.useState(false);
  const [deleteError, setDeleteError] = React.useState<string | null>(null);

  const reqRef = React.useRef(0);
  const abortRef = React.useRef<AbortController | null>(null);
  const deleteSeqRef = React.useRef(0);
  const currentOrgIdRef = React.useRef(organizationId);
  const canDeleteRef = React.useRef(canDelete);
  React.useEffect(() => {
    currentOrgIdRef.current = organizationId;
    canDeleteRef.current = canDelete;
  });

  const membersMap = React.useMemo(() => {
    const map: Record<string, string> = {};
    for (const m of members) {
      map[m.user_id] = m.email;
    }
    return map;
  }, [members]);

  // Allow parent Project Detail header button ("Add Task") to open the sheet.
  React.useEffect(() => {
    if (openCreateSignal > 0 && canModify) {
      setFeedback(null);
      setEditingTask(null);
      setSheetOpen(true);
    }
  }, [openCreateSignal, canModify]);

  const fetchTasks = React.useCallback(
    async (
      orgId: string,
      opts: { search: string; status: TaskStatus | ""; page: number }
    ) => {
      abortRef.current?.abort();
      const controller = new AbortController();
      abortRef.current = controller;
      const reqId = ++reqRef.current;

      setTasks([]);
      setTotal(0);
      setLoading(true);
      setError(null);
      setErrorStatus(null);

      try {
        const params = new URLSearchParams({
          project_id: project.id,
          skip: String((opts.page - 1) * PAGE_SIZE),
          limit: String(PAGE_SIZE),
        });
        if (opts.search.trim()) params.set("search", opts.search.trim());
        if (opts.status) params.set("status", opts.status);

        const res = await backendApi<TaskListResponse>(
          `/tasks?${params.toString()}`,
          { organizationId: orgId, signal: controller.signal }
        );
        if (controller.signal.aborted || reqId !== reqRef.current) return;

        setTasks(res.items);
        setTotal(res.total);

        // Only emit unfiltered summary counts (and never guess counts on partial pages).
        if (!opts.search.trim() && !opts.status && onSummaryChange) {
          let counts: Record<TaskStatus, number> | null = null;
          if (opts.page === 1 && res.total <= res.items.length) {
            counts = {
              todo: 0,
              in_progress: 0,
              review: 0,
              completed: 0,
              cancelled: 0,
            };
            for (const item of res.items) {
              counts[item.status] += 1;
            }
          }
          onSummaryChange({ total: res.total, statusCounts: counts });
        }
      } catch (err) {
        if (err instanceof DOMException && err.name === "AbortError") return;
        if (reqId !== reqRef.current) return;
        setErrorStatus(err instanceof ApiError ? err.status : null);
        setError(
          err instanceof ApiError ? err.message : "Unable to load project tasks."
        );
        if (!opts.search.trim() && !opts.status) {
          onSummaryChange?.(null);
        }
      } finally {
        if (reqId === reqRef.current) setLoading(false);
      }
    },
    [project.id, onSummaryChange]
  );

  // Reset state cleanly on org or project change.
  React.useEffect(() => {
    deleteSeqRef.current += 1;
    setDeleteBusy(false);
    setSheetOpen(false);
    setEditingTask(null);
    setDeleteTarget(null);
    setDeleteError(null);
    setFeedback(null);
    setPage(1);
    setSearchInput("");
    setAppliedSearch("");
    setStatusFilter("");
    return () => abortRef.current?.abort();
  }, [organizationId, project.id]);

  const prevCanModifyRef = React.useRef(canModify);
  // Close open Create/Edit task sheets on modify-permission revocation, while preserving staff read-only View.
  React.useEffect(() => {
    const revoked = prevCanModifyRef.current && !canModify;
    prevCanModifyRef.current = canModify;
    if (revoked || (!canModify && sheetOpen && !editingTask)) {
      setSheetOpen(false);
      setEditingTask(null);
    }
  }, [canModify, sheetOpen, editingTask]);

  // Immediately close open Delete dialog and invalidate in-flight delete when delete permission is revoked.
  React.useEffect(() => {
    if (!canDelete) {
      deleteSeqRef.current += 1;
      setDeleteBusy(false);
      setDeleteTarget(null);
      setDeleteError(null);
    }
  }, [canDelete]);

  React.useEffect(() => {
    void fetchTasks(organizationId, {
      search: appliedSearch,
      status: statusFilter,
      page,
    });
  }, [organizationId, appliedSearch, statusFilter, page, fetchTasks]);

  const handleSearchSubmit = (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    setPage(1);
    setAppliedSearch(searchInput.trim());
  };

  const handleClearFilters = () => {
    setSearchInput("");
    setAppliedSearch("");
    setStatusFilter("");
    setPage(1);
  };

  const handleDeleteConfirm = async () => {
    if (!deleteTarget || !canDelete) return;
    const submitOrgId = organizationId;
    const submitSeq = ++deleteSeqRef.current;
    const isStale = () =>
      submitSeq !== deleteSeqRef.current ||
      currentOrgIdRef.current !== submitOrgId ||
      !canDeleteRef.current;

    setDeleteBusy(true);
    setDeleteError(null);
    try {
      await backendApi<void>(`/tasks/${deleteTarget.id}`, {
        method: "DELETE",
        organizationId: submitOrgId,
      });
      if (isStale()) return;
      const deletedTitle = deleteTarget.title;
      setDeleteTarget(null);
      setSheetOpen(false);
      setEditingTask(null);
      setFeedback(`Task "${deletedTitle}" deleted.`);
      void fetchTasks(submitOrgId, {
        search: appliedSearch,
        status: statusFilter,
        page,
      });
    } catch (err) {
      if (isStale()) return;
      setDeleteError(
        err instanceof ApiError ? err.message : "Could not delete task right now."
      );
    } finally {
      if (!isStale()) {
        setDeleteBusy(false);
      }
    }
  };

  const hasFilters = Boolean(appliedSearch.trim() || statusFilter);

  const projectOptions = React.useMemo(() => {
    if (projectsLookup.some((p) => p.id === project.id)) return projectsLookup;
    return [project, ...projectsLookup];
  }, [projectsLookup, project]);

  return (
    <section
      aria-labelledby="project-tasks-heading"
      className="space-y-4 rounded-xl border border-ivory-200 bg-white p-4 sm:p-5"
    >
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="min-w-0">
          <h2
            id="project-tasks-heading"
            className="text-base font-semibold text-navy-900"
          >
            Project Tasks
          </h2>
          <p className="mt-0.5 text-xs text-ink-muted">
            Tasks linked to this project, ordered newest first.
          </p>
        </div>

        <div className="flex w-full items-center gap-2 sm:w-auto">
          <Button
            type="button"
            variant="outline"
            size="sm"
            disabled={loading}
            onClick={() =>
              void fetchTasks(organizationId, {
                search: appliedSearch,
                status: statusFilter,
                page,
              })
            }
            className="h-10 flex-1 sm:h-9 sm:flex-none"
          >
            <RefreshCw className={cn("h-3.5 w-3.5 shrink-0", loading && "animate-spin")} />
            Refresh
          </Button>
          {canModify && (
            <Button
              type="button"
              variant="default"
              size="sm"
              onClick={() => {
                setFeedback(null);
                setEditingTask(null);
                setSheetOpen(true);
              }}
              className="h-10 flex-1 sm:h-9 sm:flex-none"
            >
              <Plus className="h-4 w-4 shrink-0" />
              Add Task
            </Button>
          )}
        </div>
      </div>

      {feedback && (
        <div
          role="status"
          aria-live="polite"
          className="flex items-start justify-between gap-2 rounded-lg border border-status-sage/25 bg-status-sage-soft/75 px-3.5 py-2.5 text-xs text-status-sage sm:items-center"
        >
          <span className="min-w-0 break-words">{feedback}</span>
          <button
            type="button"
            aria-label="Dismiss notification"
            onClick={() => setFeedback(null)}
            className="shrink-0 cursor-pointer rounded p-0.5 hover:bg-white/60"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      )}

      {/* Search & Status Filters */}
      <div className="space-y-3 rounded-xl border border-ivory-200 bg-ivory-50/50 p-3">
        <form onSubmit={handleSearchSubmit} className="flex flex-col gap-2 sm:flex-row">
          <div className="relative min-w-0 flex-1">
            <Search className="pointer-events-none absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 text-ink-muted" />
            <input
              type="search"
              aria-label="Search project tasks by title"
              value={searchInput}
              onChange={(e) => setSearchInput(e.target.value)}
              placeholder="Search tasks by title..."
              maxLength={150}
              className="h-10 w-full min-w-0 rounded-lg border border-ivory-300 bg-white pr-3 pl-9 text-sm text-navy-900 placeholder:text-ink-muted/70 focus:border-navy-900"
            />
          </div>
          <div className="flex w-full items-center gap-2 sm:w-auto">
            <Button
              type="submit"
              variant="default"
              size="sm"
              className="h-10 flex-1 px-4 sm:flex-none"
            >
              Search
            </Button>
            {hasFilters && (
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={handleClearFilters}
                className="h-10 flex-1 sm:flex-none"
              >
                Clear
              </Button>
            )}
          </div>
        </form>

        <div
          role="group"
          aria-label="Filter project tasks by status"
          className="flex flex-wrap items-center gap-1.5"
        >
          <button
            type="button"
            aria-pressed={!statusFilter}
            onClick={() => {
              setStatusFilter("");
              setPage(1);
            }}
            className={cn(
              "shrink-0 rounded-lg px-3 py-1.5 text-xs font-medium transition-colors cursor-pointer",
              !statusFilter
                ? "bg-navy-900 text-ivory-50"
                : "border border-ivory-200 bg-white text-ink-secondary hover:text-navy-900"
            )}
          >
            All
          </button>
          {TASK_STATUSES.map((s) => (
            <button
              key={s}
              type="button"
              aria-pressed={statusFilter === s}
              onClick={() => {
                setStatusFilter(s);
                setPage(1);
              }}
              className={cn(
                "shrink-0 rounded-lg px-3 py-1.5 text-xs font-medium transition-colors cursor-pointer",
                statusFilter === s
                  ? "bg-navy-900 text-ivory-50"
                  : "border border-ivory-200 bg-white text-ink-secondary hover:text-navy-900"
              )}
            >
              {TASK_STATUS_LABELS[s]}
            </button>
          ))}
        </div>
      </div>

      {error &&
        (errorStatus === 403 ? (
          <ForbiddenBlock message={error} />
        ) : (
          <ErrorBlock
            title="Could not load tasks"
            message={error}
            onRetry={() =>
              void fetchTasks(organizationId, {
                search: appliedSearch,
                status: statusFilter,
                page,
              })
            }
          />
        ))}

      {loading ? (
        <TableSkeleton rows={5} columns={4} />
      ) : error ? null : tasks.length === 0 ? (
        <EmptyBlock
          title={
            total > 0 && page > 1
              ? "No tasks on this page"
              : hasFilters
                ? "No matching tasks found"
                : "No tasks yet"
          }
          description={
            total > 0 && page > 1
              ? "The current page is beyond the available results."
              : hasFilters
                ? "Try clearing your search or choosing another status filter."
                : canModify
                  ? "Add the first task to start tracking work inside this project."
                  : "No tasks have been added to this project yet."
          }
          action={
            total > 0 && page > 1 ? (
              <Button variant="outline" size="sm" onClick={() => setPage(1)}>
                Go to page 1
              </Button>
            ) : hasFilters ? (
              <Button variant="outline" size="sm" onClick={handleClearFilters}>
                Clear filters
              </Button>
            ) : canModify ? (
              <Button
                size="sm"
                onClick={() => {
                  setEditingTask(null);
                  setSheetOpen(true);
                }}
              >
                <Plus className="h-4 w-4" />
                Add Task
              </Button>
            ) : undefined
          }
        />
      ) : (
        <>
          {/* Desktop Table */}
          <div className="hidden overflow-x-auto rounded-xl border border-ivory-200 md:block">
            <table className="w-full border-collapse text-left text-xs">
              <thead>
                <tr className="border-b border-ivory-200 bg-ivory-50/80 text-[11px] font-medium text-ink-muted">
                  <th className="px-4 py-3">Task</th>
                  <th className="px-4 py-3">Status</th>
                  <th className="px-4 py-3">Priority</th>
                  <th className="px-4 py-3">Due Date</th>
                  <th className="px-4 py-3">Assigned To</th>
                  <th className="px-4 py-3 text-right">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-ivory-200/70">
                {tasks.map((task) => (
                  <tr key={task.id} className="hover:bg-ivory-50/50">
                    <td className="max-w-[260px] px-4 py-3.5">
                      <button
                        type="button"
                        onClick={() => {
                          setEditingTask(task);
                          setSheetOpen(true);
                        }}
                        className="cursor-pointer break-words text-left font-semibold text-navy-900 hover:underline"
                      >
                        {task.title}
                      </button>
                    </td>
                    <td className="px-4 py-3.5">
                      <TaskStatusBadge status={task.status} />
                    </td>
                    <td className="px-4 py-3.5">
                      <PriorityBadge priority={task.priority} />
                    </td>
                    <td className="whitespace-nowrap px-4 py-3.5 text-ink-secondary">
                      {formatShortDate(task.due_date)}
                    </td>
                    <td className="max-w-[180px] break-all px-4 py-3.5 text-ink-secondary">
                      {task.assigned_to
                        ? membersMap[task.assigned_to] ?? "Team member"
                        : "Unassigned"}
                    </td>
                    <td className="whitespace-nowrap px-4 py-3.5 text-right">
                      <div className="inline-flex items-center gap-3">
                        <button
                          type="button"
                          onClick={() => {
                            setEditingTask(task);
                            setSheetOpen(true);
                          }}
                          className="cursor-pointer font-medium text-navy-900 hover:underline"
                        >
                          {canModify ? "Edit" : "View"}
                        </button>
                        {canDelete && (
                          <button
                            type="button"
                            aria-label={`Delete task ${task.title}`}
                            onClick={() => {
                              setDeleteError(null);
                              setDeleteTarget(task);
                            }}
                            className="cursor-pointer rounded p-1 text-status-crimson hover:bg-status-crimson-soft"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        )}
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          {/* Mobile Cards */}
          <div className="space-y-2.5 md:hidden">
            {tasks.map((task) => (
              <div
                key={task.id}
                className="min-w-0 overflow-hidden rounded-xl border border-ivory-200 bg-ivory-50/40 p-3.5"
              >
                <div className="flex items-start justify-between gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      setEditingTask(task);
                      setSheetOpen(true);
                    }}
                    className="min-w-0 flex-1 cursor-pointer break-words text-left text-sm font-semibold text-navy-900 hover:underline"
                  >
                    {task.title}
                  </button>
                  <span className="shrink-0">
                    <TaskStatusBadge status={task.status} />
                  </span>
                </div>

                <div className="mt-2 flex flex-wrap items-center gap-2 text-[11px] text-ink-muted">
                  <PriorityBadge priority={task.priority} />
                  <span>Due {formatShortDate(task.due_date)}</span>
                </div>

                <div className="mt-3 flex flex-wrap items-center justify-between gap-x-3 gap-y-2 border-t border-ivory-200 pt-2.5 text-[11px]">
                  <span className="min-w-0 truncate text-ink-muted">
                    {task.assigned_to
                      ? membersMap[task.assigned_to] ?? "Team member"
                      : "Unassigned"}
                  </span>
                  <div className="flex shrink-0 items-center gap-3">
                    <button
                      type="button"
                      onClick={() => {
                        setEditingTask(task);
                        setSheetOpen(true);
                      }}
                      className="cursor-pointer font-medium text-navy-900 hover:underline"
                    >
                      {canModify ? "Edit" : "View"}
                    </button>
                    {canDelete && (
                      <button
                        type="button"
                        aria-label={`Delete task ${task.title}`}
                        onClick={() => {
                          setDeleteError(null);
                          setDeleteTarget(task);
                        }}
                        className="cursor-pointer font-medium text-status-crimson hover:underline"
                      >
                        Delete
                      </button>
                    )}
                  </div>
                </div>
              </div>
            ))}
          </div>

          <CrmPagination
            total={total}
            page={page}
            pageSize={PAGE_SIZE}
            label="tasks"
            disabled={loading}
            onPageChange={(nextPage) => setPage(nextPage)}
          />
        </>
      )}

      <TaskFormSheet
        open={sheetOpen}
        onOpenChange={setSheetOpen}
        organizationId={organizationId}
        members={members}
        projects={projectOptions}
        projectsMap={projectsMap}
        projectsHasMore={projectsHasMore}
        defaultProjectId={project.id}
        task={editingTask}
        readOnly={!canModify && Boolean(editingTask)}
        canSubmit={canModify}
        onRequestDelete={
          canDelete
            ? (target) => {
                setDeleteError(null);
                setDeleteTarget(target);
              }
            : undefined
        }
        onSaved={(saved) => {
          const moved = saved.project_id !== project.id;
          setFeedback(
            editingTask
              ? moved
                ? `Task "${saved.title}" moved to another project.`
                : `Task "${saved.title}" updated.`
              : `Task "${saved.title}" created.`
          );
          toast({
            variant: "success",
            title: editingTask
              ? moved
                ? "Task moved"
                : "Task updated"
              : "Task created",
            description: saved.title,
          });
          void fetchTasks(organizationId, {
            search: appliedSearch,
            status: statusFilter,
            page,
          });
        }}
      />

      <ConfirmDialog
        open={Boolean(deleteTarget)}
        onOpenChange={(next) => {
          if (!next) {
            setDeleteTarget(null);
            setDeleteError(null);
          }
        }}
        title="Delete this task?"
        description={
          deleteTarget
            ? `"${deleteTarget.title}" will be permanently deleted. This action cannot be undone.`
            : ""
        }
        confirmLabel="Delete Task"
        confirmVariant="destructive"
        busy={deleteBusy}
        error={deleteError}
        onConfirm={handleDeleteConfirm}
      />
    </section>
  );
}
