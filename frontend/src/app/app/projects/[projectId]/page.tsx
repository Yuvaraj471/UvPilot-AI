"use client";

import * as React from "react";
import Link from "next/link";
import { useParams, useRouter } from "next/navigation";
import {
  ArrowLeft,
  ArrowRight,
  CheckCircle2,
  Pencil,
  Plus,
  Sparkles,
  Trash2,
} from "lucide-react";
import { useSession } from "@/components/app/session-context";
import {
  ErrorBlock,
  ForbiddenBlock,
  LoadingBlock,
  PageHeaderSkeleton,
  PanelSkeleton,
} from "@/components/app/state-blocks";
import { ConfirmDialog } from "@/components/crm/crm-badges";
import {
  PriorityBadge,
  ProjectStatusBadge,
  TASK_STATUS_LABELS,
} from "@/components/projects/projects-badges";
import { ProjectFormSheet } from "@/components/projects/project-form-sheet";
import {
  ProjectTasksPanel,
  type TaskSummarySnapshot,
} from "@/components/projects/project-tasks-panel";
import { Breadcrumbs } from "@/components/ui/breadcrumbs";
import { Button } from "@/components/ui/button";
import { useToast } from "@/components/ui/toast";
import { ApiError, backendApi } from "@/lib/api-client";
import { formatDateTime, formatShortDate } from "@/lib/date-ranges";
import { computeTaskProgress } from "@/lib/projects-helpers";
import type { TeamMemberListResponse, TeamMemberResponse } from "@/types/api";
import type { ClientListResponse, ClientResponse } from "@/types/crm";
import {
  TASK_STATUSES,
  type ProjectListResponse,
  type ProjectResponse,
} from "@/types/projects";

