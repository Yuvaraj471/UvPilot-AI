/**
 * Exact TypeScript mirrors of FastAPI Projects & Tasks Pydantic schemas.
 * Source of truth:
 *   - E:\UvPilot-AI\app\schemas\project.py
 *   - E:\UvPilot-AI\app\schemas\task.py
 */

export type ProjectStatus =
  | "planning"
  | "active"
  | "on_hold"
  | "completed"
  | "cancelled";

export type TaskStatus =
  | "todo"
  | "in_progress"
  | "review"
  | "completed"
  | "cancelled";

export type WorkPriority = "low" | "medium" | "high" | "urgent";

export const PROJECT_STATUSES: readonly ProjectStatus[] = [
  "planning",
  "active",
  "on_hold",
  "completed",
  "cancelled",
];

export const TASK_STATUSES: readonly TaskStatus[] = [
  "todo",
  "in_progress",
  "review",
  "completed",
  "cancelled",
];

export const WORK_PRIORITIES: readonly WorkPriority[] = [
  "low",
  "medium",
  "high",
  "urgent",
];

export interface ProjectCreate {
  client_id?: string | null;
  name: string;
  description?: string | null;
  status?: ProjectStatus;
  priority?: WorkPriority;
  start_date?: string | null; // YYYY-MM-DD
  due_date?: string | null; // YYYY-MM-DD
  assigned_to?: string | null;
}

export interface ProjectUpdate {
  client_id?: string | null;
  name?: string;
  description?: string | null;
  status?: ProjectStatus;
  priority?: WorkPriority;
  start_date?: string | null;
  due_date?: string | null;
  assigned_to?: string | null;
}

export interface ProjectResponse {
  id: string;
  organization_id: string;
  client_id: string | null;
  name: string;
  description: string | null;
  status: ProjectStatus;
  priority: WorkPriority;
  start_date: string | null;
  due_date: string | null;
  created_by: string;
  assigned_to: string | null;
  created_at: string;
  updated_at: string;
}

export interface ProjectListResponse {
  items: ProjectResponse[];
  total: number;
  skip: number;
  limit: number;
}

export interface TaskCreate {
  project_id: string;
  title: string;
  description?: string | null;
  status?: TaskStatus;
  priority?: WorkPriority;
  due_date?: string | null; // YYYY-MM-DD
  assigned_to?: string | null;
}

export interface TaskUpdate {
  project_id?: string; // Never null (rejected with 422 by backend)
  title?: string;
  description?: string | null;
  status?: TaskStatus;
  priority?: WorkPriority;
  due_date?: string | null;
  assigned_to?: string | null;
}

export interface TaskResponse {
  id: string;
  organization_id: string;
  project_id: string;
  title: string;
  description: string | null;
  status: TaskStatus;
  priority: WorkPriority;
  due_date: string | null;
  created_by: string;
  assigned_to: string | null;
  created_at: string;
  updated_at: string;
}

export interface TaskListResponse {
  items: TaskResponse[];
  total: number;
  skip: number;
  limit: number;
}
