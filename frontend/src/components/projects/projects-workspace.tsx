"use client";

import * as React from "react";
import Link from "next/link";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import {
  CheckSquare,
  FolderKanban,
  Plus,
  RefreshCw,
  Search,
  Trash2,
  X,
} from "lucide-react";
import { ConfirmDialog } from "@/components/crm/crm-badges";
import { CrmPagination } from "@/components/crm/crm-pagination";
import { useSession } from "@/components/app/session-context";
import {
  PROJECT_STATUS_LABELS,
  PriorityBadge,
  ProjectStatusBadge,
  TASK_STATUS_LABELS,
  TaskStatusBadge,
} from "@/components/projects/projects-badges";
import { ProjectFormSheet } from "@/components/projects/project-form-sheet";
import { TaskFormSheet } from "@/components/projects/task-form-sheet";
import {
  EmptyBlock,
  ErrorBlock,
  ForbiddenBlock,
  LoadingBlock,
  StatCardSkeleton,
  TableSkeleton,
} from "@/components/app/state-blocks";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Select } from "@/components/ui/select";
import { StatCard } from "@/components/ui/stat-card";
import { useToast } from "@/components/ui/toast";
import { ApiError, backendApi } from "@/lib/api-client";
import { formatShortDate } from "@/lib/date-ranges";
import type { MemberRole, TeamMemberListResponse, TeamMemberResponse } from "@/types/api";
import type { ClientListResponse, ClientResponse } from "@/types/crm";
import {
  PROJECT_STATUSES,
  TASK_STATUSES,
  type ProjectListResponse,
  type ProjectResponse,
  type ProjectStatus,
  type TaskListResponse,
  type TaskResponse,
  type TaskStatus,
} from "@/types/projects";
import { cn } from "@/lib/utils";

const PAGE_SIZE = 20;
const UUID_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function parseTab(raw: string | null): "projects" | "tasks" {
  return raw === "tasks" ? "tasks" : "projects";
}

function parseProjectStatus(raw: string | null): ProjectStatus | "" {
  if (raw && (PROJECT_STATUSES as readonly string[]).includes(raw)) {
    return raw as ProjectStatus;
  }
  return "";
}

function parseTaskStatus(raw: string | null): TaskStatus | "" {
  if (raw && (TASK_STATUSES as readonly string[]).includes(raw)) {
    return raw as TaskStatus;
  }
  return "";
}

function parseProjectIdParam(raw: string | null): string {
  if (raw && UUID_PATTERN.test(raw)) return raw;
  return "";
}

function parsePage(raw: string | null): number {
  const n = Number.parseInt(raw ?? "1", 10);
  return Number.isFinite(n) && n >= 1 ? n : 1;
}

interface ProjectsWorkspaceProps {
  organizationId: string;
  role: MemberRole | null;
}

