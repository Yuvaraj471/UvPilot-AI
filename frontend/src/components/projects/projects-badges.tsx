"use client";

import { Badge } from "@/components/ui/badge";
import type { ProjectStatus, TaskStatus, WorkPriority } from "@/types/projects";

export const PROJECT_STATUS_LABELS: Record<ProjectStatus, string> = {
  planning: "Planning",
  active: "Active",
  on_hold: "On Hold",
  completed: "Completed",
  cancelled: "Cancelled",
};

const PROJECT_STATUS_VARIANT: Record<
  ProjectStatus,
  "default" | "navySoft" | "amber" | "sage" | "crimson"
> = {
  planning: "default",
  active: "navySoft",
  on_hold: "amber",
  completed: "sage",
  cancelled: "crimson",
};

export const TASK_STATUS_LABELS: Record<TaskStatus, string> = {
  todo: "To Do",
  in_progress: "In Progress",
  review: "Review",
  completed: "Completed",
  cancelled: "Cancelled",
};

const TASK_STATUS_VARIANT: Record<
  TaskStatus,
  "default" | "navySoft" | "orange" | "sage" | "crimson"
> = {
  todo: "default",
  in_progress: "navySoft",
  review: "orange",
  completed: "sage",
  cancelled: "crimson",
};

export const PRIORITY_LABELS: Record<WorkPriority, string> = {
  low: "Low",
  medium: "Medium",
  high: "High",
  urgent: "Urgent",
};

const PRIORITY_VARIANT: Record<
  WorkPriority,
  "default" | "navySoft" | "amber" | "crimson"
> = {
  low: "default",
  medium: "navySoft",
  high: "amber",
  urgent: "crimson",
};

export function ProjectStatusBadge({ status }: { status: ProjectStatus }) {
  return (
    <Badge
      variant={PROJECT_STATUS_VARIANT[status]}
      className="text-[11px] font-medium"
    >
      {PROJECT_STATUS_LABELS[status]}
    </Badge>
  );
}

export function TaskStatusBadge({ status }: { status: TaskStatus }) {
  return (
    <Badge
      variant={TASK_STATUS_VARIANT[status]}
      className="text-[11px] font-medium"
    >
      {TASK_STATUS_LABELS[status]}
    </Badge>
  );
}

export function PriorityBadge({ priority }: { priority: WorkPriority }) {
  return (
    <Badge
      variant={PRIORITY_VARIANT[priority]}
      className="text-[11px] font-medium"
    >
      {PRIORITY_LABELS[priority]}
    </Badge>
  );
}
