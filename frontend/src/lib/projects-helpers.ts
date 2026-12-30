import type { MemberRole } from "../types/api";
import type {
  ProjectStatus,
  TaskStatus,
} from "../types/projects";

export type ProjectsTab = "projects" | "tasks";

const ALL_PROJECT_STATUSES: readonly ProjectStatus[] = [
  "planning",
  "active",
  "on_hold",
  "completed",
  "cancelled",
];

const ALL_TASK_STATUSES: readonly TaskStatus[] = [
  "todo",
  "in_progress",
  "review",
  "completed",
  "cancelled",
];

const UUID_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function parseProjectsTab(raw: string | null | undefined): ProjectsTab {
  return raw === "tasks" ? "tasks" : "projects";
}

export function parseProjectStatus(
  raw: string | null | undefined
): ProjectStatus | "" {
  if (raw && (ALL_PROJECT_STATUSES as readonly string[]).includes(raw)) {
    return raw as ProjectStatus;
  }
  return "";
}

export function parseTaskStatus(raw: string | null | undefined): TaskStatus | "" {
  if (raw && (ALL_TASK_STATUSES as readonly string[]).includes(raw)) {
    return raw as TaskStatus;
  }
  return "";
}

export function parseProjectIdParam(raw: string | null | undefined): string {
  if (raw && UUID_PATTERN.test(raw)) return raw;
  return "";
}

export function parseProjectsPage(raw: string | null | undefined): number {
  const n = Number.parseInt(raw ?? "1", 10);
  return Number.isFinite(n) && n >= 1 ? n : 1;
}

export interface ProjectListQueryInput {
  page: number;
  pageSize: number;
  search?: string | null;
  status?: ProjectStatus | "" | null;
}

export function buildProjectListParams({
  page,
  pageSize,
  search,
  status,
}: ProjectListQueryInput): string {
  const safePage = Number.isFinite(page) && page >= 1 ? Math.floor(page) : 1;
  const safeSize =
    Number.isFinite(pageSize) && pageSize >= 1 ? Math.floor(pageSize) : 20;
  const params = new URLSearchParams({
    skip: String((safePage - 1) * safeSize),
    limit: String(safeSize),
  });
  const trimmed = search?.trim();
  if (trimmed) params.set("search", trimmed.slice(0, 150));
  if (status && (ALL_PROJECT_STATUSES as readonly string[]).includes(status)) {
    params.set("status", status);
  }
  return params.toString();
}

export interface TaskListQueryInput {
  page: number;
  pageSize: number;
  search?: string | null;
  status?: TaskStatus | "" | null;
  projectId?: string | null;
}

export function buildTaskListParams({
  page,
  pageSize,
  search,
  status,
  projectId,
}: TaskListQueryInput): string {
  const safePage = Number.isFinite(page) && page >= 1 ? Math.floor(page) : 1;
  const safeSize =
    Number.isFinite(pageSize) && pageSize >= 1 ? Math.floor(pageSize) : 20;
  const params = new URLSearchParams({
    skip: String((safePage - 1) * safeSize),
    limit: String(safeSize),
  });
  const trimmed = search?.trim();
  if (trimmed) params.set("search", trimmed.slice(0, 150));
  if (status && (ALL_TASK_STATUSES as readonly string[]).includes(status)) {
    params.set("status", status);
  }
  if (projectId && UUID_PATTERN.test(projectId)) {
    params.set("project_id", projectId);
  }
  return params.toString();
}

export interface ProjectPermissions {
  canModify: boolean;
  canDelete: boolean;
}

export function getProjectPermissions(
  role: MemberRole | null | undefined,
  roleReady: boolean
): ProjectPermissions {
  if (!roleReady) {
    return { canModify: false, canDelete: false };
  }
  return {
    canModify: role === "owner" || role === "admin" || role === "manager",
    canDelete: role === "owner" || role === "admin",
  };
}

export interface TaskProgress {
  completed: number;
  activeTotal: number;
  total: number;
  percent: number;
}

/**
 * Compute authoritative task completion progress strictly when complete
 * status counts are available. Returns null on partial pages, missing data,
 * or zero non-cancelled tasks so progress is never misrepresented as 0%.
 */
export function computeTaskProgress(
  statusCounts: Record<TaskStatus, number> | null | undefined,
  total: number
): TaskProgress | null {
  if (!statusCounts || !Number.isFinite(total) || total <= 0) {
    return null;
  }
  const activeTotal = Math.max(0, total - (statusCounts.cancelled ?? 0));
  if (activeTotal <= 0) {
    return null;
  }
  const completed = Math.min(activeTotal, Math.max(0, statusCounts.completed ?? 0));
  const percent = Math.round((completed / activeTotal) * 100);
  return { completed, activeTotal, total, percent };
}