export default function ProjectDetailPage() {
  const params = useParams<{ projectId: string }>();
  const router = useRouter();
  const { toast } = useToast();
  const projectId = params.projectId;

  const {
    activeOrg,
    activeRole,
    loadingOrgs,
    loadingRole,
    roleError,
    roleErrorStatus,
    switchingOrg,
    retryRoleVerification,
  } = useSession();

  const isVerifyingRole = loadingRole || switchingOrg;
  const roleUnavailable = Boolean(roleError || !activeRole);
  const roleReady = Boolean(activeOrg) && !isVerifyingRole && !roleUnavailable;

  const canModify =
    roleReady &&
    (activeRole === "owner" || activeRole === "admin" || activeRole === "manager");
  const canDelete =
    roleReady && (activeRole === "owner" || activeRole === "admin");

  const [project, setProject] = React.useState<ProjectResponse | null>(null);
  const [members, setMembers] = React.useState<TeamMemberResponse[]>([]);
  const [clients, setClients] = React.useState<ClientResponse[]>([]);
  const [clientsHasMore, setClientsHasMore] = React.useState(false);
  const [fallbackClientName, setFallbackClientName] = React.useState<string | null>(
    null
  );
  const [projectsLookup, setProjectsLookup] = React.useState<ProjectResponse[]>([]);
  const [projectsHasMore, setProjectsHasMore] = React.useState(false);

  const [loading, setLoading] = React.useState(true);
  const [error, setError] = React.useState<string | null>(null);
  const [errorStatus, setErrorStatus] = React.useState<number | null>(null);
  const [feedback, setFeedback] = React.useState<string | null>(null);
  const [taskSummary, setTaskSummary] = React.useState<TaskSummarySnapshot | null>(
    null
  );

  const [editOpen, setEditOpen] = React.useState(false);
  const [createTaskSignal, setCreateTaskSignal] = React.useState(0);
  const [deleteOpen, setDeleteOpen] = React.useState(false);
  const [deleteBusy, setDeleteBusy] = React.useState(false);
  const [deleteError, setDeleteError] = React.useState<string | null>(null);

  const reqRef = React.useRef(0);
  const abortRef = React.useRef<AbortController | null>(null);
  const deleteProjectSeqRef = React.useRef(0);
  const currentOrgIdRef = React.useRef<string | null>(activeOrg?.id ?? null);
  const canDeleteRef = React.useRef(canDelete);
  React.useEffect(() => {
    currentOrgIdRef.current = activeOrg?.id ?? null;
    canDeleteRef.current = canDelete;
  });

  const loadProject = React.useCallback(
    async (orgId: string) => {
      abortRef.current?.abort();
      const controller = new AbortController();
      abortRef.current = controller;
      const reqId = ++reqRef.current;

      setProject(null);
      setFallbackClientName(null);
      setTaskSummary(null);
      setLoading(true);
      setError(null);
      setErrorStatus(null);

      try {
        const [projRes, membersRes, clientsRes, projectsRes] = await Promise.all([
          backendApi<ProjectResponse>(`/projects/${projectId}`, {
            organizationId: orgId,
            signal: controller.signal,
          }),
          backendApi<TeamMemberListResponse>(`/organizations/${orgId}/members`, {
            organizationId: orgId,
            signal: controller.signal,
          }).catch(() => ({ members: [], total: 0 })),
          backendApi<ClientListResponse>("/clients?limit=100", {
            organizationId: orgId,
            signal: controller.signal,
          }).catch(() => ({ items: [], total: 0, skip: 0, limit: 100 })),
          backendApi<ProjectListResponse>("/projects?limit=100", {
            organizationId: orgId,
            signal: controller.signal,
          }).catch(() => ({ items: [], total: 0, skip: 0, limit: 100 })),
        ]);

        if (controller.signal.aborted || reqId !== reqRef.current) return;
        setProject(projRes);
        setMembers(membersRes.members);
        setClients(clientsRes.items);
        setClientsHasMore(clientsRes.total > clientsRes.items.length);
        setProjectsLookup(projectsRes.items);
        setProjectsHasMore(projectsRes.total > projectsRes.items.length);

        if (
          projRes.client_id &&
          !clientsRes.items.some((c) => c.id === projRes.client_id)
        ) {
          void backendApi<ClientResponse>(`/clients/${projRes.client_id}`, {
            organizationId: orgId,
            signal: controller.signal,
          })
            .then((client) => {
              if (controller.signal.aborted || reqId !== reqRef.current) return;
              setFallbackClientName(client.name);
            })
            .catch(() => {
              // Keep safe fallback label "Customer"
            });
        }
      } catch (err) {
        if (err instanceof DOMException && err.name === "AbortError") return;
        if (reqId !== reqRef.current) return;
        setErrorStatus(err instanceof ApiError ? err.status : null);
        setError(
          err instanceof ApiError ? err.message : "Unable to load project details."
        );
      } finally {
        if (reqId === reqRef.current) setLoading(false);
      }
    },
    [projectId]
  );

  // Immediately close Edit Project sheet when modify permission is revoked.
  React.useEffect(() => {
    if (!canModify) {
      setEditOpen(false);
    }
  }, [canModify]);

  // Immediately close Delete Project dialog and invalidate in-flight delete when delete permission is revoked.
  React.useEffect(() => {
    if (!canDelete) {
      deleteProjectSeqRef.current += 1;
      setDeleteBusy(false);
      setDeleteOpen(false);
      setDeleteError(null);
    }
  }, [canDelete]);

  React.useEffect(() => {
    deleteProjectSeqRef.current += 1;
    setDeleteBusy(false);
    setEditOpen(false);
    setDeleteOpen(false);
    setDeleteError(null);
    setFeedback(null);
    setTaskSummary(null);
    setCreateTaskSignal(0);
    if (!activeOrg || !roleReady) {
      abortRef.current?.abort();
      return;
    }
    void loadProject(activeOrg.id);
    return () => abortRef.current?.abort();
  }, [activeOrg, roleReady, loadProject]);

  const projectClientId = project?.client_id ?? null;
  const clientsMap = React.useMemo(() => {
    const map: Record<string, string> = {};
    if (projectClientId && fallbackClientName) {
      map[projectClientId] = fallbackClientName;
    }
    for (const c of clients) map[c.id] = c.name;
    return map;
  }, [clients, projectClientId, fallbackClientName]);

  const projectsMap = React.useMemo(() => {
    const map: Record<string, string> = {};
    for (const p of projectsLookup) map[p.id] = p.name;
    if (project) map[project.id] = project.name;
    return map;
  }, [projectsLookup, project]);

  const assigneeEmail = React.useMemo(() => {
    if (!project?.assigned_to) return "Unassigned";
    return (
      members.find((m) => m.user_id === project.assigned_to)?.email ?? "Team member"
    );
  }, [project, members]);

  const handleDeleteProject = async () => {
    if (!activeOrg || !project || !canDelete) return;
    const submitOrgId = activeOrg.id;
    const submitSeq = ++deleteProjectSeqRef.current;
    const isStale = () =>
      submitSeq !== deleteProjectSeqRef.current ||
      currentOrgIdRef.current !== submitOrgId ||
      !canDeleteRef.current;

    setDeleteBusy(true);
    setDeleteError(null);
    try {
      await backendApi<void>(`/projects/${project.id}`, {
        method: "DELETE",
        organizationId: submitOrgId,
      });
      if (isStale()) return;
      setDeleteOpen(false);
      router.replace("/app/projects");
    } catch (err) {
      if (isStale()) return;
      setDeleteError(
        err instanceof ApiError
          ? err.message
          : "Could not delete project right now."
      );
    } finally {
      if (!isStale()) {
        setDeleteBusy(false);
      }
    }
  };

  if (loadingOrgs) {
    return <LoadingBlock label="Loading project details..." />;
  }

  if (!activeOrg) {
    return (
      <ErrorBlock
        title="No active organization"
        message="Please select or create an organization before viewing projects."
      />
    );
  }

  if (isVerifyingRole) {
    return <LoadingBlock label="Verifying permissions..." />;
  }

  if (roleUnavailable) {
    return (
      <div className="space-y-4">
        <Link
          href="/app/projects"
          className="inline-flex items-center gap-1.5 text-xs font-medium text-ink-secondary hover:text-navy-900"
        >
          <ArrowLeft className="h-3.5 w-3.5" />
          Back to Projects
        </Link>
        {roleErrorStatus === 403 ? (
          <ForbiddenBlock
            message={roleError ?? "You do not have access to this organization."}
          />
        ) : (
          <ErrorBlock
            title="Unable to verify permissions"
            message={
              roleError ??
              "Your role could not be verified for this workspace. Please try again."
            }
            onRetry={retryRoleVerification}
          />
        )}
      </div>
    );
  }

  if (loading) {
    return (
      <div className="space-y-6">
        <PageHeaderSkeleton />
        <div className="grid gap-4 lg:grid-cols-12">
          <div className="lg:col-span-7">
            <PanelSkeleton lines={6} />
          </div>
          <div className="lg:col-span-5">
            <PanelSkeleton lines={5} />
          </div>
        </div>
      </div>
    );
  }

  if (error) {
    return (
      <div className="space-y-4">
        <Link
          href="/app/projects"
          className="inline-flex items-center gap-1.5 text-xs font-medium text-ink-secondary hover:text-navy-900"
        >
          <ArrowLeft className="h-3.5 w-3.5" />
          Back to Projects
        </Link>
        {errorStatus === 403 ? (
          <ForbiddenBlock message={error} />
        ) : (
          <ErrorBlock
            title={
              errorStatus === 404 ? "Project not found" : "Could not load project"
            }
            message={error}
            onRetry={
              errorStatus === 404 ? undefined : () => void loadProject(activeOrg.id)
            }
          />
        )}
      </div>
    );
  }

  if (!project) return null;

  const clientLabel = project.client_id
    ? clientsMap[project.client_id] ?? "Customer"
    : null;
  const taskProgress = taskSummary
    ? computeTaskProgress(taskSummary.statusCounts, taskSummary.total)
    : null;

  return (
    <div className="space-y-6">
      <div className="space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <Breadcrumbs
            items={[
              { label: "Workspace", href: "/app" },
              { label: "Projects & Tasks", href: "/app/projects" },
              { label: project.name },
            ]}
          />
          <Link
            href="/app/projects"
            className="inline-flex items-center gap-1.5 text-xs font-medium text-ink-secondary hover:text-navy-900"
          >
            <ArrowLeft className="h-3.5 w-3.5" aria-hidden="true" />
            Back to Projects
          </Link>
        </div>

        <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between sm:gap-4">
          <div className="min-w-0 flex-1">
            <div className="flex flex-wrap items-center gap-2">
              <h1 className="min-w-0 break-words text-xl font-semibold tracking-tight text-navy-900 sm:text-2xl">
                {project.name}
              </h1>
              <span className="shrink-0">
                <ProjectStatusBadge status={project.status} />
              </span>
              <span className="shrink-0">
                <PriorityBadge priority={project.priority} />
              </span>
            </div>
            <p className="mt-1 break-words text-sm text-ink-secondary">
              {project.client_id ? (
                <>
                  Customer:{" "}
                  <Link
                    href={`/app/crm/clients/${project.client_id}`}
                    className="font-medium text-navy-900 hover:underline"
                  >
                    {clientLabel}
                  </Link>
                </>
              ) : (
                "No linked customer"
              )}
            </p>
          </div>

          {(canModify || canDelete) && (
            <div className="flex w-full flex-col gap-2 sm:w-auto sm:shrink-0 sm:flex-row sm:flex-wrap sm:items-center">
              {canModify && (
                <>
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    onClick={() => setEditOpen(true)}
                    className="h-10 w-full sm:h-9 sm:w-auto"
                  >
                    <Pencil className="h-3.5 w-3.5 shrink-0" />
                    Edit Project
                  </Button>
                  <Button
                    type="button"
                    variant="default"
                    size="sm"
                    onClick={() => setCreateTaskSignal((n) => n + 1)}
                    className="h-10 w-full sm:h-9 sm:w-auto"
                  >
                    <Plus className="h-4 w-4 shrink-0" />
                    Add Task
                  </Button>
                </>
              )}
              {canDelete && (
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={() => {
                    setDeleteError(null);
                    setDeleteOpen(true);
                  }}
                  className="h-10 w-full border-status-crimson/30 text-status-crimson hover:bg-status-crimson-soft sm:h-9 sm:w-auto"
                >
                  <Trash2 className="h-3.5 w-3.5 shrink-0" />
                  Delete Project
                </Button>
              )}
            </div>
          )}
        </div>
      </div>

      {feedback && (
        <div
          role="status"
          className="flex items-start gap-2 rounded-lg border border-status-sage/25 bg-status-sage-soft/75 px-3.5 py-2.5 text-xs text-status-sage sm:items-center"
        >
          <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 sm:mt-0" />
          <span className="min-w-0 break-words">{feedback}</span>
        </div>
      )}

      <div className="grid gap-4 lg:grid-cols-12">
        <div className="min-w-0 rounded-xl border border-ivory-200 bg-white p-4 sm:p-5 lg:col-span-7">
          <h2 className="text-sm font-semibold text-navy-900">Project Details</h2>
          <dl className="mt-4 grid gap-4 text-sm sm:grid-cols-2">
            <div className="min-w-0">
              <dt className="text-xs text-ink-muted">Customer</dt>
              <dd className="mt-0.5 break-words font-medium text-navy-900">
                {project.client_id ? (
                  <Link
                    href={`/app/crm/clients/${project.client_id}`}
                    className="hover:underline"
                  >
                    {clientLabel}
                  </Link>
                ) : (
                  "-"
                )}
              </dd>
            </div>
            <div className="min-w-0">
              <dt className="text-xs text-ink-muted">Assigned To</dt>
              <dd className="mt-0.5 [overflow-wrap:anywhere] font-medium text-navy-900">
                {assigneeEmail}
              </dd>
            </div>
            <div className="min-w-0">
              <dt className="text-xs text-ink-muted">Start Date</dt>
              <dd className="mt-0.5 font-medium text-navy-900">
                {formatShortDate(project.start_date)}
              </dd>
            </div>
            <div className="min-w-0">
              <dt className="text-xs text-ink-muted">Due Date</dt>
              <dd className="mt-0.5 font-medium text-navy-900">
                {formatShortDate(project.due_date)}
              </dd>
            </div>
          </dl>

          <div className="mt-6 border-t border-ivory-200 pt-4">
            <h3 className="text-xs font-semibold text-navy-900">Description</h3>
            <p className="mt-2 whitespace-pre-wrap [overflow-wrap:anywhere] text-sm leading-relaxed text-ink-secondary">
              {project.description || "No description recorded yet."}
            </p>
          </div>
        </div>

        <div className="min-w-0 space-y-4 lg:col-span-5">
          <div className="min-w-0 rounded-xl border border-ivory-200 bg-white p-4 sm:p-5">
            <h2 className="text-sm font-semibold text-navy-900">Record Information</h2>
            <dl className="mt-4 space-y-3 text-xs">
              <div className="flex flex-col gap-0.5 sm:flex-row sm:items-center sm:justify-between sm:gap-2">
                <dt className="shrink-0 text-ink-muted">Created</dt>
                <dd className="min-w-0 break-words font-medium text-navy-900 sm:text-right">
                  {formatDateTime(project.created_at)}
                </dd>
              </div>
              <div className="flex flex-col gap-0.5 sm:flex-row sm:items-center sm:justify-between sm:gap-2">
                <dt className="shrink-0 text-ink-muted">Last updated</dt>
                <dd className="min-w-0 break-words font-medium text-navy-900 sm:text-right">
                  {formatDateTime(project.updated_at)}
                </dd>
              </div>
            </dl>
          </div>

          <div className="min-w-0 rounded-xl border border-ivory-200 bg-white p-4 sm:p-5">
            <h2 className="text-sm font-semibold text-navy-900">Task Summary</h2>
            {taskSummary ? (
              <div className="mt-3 space-y-3 text-xs">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-ink-muted">Total tasks</span>
                  <span className="font-semibold text-navy-900 tabular-nums">
                    {taskSummary.total}
                  </span>
                </div>
                {taskProgress && (
                  <div className="space-y-1.5">
                    <div className="flex items-center justify-between text-[11px]">
                      <span className="text-ink-muted">
                        Completion ({taskProgress.completed} / {taskProgress.activeTotal} active)
                      </span>
                      <span className="font-semibold text-status-sage tabular-nums">
                        {taskProgress.percent}%
                      </span>
                    </div>
                    <div
                      role="progressbar"
                      aria-valuenow={taskProgress.percent}
                      aria-valuemin={0}
                      aria-valuemax={100}
                      aria-label="Project task completion"
                      className="h-2 w-full overflow-hidden rounded-full bg-ivory-200/80"
                    >
                      <div
                        className="h-full rounded-full bg-status-sage transition-all duration-300 motion-reduce:transition-none"
                        style={{ width: `${taskProgress.percent}%` }}
                      />
                    </div>
                  </div>
                )}
                {taskSummary.statusCounts ? (
                  <dl className="grid grid-cols-2 gap-2 border-t border-ivory-200 pt-3">
                    {TASK_STATUSES.map((s) => (
                      <div
                        key={s}
                        className="flex items-center justify-between gap-2 rounded-lg bg-ivory-50 px-2.5 py-1.5"
                      >
                        <dt className="text-ink-secondary">{TASK_STATUS_LABELS[s]}</dt>
                        <dd className="font-semibold text-navy-900 tabular-nums">
                          {taskSummary.statusCounts?.[s] ?? 0}
                        </dd>
                      </div>
                    ))}
                  </dl>
                ) : (
                  <p className="border-t border-ivory-200 pt-2.5 text-[11px] text-ink-muted">
                    Status counts are shown when all tasks fit on one page.
                  </p>
                )}
              </div>
            ) : (
              <p className="mt-2 text-xs text-ink-muted">
                Task counts load with the project task list below.
              </p>
            )}
          </div>

          <div className="min-w-0 rounded-xl border border-ivory-200 bg-white p-4 sm:p-5">
            <div className="flex items-center gap-2">
              <span className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-lg border border-accent-orange-border bg-accent-orange-soft text-accent-orange">
                <Sparkles className="h-3.5 w-3.5" aria-hidden="true" />
              </span>
              <h2 className="text-sm font-semibold text-navy-900">
                AI Project Agent
              </h2>
            </div>
            <p className="mt-2.5 text-xs leading-relaxed text-ink-secondary">
              Run an on-demand advisory Project Agent briefing to review
              deadlines, overdue tasks, and delivery risks across your
              organization.
            </p>
            <Link
              href="/app/insights?tab=agents"
              className="group mt-3 flex min-h-11 items-center justify-between gap-3 rounded-lg border border-ivory-200 bg-ivory-50/60 px-3 py-2.5 transition-colors hover:border-navy-600/35 hover:bg-white focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent-orange"
            >
              <span className="text-xs font-semibold text-navy-900">
                Open Project Agent
              </span>
              <ArrowRight
                aria-hidden="true"
                className="h-3.5 w-3.5 shrink-0 text-ink-muted transition-transform group-hover:translate-x-0.5 group-hover:text-accent-orange motion-reduce:transform-none"
              />
            </Link>
          </div>
        </div>
      </div>

      {/* Associated Project Tasks */}
      <ProjectTasksPanel
        organizationId={activeOrg.id}
        project={project}
        role={activeRole}
        members={members}
        projectsLookup={projectsLookup}
        projectsMap={projectsMap}
        projectsHasMore={projectsHasMore}
        onSummaryChange={setTaskSummary}
        openCreateSignal={createTaskSignal}
      />

      <ProjectFormSheet
        open={editOpen}
        onOpenChange={setEditOpen}
        organizationId={activeOrg.id}
        members={members}
        clients={clients}
        clientsMap={clientsMap}
        clientsHasMore={clientsHasMore}
        project={project}
        canSubmit={canModify}
        onSaved={(updated) => {
          setProject(updated);
          setFeedback("Project details updated.");
          toast({
            variant: "success",
            title: "Project updated",
            description: updated.name,
          });
          if (
            updated.client_id &&
            !clients.some((c) => c.id === updated.client_id)
          ) {
            void backendApi<ClientResponse>(`/clients/${updated.client_id}`, {
              organizationId: activeOrg.id,
            })
              .then((c) => setFallbackClientName(c.name))
              .catch(() => {});
          }
        }}
      />

      <ConfirmDialog
        open={deleteOpen}
        onOpenChange={setDeleteOpen}
        title="Delete this project?"
        description={`Deleting "${project.name}" will permanently delete all tasks belonging to this project. Any linked expenses will remain recorded with no project assigned. This action cannot be undone.`}
        confirmLabel="Delete Project"
        confirmVariant="destructive"
        busy={deleteBusy}
        error={deleteError}
        onConfirm={handleDeleteProject}
      />
    </div>
  );
}