export function ProjectsWorkspace({ organizationId, role }: ProjectsWorkspaceProps) {
  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const { toast } = useToast();
  const {
    loadingRole,
    roleError,
    roleErrorStatus,
    switchingOrg,
    retryRoleVerification,
  } = useSession();

  const isVerifyingRole = loadingRole || switchingOrg;
  const roleUnavailable = Boolean(roleError || !role);
  const roleReady = !isVerifyingRole && !roleUnavailable;

  const canModify =
    roleReady && (role === "owner" || role === "admin" || role === "manager");
  const canDelete = roleReady && (role === "owner" || role === "admin");

  // URL is the source of truth for tab, search, status, project_id, and page.
  const tab = parseTab(searchParams.get("tab"));
  const appliedSearch = searchParams.get("search") ?? "";
  const projectStatusFilter =
    tab === "projects" ? parseProjectStatus(searchParams.get("status")) : "";
  const taskStatusFilter =
    tab === "tasks" ? parseTaskStatus(searchParams.get("status")) : "";
  const projectIdFilter =
    tab === "tasks" ? parseProjectIdParam(searchParams.get("project_id")) : "";
  const page = parsePage(searchParams.get("page"));

  const [searchInput, setSearchInput] = React.useState(appliedSearch);
  React.useEffect(() => {
    setSearchInput(appliedSearch);
  }, [appliedSearch]);

  // Lookup state (members, clients, projects)
  const [members, setMembers] = React.useState<TeamMemberResponse[]>([]);
  const [clients, setClients] = React.useState<ClientResponse[]>([]);
  const [clientsHasMore, setClientsHasMore] = React.useState(false);
  const [resolvedClientNames, setResolvedClientNames] = React.useState<
    Record<string, string>
  >({});

  const [projectLookup, setProjectLookup] = React.useState<ProjectResponse[]>([]);
  const [projectLookupTotal, setProjectLookupTotal] = React.useState(0);
  const [projectLookupLoaded, setProjectLookupLoaded] = React.useState(false);
  const [projectsHasMore, setProjectsHasMore] = React.useState(false);
  const [resolvedProjectNames, setResolvedProjectNames] = React.useState<
    Record<string, string>
  >({});

  const membersMap = React.useMemo(() => {
    const map: Record<string, string> = {};
    for (const m of members) map[m.user_id] = m.email;
    return map;
  }, [members]);

  const clientsMap = React.useMemo(() => {
    const map: Record<string, string> = { ...resolvedClientNames };
    for (const c of clients) map[c.id] = c.name;
    return map;
  }, [clients, resolvedClientNames]);

  const projectsMap = React.useMemo(() => {
    const map: Record<string, string> = { ...resolvedProjectNames };
    for (const p of projectLookup) map[p.id] = p.name;
    return map;
  }, [projectLookup, resolvedProjectNames]);

  // Projects list state
  const [projects, setProjects] = React.useState<ProjectResponse[]>([]);
  const [projectsTotal, setProjectsTotal] = React.useState(0);
  const [projectsLoading, setProjectsLoading] = React.useState(false);
  const [projectsError, setProjectsError] = React.useState<string | null>(null);
  const [projectsErrorStatus, setProjectsErrorStatus] = React.useState<number | null>(
    null
  );

  // Tasks list state
  const [tasks, setTasks] = React.useState<TaskResponse[]>([]);
  const [tasksTotal, setTasksTotal] = React.useState(0);
  const [tasksLoading, setTasksLoading] = React.useState(false);
  const [tasksError, setTasksError] = React.useState<string | null>(null);
  const [tasksErrorStatus, setTasksErrorStatus] = React.useState<number | null>(null);

  // Sheets, dialogs & feedback
  const [projectSheetOpen, setProjectSheetOpen] = React.useState(false);
  const [editingProject, setEditingProject] = React.useState<ProjectResponse | null>(
    null
  );
  const [taskSheetOpen, setTaskSheetOpen] = React.useState(false);
  const [editingTask, setEditingTask] = React.useState<TaskResponse | null>(null);

  const [deleteTaskTarget, setDeleteTaskTarget] = React.useState<TaskResponse | null>(
    null
  );
  const [deleteTaskBusy, setDeleteTaskBusy] = React.useState(false);
  const [deleteTaskError, setDeleteTaskError] = React.useState<string | null>(null);
  const [feedback, setFeedback] = React.useState<string | null>(null);

  const projectsReqRef = React.useRef(0);
  const tasksReqRef = React.useRef(0);
  const membersReqRef = React.useRef(0);
  const clientsReqRef = React.useRef(0);
  const projectLookupReqRef = React.useRef(0);

  const projectsAbortRef = React.useRef<AbortController | null>(null);
  const tasksAbortRef = React.useRef<AbortController | null>(null);
  const membersAbortRef = React.useRef<AbortController | null>(null);
  const clientsAbortRef = React.useRef<AbortController | null>(null);
  const projectLookupAbortRef = React.useRef<AbortController | null>(null);
  const fallbackAbortRef = React.useRef<AbortController | null>(null);
  const requestedClientsRef = React.useRef<Set<string>>(new Set());
  const requestedProjectsRef = React.useRef<Set<string>>(new Set());
  const deleteTaskSeqRef = React.useRef(0);
  const currentOrgIdRef = React.useRef(organizationId);
  const canDeleteRef = React.useRef(canDelete);
  React.useEffect(() => {
    currentOrgIdRef.current = organizationId;
    canDeleteRef.current = canDelete;
  });

  const updateParams = React.useCallback(
    (updates: Record<string, string | null>, replace = false) => {
      const next = new URLSearchParams(searchParams.toString());
      for (const [key, value] of Object.entries(updates)) {
        if (!value) next.delete(key);
        else next.set(key, value);
      }
      const query = next.toString();
      if (query === searchParams.toString()) return;
      const target = query ? `${pathname}?${query}` : pathname;
      if (replace) router.replace(target, { scroll: false });
      else router.push(target, { scroll: false });
    },
    [pathname, router, searchParams]
  );

  const fetchMembers = React.useCallback(async (orgId: string) => {
    membersAbortRef.current?.abort();
    const controller = new AbortController();
    membersAbortRef.current = controller;
    const reqId = ++membersReqRef.current;

    try {
      const res = await backendApi<TeamMemberListResponse>(
        `/organizations/${orgId}/members`,
        { organizationId: orgId, signal: controller.signal }
      );
      if (controller.signal.aborted || reqId !== membersReqRef.current) return;
      setMembers(res.members);
    } catch {
      if (controller.signal.aborted || reqId !== membersReqRef.current) return;
      setMembers([]);
    }
  }, []);

  const fetchClientsLookup = React.useCallback(async (orgId: string) => {
    clientsAbortRef.current?.abort();
    const controller = new AbortController();
    clientsAbortRef.current = controller;
    const reqId = ++clientsReqRef.current;

    try {
      const res = await backendApi<ClientListResponse>("/clients?limit=100", {
        organizationId: orgId,
        signal: controller.signal,
      });
      if (controller.signal.aborted || reqId !== clientsReqRef.current) return;
      setClients(res.items);
      setClientsHasMore(res.total > res.items.length);
    } catch {
      if (controller.signal.aborted || reqId !== clientsReqRef.current) return;
      setClients([]);
      setClientsHasMore(false);
    }
  }, []);

  const fetchProjectsLookup = React.useCallback(async (orgId: string) => {
    projectLookupAbortRef.current?.abort();
    const controller = new AbortController();
    projectLookupAbortRef.current = controller;
    const reqId = ++projectLookupReqRef.current;

    try {
      const res = await backendApi<ProjectListResponse>("/projects?limit=100", {
        organizationId: orgId,
        signal: controller.signal,
      });
      if (controller.signal.aborted || reqId !== projectLookupReqRef.current) return;
      setProjectLookup(res.items);
      setProjectLookupTotal(res.total);
      setProjectsHasMore(res.total > res.items.length);
      setProjectLookupLoaded(true);
    } catch {
      if (controller.signal.aborted || reqId !== projectLookupReqRef.current) return;
      setProjectLookup([]);
      setProjectLookupTotal(0);
      setProjectsHasMore(false);
      setProjectLookupLoaded(false);
    }
  }, []);

  const fetchProjects = React.useCallback(
    async (
      orgId: string,
      opts: { search: string; status: ProjectStatus | ""; page: number }
    ) => {
      projectsAbortRef.current?.abort();
      const controller = new AbortController();
      projectsAbortRef.current = controller;
      const reqId = ++projectsReqRef.current;

      setProjects([]);
      setProjectsTotal(0);
      setProjectsLoading(true);
      setProjectsError(null);
      setProjectsErrorStatus(null);

      try {
        const params = new URLSearchParams({
          skip: String((opts.page - 1) * PAGE_SIZE),
          limit: String(PAGE_SIZE),
        });
        if (opts.search.trim()) params.set("search", opts.search.trim());
        if (opts.status) params.set("status", opts.status);

        const res = await backendApi<ProjectListResponse>(
          `/projects?${params.toString()}`,
          { organizationId: orgId, signal: controller.signal }
        );
        if (controller.signal.aborted || reqId !== projectsReqRef.current) return;
        setProjects(res.items);
        setProjectsTotal(res.total);
      } catch (err) {
        if (err instanceof DOMException && err.name === "AbortError") return;
        if (reqId !== projectsReqRef.current) return;
        setProjectsErrorStatus(err instanceof ApiError ? err.status : null);
        setProjectsError(
          err instanceof ApiError
            ? err.message
            : "Unable to load projects right now."
        );
      } finally {
        if (reqId === projectsReqRef.current) setProjectsLoading(false);
      }
    },
    []
  );

  const fetchTasks = React.useCallback(
    async (
      orgId: string,
      opts: {
        search: string;
        status: TaskStatus | "";
        projectId: string;
        page: number;
      }
    ) => {
      tasksAbortRef.current?.abort();
      const controller = new AbortController();
      tasksAbortRef.current = controller;
      const reqId = ++tasksReqRef.current;

      setTasks([]);
      setTasksTotal(0);
      setTasksLoading(true);
      setTasksError(null);
      setTasksErrorStatus(null);

      try {
        const params = new URLSearchParams({
          skip: String((opts.page - 1) * PAGE_SIZE),
          limit: String(PAGE_SIZE),
        });
        if (opts.search.trim()) params.set("search", opts.search.trim());
        if (opts.status) params.set("status", opts.status);
        if (opts.projectId) params.set("project_id", opts.projectId);

        const res = await backendApi<TaskListResponse>(
          `/tasks?${params.toString()}`,
          { organizationId: orgId, signal: controller.signal }
        );
        if (controller.signal.aborted || reqId !== tasksReqRef.current) return;
        setTasks(res.items);
        setTasksTotal(res.total);
      } catch (err) {
        if (err instanceof DOMException && err.name === "AbortError") return;
        if (reqId !== tasksReqRef.current) return;
        setTasksErrorStatus(err instanceof ApiError ? err.status : null);
        setTasksError(
          err instanceof ApiError ? err.message : "Unable to load tasks right now."
        );
      } finally {
        if (reqId === tasksReqRef.current) setTasksLoading(false);
      }
    },
    []
  );

  // Clear cross-org state, close open dialogs/sheets, and refresh lookups on org switch.
  React.useEffect(() => {
    setFeedback(null);
    setProjectSheetOpen(false);
    setEditingProject(null);
    setTaskSheetOpen(false);
    setEditingTask(null);
    setDeleteTaskTarget(null);
    setDeleteTaskError(null);
    setProjects([]);
    setProjectsTotal(0);
    setTasks([]);
    setTasksTotal(0);
    setMembers([]);
    setClients([]);
    setClientsHasMore(false);
    setResolvedClientNames({});
    setProjectLookup([]);
    setProjectLookupTotal(0);
    setProjectLookupLoaded(false);
    setProjectsHasMore(false);
    setResolvedProjectNames({});
    requestedClientsRef.current = new Set();
    requestedProjectsRef.current = new Set();

    fallbackAbortRef.current?.abort();
    fallbackAbortRef.current = new AbortController();

    return () => {
      projectsAbortRef.current?.abort();
      tasksAbortRef.current?.abort();
      membersAbortRef.current?.abort();
      clientsAbortRef.current?.abort();
      projectLookupAbortRef.current?.abort();
      fallbackAbortRef.current?.abort();
    };
  }, [organizationId]);

  // Close open mutation dialogs if role verification becomes unavailable or loading.
  React.useEffect(() => {
    if (roleReady) return;
    deleteTaskSeqRef.current += 1;
    setDeleteTaskBusy(false);
    setProjectSheetOpen(false);
    setEditingProject(null);
    setTaskSheetOpen(false);
    setEditingTask(null);
    setDeleteTaskTarget(null);
    setDeleteTaskError(null);
  }, [roleReady]);

  const prevCanModifyRef = React.useRef(canModify);
  // Close open Create/Edit sheets on modify-permission revocation, while preserving staff read-only View.
  React.useEffect(() => {
    const revoked = prevCanModifyRef.current && !canModify;
    prevCanModifyRef.current = canModify;
    if (!canModify) {
      setProjectSheetOpen(false);
      setEditingProject(null);
      if (revoked || (taskSheetOpen && !editingTask)) {
        setTaskSheetOpen(false);
        setEditingTask(null);
      }
    }
  }, [canModify, taskSheetOpen, editingTask]);

  // Immediately close open Delete dialog and invalidate in-flight delete if delete permission is revoked.
  React.useEffect(() => {
    if (!canDelete) {
      deleteTaskSeqRef.current += 1;
      setDeleteTaskBusy(false);
      setDeleteTaskTarget(null);
      setDeleteTaskError(null);
    }
  }, [canDelete]);

  // Load lookup lists once permissions are verified for the active organization.
  React.useEffect(() => {
    if (!roleReady) return;
    void fetchMembers(organizationId);
    void fetchClientsLookup(organizationId);
    void fetchProjectsLookup(organizationId);
  }, [
    organizationId,
    roleReady,
    fetchMembers,
    fetchClientsLookup,
    fetchProjectsLookup,
  ]);

  // Fetch active tab records whenever org, verified role readiness, or URL params change.
  React.useEffect(() => {
    if (!roleReady) return;
    if (tab === "projects") {
      void fetchProjects(organizationId, {
        search: appliedSearch,
        status: projectStatusFilter,
        page,
      });
    } else {
      void fetchTasks(organizationId, {
        search: appliedSearch,
        status: taskStatusFilter,
        projectId: projectIdFilter,
        page,
      });
    }
  }, [
    organizationId,
    roleReady,
    tab,
    appliedSearch,
    projectStatusFilter,
    taskStatusFilter,
    projectIdFilter,
    page,
    fetchProjects,
    fetchTasks,
  ]);

  // Fallback single-record GET for client IDs absent from the first 100 lookup rows.
  React.useEffect(() => {
    if (!clientsHasMore || projects.length === 0) return;
    const signal = fallbackAbortRef.current?.signal;
    for (const p of projects) {
      if (
        p.client_id &&
        !clientsMap[p.client_id] &&
        !requestedClientsRef.current.has(p.client_id)
      ) {
        const cid = p.client_id;
        requestedClientsRef.current.add(cid);
        void backendApi<ClientResponse>(`/clients/${cid}`, {
          organizationId,
          signal,
        })
          .then((client) => {
            if (signal?.aborted) return;
            setResolvedClientNames((prev) => ({ ...prev, [cid]: client.name }));
          })
          .catch(() => {
            // Leave fallback label "Customer"
          });
      }
    }
  }, [organizationId, clientsHasMore, projects, clientsMap]);

  // Fallback single-record GET for project IDs absent from the first 100 lookup rows.
  React.useEffect(() => {
    if (!projectsHasMore) return;
    const neededIds = new Set<string>();
    for (const t of tasks) neededIds.add(t.project_id);
    if (projectIdFilter) neededIds.add(projectIdFilter);
    const signal = fallbackAbortRef.current?.signal;

    for (const pid of neededIds) {
      if (!projectsMap[pid] && !requestedProjectsRef.current.has(pid)) {
        requestedProjectsRef.current.add(pid);
        void backendApi<ProjectResponse>(`/projects/${pid}`, {
          organizationId,
          signal,
        })
          .then((proj) => {
            if (signal?.aborted) return;
            setResolvedProjectNames((prev) => ({ ...prev, [pid]: proj.name }));
          })
          .catch(() => {
            // Leave fallback label "Project"
          });
      }
    }
  }, [organizationId, projectsHasMore, tasks, projectIdFilter, projectsMap]);

  const handleSearchSubmit = (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    updateParams({
      search: searchInput.trim() || null,
      page: null,
    });
  };

  const handleClearFilters = () => {
    setSearchInput("");
    updateParams({
      search: null,
      status: null,
      project_id: null,
      page: null,
    });
  };

  const handleTabChange = (nextTab: "projects" | "tasks") => {
    setFeedback(null);
    updateParams({
      tab: nextTab === "projects" ? null : "tasks",
      search: null,
      status: null,
      project_id: null,
      page: null,
    });
  };

  const handleRefresh = () => {
    if (tab === "projects") {
      void fetchProjects(organizationId, {
        search: appliedSearch,
        status: projectStatusFilter,
        page,
      });
    } else {
      void fetchTasks(organizationId, {
        search: appliedSearch,
        status: taskStatusFilter,
        projectId: projectIdFilter,
        page,
      });
    }
  };

  const handleDeleteTaskConfirm = async () => {
    if (!deleteTaskTarget || !canDelete) return;
    const submitOrgId = organizationId;
    const submitSeq = ++deleteTaskSeqRef.current;
    const isStale = () =>
      submitSeq !== deleteTaskSeqRef.current ||
      currentOrgIdRef.current !== submitOrgId ||
      !canDeleteRef.current;

    setDeleteTaskBusy(true);
    setDeleteTaskError(null);
    try {
      await backendApi<void>(`/tasks/${deleteTaskTarget.id}`, {
        method: "DELETE",
        organizationId: submitOrgId,
      });
      if (isStale()) return;
      const deletedTitle = deleteTaskTarget.title;
      setDeleteTaskTarget(null);
      setTaskSheetOpen(false);
      setEditingTask(null);
      setFeedback(`Task "${deletedTitle}" deleted.`);
      void fetchTasks(submitOrgId, {
        search: appliedSearch,
        status: taskStatusFilter,
        projectId: projectIdFilter,
        page,
      });
    } catch (err) {
      if (isStale()) return;
      setDeleteTaskError(
        err instanceof ApiError ? err.message : "Could not delete task right now."
      );
    } finally {
      if (!isStale()) {
        setDeleteTaskBusy(false);
      }
    }
  };

  const isLoading = tab === "projects" ? projectsLoading : tasksLoading;
  const hasFilters = Boolean(
    appliedSearch.trim() ||
      (tab === "projects" && projectStatusFilter) ||
      (tab === "tasks" && (taskStatusFilter || projectIdFilter))
  );
  const noProjectsForTask =
    tab === "tasks" && projectLookupLoaded && projectLookupTotal === 0;

  if (isVerifyingRole) {
    return <LoadingBlock label="Verifying permissions..." />;
  }

  if (roleUnavailable) {
    return roleErrorStatus === 403 ? (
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
    );
  }

  return (
    <div className="space-y-5">
      {/* Segmented Tabs + Primary Action */}
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div
          role="tablist"
          aria-label="Projects and Tasks sections"
          className="grid w-full grid-cols-2 items-center gap-1 rounded-xl border border-ivory-200 bg-white p-1 sm:inline-flex sm:w-fit"
        >
          <button
            type="button"
            role="tab"
            aria-selected={tab === "projects"}
            onClick={() => handleTabChange("projects")}
            className={cn(
              "inline-flex items-center justify-center gap-1.5 rounded-lg px-3 py-2 text-xs font-medium transition-colors cursor-pointer sm:px-4",
              tab === "projects"
                ? "bg-navy-900 text-ivory-50"
                : "text-ink-secondary hover:text-navy-900"
            )}
          >
            <FolderKanban className="h-3.5 w-3.5 shrink-0" />
            <span>Projects</span>
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={tab === "tasks"}
            onClick={() => handleTabChange("tasks")}
            className={cn(
              "inline-flex items-center justify-center gap-1.5 rounded-lg px-3 py-2 text-xs font-medium transition-colors cursor-pointer sm:px-4",
              tab === "tasks"
                ? "bg-navy-900 text-ivory-50"
                : "text-ink-secondary hover:text-navy-900"
            )}
          >
            <CheckSquare className="h-3.5 w-3.5 shrink-0" />
            <span>Tasks</span>
          </button>
        </div>

        <div className="flex w-full items-center gap-2 sm:w-auto">
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={handleRefresh}
            disabled={isLoading}
            className="h-10 flex-1 sm:h-9 sm:flex-none"
          >
            <RefreshCw className={cn("h-3.5 w-3.5 shrink-0", isLoading && "animate-spin")} />
            Refresh
          </Button>
          {canModify && (
            <Button
              type="button"
              variant="default"
              size="sm"
              disabled={noProjectsForTask}
              onClick={() => {
                setFeedback(null);
                if (tab === "projects") {
                  setEditingProject(null);
                  setProjectSheetOpen(true);
                } else {
                  setEditingTask(null);
                  setTaskSheetOpen(true);
                }
              }}
              className="h-10 flex-1 sm:h-9 sm:flex-none"
            >
              <Plus className="h-4 w-4 shrink-0" />
              {tab === "projects" ? "New Project" : "New Task"}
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

      {/* Honest Summary Strip (real backend totals only) */}
      {isLoading &&
      (tab === "projects"
        ? projectsTotal === 0 && !projectsError
        : tasksTotal === 0 && !tasksError) ? (
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
          <StatCardSkeleton />
          <StatCardSkeleton />
          <StatCardSkeleton />
        </div>
      ) : (
        !(tab === "projects" ? projectsError : tasksError) && (
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
            <StatCard
              label={
                tab === "projects"
                  ? hasFilters
                    ? "Matching Projects"
                    : "Total Projects"
                  : hasFilters
                    ? "Matching Tasks"
                    : "Total Tasks"
              }
              value={tab === "projects" ? projectsTotal : tasksTotal}
              hint={
                hasFilters
                  ? "Total matching records across all pages"
                  : "All records in this organization"
              }
              icon={tab === "projects" ? FolderKanban : CheckSquare}
              tone="default"
            />
            <StatCard
              label="Showing on Page"
              value={tab === "projects" ? projects.length : tasks.length}
              hint={`Page ${page} · ${PAGE_SIZE} per page`}
              tone="default"
            />
            <StatCard
              label="Active Filter"
              value={
                tab === "projects" && projectStatusFilter
                  ? PROJECT_STATUS_LABELS[projectStatusFilter]
                  : tab === "tasks" && taskStatusFilter
                    ? TASK_STATUS_LABELS[taskStatusFilter]
                    : appliedSearch.trim()
                      ? "Search"
                      : projectIdFilter
                        ? "Project"
                        : "None"
              }
              hint={
                appliedSearch.trim()
                  ? `Query: "${appliedSearch.trim()}"`
                  : "Server-side search & status filter"
              }
              tone={hasFilters ? "accent" : "sage"}
            />
          </div>
        )
      )}

      {/* Search & Supported Filters Toolbar */}
      <div className="space-y-3 rounded-xl border border-ivory-200 bg-white p-3 sm:p-3.5">
        <div className="flex flex-col gap-2 sm:flex-row">
          <form
            onSubmit={handleSearchSubmit}
            className="flex min-w-0 flex-1 flex-col gap-2 sm:flex-row"
          >
            <div className="relative min-w-0 flex-1">
              <Search
                aria-hidden="true"
                className="pointer-events-none absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 text-ink-muted"
              />
              <Input
                type="search"
                aria-label={
                  tab === "projects"
                    ? "Search projects by name"
                    : "Search tasks by title"
                }
                value={searchInput}
                onChange={(e) => setSearchInput(e.target.value)}
                placeholder={
                  tab === "projects"
                    ? "Search projects by name..."
                    : "Search tasks by title..."
                }
                maxLength={150}
                className="h-11 bg-ivory-50/40 pl-9 focus:bg-white sm:h-10"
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

          {tab === "tasks" && (
            <div className="w-full min-w-0 sm:w-[210px] sm:shrink-0">
              <Select
                aria-label="Filter tasks by project"
                value={projectIdFilter}
                onChange={(e) =>
                  updateParams({
                    project_id: e.target.value || null,
                    page: null,
                  })
                }
                className="h-11 bg-ivory-50/40 focus:bg-white sm:h-10"
              >
                <option value="">All projects</option>
                {projectIdFilter &&
                  !projectLookup.some((p) => p.id === projectIdFilter) && (
                    <option value={projectIdFilter}>
                      {projectsMap[projectIdFilter] ?? "Selected project"}
                    </option>
                  )}
                {projectLookup.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name}
                  </option>
                ))}
              </Select>
            </div>
          )}
        </div>

        <div
          role="group"
          aria-label={`Filter ${tab} by status`}
          className="flex flex-wrap items-center gap-1.5"
        >
          <button
            type="button"
            aria-pressed={
              tab === "projects" ? !projectStatusFilter : !taskStatusFilter
            }
            onClick={() => updateParams({ status: null, page: null })}
            className={cn(
              "shrink-0 rounded-lg px-3 py-1.5 text-xs font-medium transition-colors cursor-pointer",
              (tab === "projects" ? !projectStatusFilter : !taskStatusFilter)
                ? "bg-navy-900 text-ivory-50"
                : "border border-ivory-200 bg-ivory-50 text-ink-secondary hover:text-navy-900"
            )}
          >
            All
          </button>

          {tab === "projects"
            ? PROJECT_STATUSES.map((s) => (
                <button
                  key={s}
                  type="button"
                  aria-pressed={projectStatusFilter === s}
                  onClick={() => updateParams({ status: s, page: null })}
                  className={cn(
                    "shrink-0 rounded-lg px-3 py-1.5 text-xs font-medium transition-colors cursor-pointer",
                    projectStatusFilter === s
                      ? "bg-navy-900 text-ivory-50"
                      : "border border-ivory-200 bg-ivory-50 text-ink-secondary hover:text-navy-900"
                  )}
                >
                  {PROJECT_STATUS_LABELS[s]}
                </button>
              ))
            : TASK_STATUSES.map((s) => (
                <button
                  key={s}
                  type="button"
                  aria-pressed={taskStatusFilter === s}
                  onClick={() => updateParams({ status: s, page: null })}
                  className={cn(
                    "shrink-0 rounded-lg px-3 py-1.5 text-xs font-medium transition-colors cursor-pointer",
                    taskStatusFilter === s
                      ? "bg-navy-900 text-ivory-50"
                      : "border border-ivory-200 bg-ivory-50 text-ink-secondary hover:text-navy-900"
                  )}
                >
                  {TASK_STATUS_LABELS[s]}
                </button>
              ))}
        </div>
      </div>

      {/* Projects View */}
      {tab === "projects" && (
        <div className="space-y-4">
          {projectsError &&
            (projectsErrorStatus === 403 ? (
              <ForbiddenBlock message={projectsError} />
            ) : (
              <ErrorBlock
                title="Could not load projects"
                message={projectsError}
                onRetry={handleRefresh}
              />
            ))}

          {projectsLoading ? (
            <TableSkeleton rows={6} columns={5} />
          ) : projectsError ? null : projects.length === 0 ? (
            <EmptyBlock
              title={
                projectsTotal > 0 && page > 1
                  ? "No projects on this page"
                  : hasFilters
                    ? "No matching projects found"
                    : "No projects yet"
              }
              description={
                projectsTotal > 0 && page > 1
                  ? "The current page is beyond the available results."
                  : hasFilters
                    ? "Try clearing your search or choosing another status filter."
                    : canModify
                      ? "Create your first project to organize deliverables and tasks."
                      : "No projects have been created in this organization yet."
              }
              action={
                projectsTotal > 0 && page > 1 ? (
                  <Button
                    variant="outline"
                    size="sm"
                    onClick={() => updateParams({ page: null })}
                  >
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
                      setEditingProject(null);
                      setProjectSheetOpen(true);
                    }}
                  >
                    <Plus className="h-4 w-4" />
                    New Project
                  </Button>
                ) : undefined
              }
            />
          ) : (
            <>
              {/* Desktop Table */}
              <div className="hidden overflow-x-auto rounded-xl border border-ivory-200 bg-white md:block">
                <table className="w-full border-collapse text-left text-xs">
                  <thead>
                    <tr className="border-b border-ivory-200 bg-ivory-50/80 text-[11px] font-medium text-ink-muted">
                      <th className="px-4 py-3">Project</th>
                      <th className="px-4 py-3">Status</th>
                      <th className="px-4 py-3">Priority</th>
                      <th className="px-4 py-3">Due Date</th>
                      <th className="px-4 py-3">Assigned To</th>
                      <th className="px-4 py-3 text-right">Action</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-ivory-200/70">
                    {projects.map((proj) => (
                      <tr key={proj.id} className="hover:bg-ivory-50/50">
                        <td className="max-w-[260px] px-4 py-3.5">
                          <Link
                            href={`/app/projects/${proj.id}`}
                            className="break-words font-semibold text-navy-900 hover:underline"
                          >
                            {proj.name}
                          </Link>
                          <p className="mt-0.5 break-words text-[11px] text-ink-muted">
                            {proj.client_id ? (
                              <Link
                                href={`/app/crm/clients/${proj.client_id}`}
                                className="hover:underline"
                              >
                                {clientsMap[proj.client_id] ?? "Customer"}
                              </Link>
                            ) : (
                              "No linked customer"
                            )}
                          </p>
                        </td>
                        <td className="px-4 py-3.5">
                          <ProjectStatusBadge status={proj.status} />
                        </td>
                        <td className="px-4 py-3.5">
                          <PriorityBadge priority={proj.priority} />
                        </td>
                        <td className="whitespace-nowrap px-4 py-3.5 text-ink-secondary">
                          {formatShortDate(proj.due_date)}
                        </td>
                        <td className="max-w-[180px] break-all px-4 py-3.5 text-ink-secondary">
                          {proj.assigned_to
                            ? membersMap[proj.assigned_to] ?? "Team member"
                            : "Unassigned"}
                        </td>
                        <td className="whitespace-nowrap px-4 py-3.5 text-right">
                          <Link
                            href={`/app/projects/${proj.id}`}
                            className="font-medium text-navy-900 hover:underline"
                          >
                            View
                          </Link>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>

              {/* Mobile Cards */}
              <div className="space-y-2.5 md:hidden">
                {projects.map((proj) => (
                  <Link
                    key={proj.id}
                    href={`/app/projects/${proj.id}`}
                    className="block min-w-0 overflow-hidden rounded-xl border border-ivory-200 bg-white p-3.5 transition-colors hover:border-ivory-300 sm:p-4"
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0 flex-1">
                        <p className="break-words text-sm font-semibold text-navy-900">
                          {proj.name}
                        </p>
                        <p className="mt-0.5 break-words text-xs text-ink-muted">
                          {proj.client_id
                            ? clientsMap[proj.client_id] ?? "Customer"
                            : "No linked customer"}
                        </p>
                      </div>
                      <span className="shrink-0">
                        <ProjectStatusBadge status={proj.status} />
                      </span>
                    </div>

                    <div className="mt-2.5 flex flex-wrap items-center gap-2 text-[11px] text-ink-muted">
                      <PriorityBadge priority={proj.priority} />
                      <span>Due {formatShortDate(proj.due_date)}</span>
                    </div>

                    <div className="mt-3 flex flex-wrap items-center justify-between gap-x-3 gap-y-1 border-t border-ivory-200 pt-2.5 text-[11px] text-ink-muted">
                      <span className="min-w-0 truncate">
                        {proj.assigned_to
                          ? membersMap[proj.assigned_to] ?? "Team member"
                          : "Unassigned"}
                      </span>
                      <span className="shrink-0 font-medium text-navy-900">
                        View details
                      </span>
                    </div>
                  </Link>
                ))}
              </div>

              <CrmPagination
                total={projectsTotal}
                page={page}
                pageSize={PAGE_SIZE}
                label="projects"
                disabled={projectsLoading}
                onPageChange={(nextPage) =>
                  updateParams({ page: nextPage === 1 ? null : String(nextPage) })
                }
              />
            </>
          )}
        </div>
      )}

      {/* Tasks View */}
      {tab === "tasks" && (
        <div className="space-y-4">
          {tasksError &&
            (tasksErrorStatus === 403 ? (
              <ForbiddenBlock message={tasksError} />
            ) : (
              <ErrorBlock
                title="Could not load tasks"
                message={tasksError}
                onRetry={handleRefresh}
              />
            ))}

          {tasksLoading ? (
            <TableSkeleton rows={6} columns={5} />
          ) : tasksError ? null : tasks.length === 0 ? (
            <EmptyBlock
              title={
                noProjectsForTask && !hasFilters
                  ? "Create a project first"
                  : tasksTotal > 0 && page > 1
                    ? "No tasks on this page"
                    : hasFilters
                      ? "No matching tasks found"
                      : "No tasks yet"
              }
              description={
                noProjectsForTask && !hasFilters
                  ? "Every task must belong to a project. Create a project before adding tasks."
                  : tasksTotal > 0 && page > 1
                    ? "The current page is beyond the available results."
                    : hasFilters
                      ? "Try clearing your search or selecting another status or project filter."
                      : canModify
                        ? "Create your first task and link it to a project."
                        : "No tasks have been added to this organization yet."
              }
              action={
                noProjectsForTask && !hasFilters && canModify ? (
                  <Button
                    size="sm"
                    onClick={() => {
                      setEditingProject(null);
                      setProjectSheetOpen(true);
                    }}
                  >
                    <Plus className="h-4 w-4" />
                    New Project
                  </Button>
                ) : tasksTotal > 0 && page > 1 ? (
                  <Button
                    variant="outline"
                    size="sm"
                    onClick={() => updateParams({ page: null })}
                  >
                    Go to page 1
                  </Button>
                ) : hasFilters ? (
                  <Button variant="outline" size="sm" onClick={handleClearFilters}>
                    Clear filters
                  </Button>
                ) : canModify && !noProjectsForTask ? (
                  <Button
                    size="sm"
                    onClick={() => {
                      setEditingTask(null);
                      setTaskSheetOpen(true);
                    }}
                  >
                    <Plus className="h-4 w-4" />
                    New Task
                  </Button>
                ) : undefined
              }
            />
          ) : (
            <>
              {/* Desktop Table */}
              <div className="hidden overflow-x-auto rounded-xl border border-ivory-200 bg-white md:block">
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
                              setTaskSheetOpen(true);
                            }}
                            className="cursor-pointer break-words text-left font-semibold text-navy-900 hover:underline"
                          >
                            {task.title}
                          </button>
                          <p className="mt-0.5 break-words text-[11px] text-ink-muted">
                            <Link
                              href={`/app/projects/${task.project_id}`}
                              className="hover:underline"
                            >
                              {projectsMap[task.project_id] ?? "Project"}
                            </Link>
                          </p>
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
                                setTaskSheetOpen(true);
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
                                  setDeleteTaskError(null);
                                  setDeleteTaskTarget(task);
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
                    className="min-w-0 overflow-hidden rounded-xl border border-ivory-200 bg-white p-3.5 sm:p-4"
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0 flex-1">
                        <button
                          type="button"
                          onClick={() => {
                            setEditingTask(task);
                            setTaskSheetOpen(true);
                          }}
                          className="cursor-pointer break-words text-left text-sm font-semibold text-navy-900 hover:underline"
                        >
                          {task.title}
                        </button>
                        <p className="mt-0.5 break-words text-xs text-ink-muted">
                          <Link
                            href={`/app/projects/${task.project_id}`}
                            className="hover:underline"
                          >
                            {projectsMap[task.project_id] ?? "Project"}
                          </Link>
                        </p>
                      </div>
                      <span className="shrink-0">
                        <TaskStatusBadge status={task.status} />
                      </span>
                    </div>

                    <div className="mt-2.5 flex flex-wrap items-center gap-2 text-[11px] text-ink-muted">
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
                            setTaskSheetOpen(true);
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
                              setDeleteTaskError(null);
                              setDeleteTaskTarget(task);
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
                total={tasksTotal}
                page={page}
                pageSize={PAGE_SIZE}
                label="tasks"
                disabled={tasksLoading}
                onPageChange={(nextPage) =>
                  updateParams({ page: nextPage === 1 ? null : String(nextPage) })
                }
              />
            </>
          )}
        </div>
      )}

      {/* Slide-Over Project Form */}
      <ProjectFormSheet
        open={projectSheetOpen}
        onOpenChange={setProjectSheetOpen}
        organizationId={organizationId}
        members={members}
        clients={clients}
        clientsMap={clientsMap}
        clientsHasMore={clientsHasMore}
        project={editingProject}
        canSubmit={canModify}
        onSaved={(saved) => {
          setFeedback(`Project "${saved.name}" ${editingProject ? "updated" : "created"}.`);
          toast({
            variant: "success",
            title: editingProject ? "Project updated" : "Project created",
            description: saved.name,
          });
          void fetchProjectsLookup(organizationId);
          if (tab === "projects") {
            void fetchProjects(organizationId, {
              search: appliedSearch,
              status: projectStatusFilter,
              page,
            });
          }
        }}
      />

      {/* Slide-Over Task Form (Editable for owner/admin/manager, Read-only for staff) */}
      <TaskFormSheet
        open={taskSheetOpen}
        onOpenChange={setTaskSheetOpen}
        organizationId={organizationId}
        members={members}
        projects={projectLookup}
        projectsMap={projectsMap}
        projectsHasMore={projectsHasMore}
        defaultProjectId={projectIdFilter}
        task={editingTask}
        readOnly={!canModify && Boolean(editingTask)}
        canSubmit={canModify}
        onRequestDelete={
          canDelete
            ? (target) => {
                setDeleteTaskError(null);
                setDeleteTaskTarget(target);
              }
            : undefined
        }
        onSaved={(saved) => {
          setFeedback(`Task "${saved.title}" ${editingTask ? "updated" : "created"}.`);
          toast({
            variant: "success",
            title: editingTask ? "Task updated" : "Task created",
            description: saved.title,
          });
          if (tab === "tasks") {
            void fetchTasks(organizationId, {
              search: appliedSearch,
              status: taskStatusFilter,
              projectId: projectIdFilter,
              page,
            });
          }
        }}
      />

      {/* Task Delete Confirmation */}
      <ConfirmDialog
        open={Boolean(deleteTaskTarget)}
        onOpenChange={(next) => {
          if (!next) {
            setDeleteTaskTarget(null);
            setDeleteTaskError(null);
          }
        }}
        title="Delete this task?"
        description={
          deleteTaskTarget
            ? `"${deleteTaskTarget.title}" will be permanently deleted. This action cannot be undone.`
            : ""
        }
        confirmLabel="Delete Task"
        confirmVariant="destructive"
        busy={deleteTaskBusy}
        error={deleteTaskError}
        onConfirm={handleDeleteTaskConfirm}
      />
    </div>
  );
}
