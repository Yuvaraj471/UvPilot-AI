"use client";

import * as React from "react";
import Link from "next/link";
import { AlertCircle, Loader2, Trash2 } from "lucide-react";
import {
  PRIORITY_LABELS,
  PriorityBadge,
  TASK_STATUS_LABELS,
  TaskStatusBadge,
} from "@/components/projects/projects-badges";
import { Button } from "@/components/ui/button";
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetTitle,
} from "@/components/ui/sheet";
import { ApiError, backendApi } from "@/lib/api-client";
import { formatDateTime, formatShortDate } from "@/lib/date-ranges";
import type { TeamMemberResponse } from "@/types/api";
import {
  TASK_STATUSES,
  WORK_PRIORITIES,
  type ProjectResponse,
  type TaskCreate,
  type TaskResponse,
  type TaskStatus,
  type TaskUpdate,
  type WorkPriority,
} from "@/types/projects";

interface TaskFormSheetProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  organizationId: string;
  members: TeamMemberResponse[];
  projects: ProjectResponse[];
  projectsMap?: Record<string, string>;
  projectsHasMore?: boolean;
  defaultProjectId?: string;
  task?: TaskResponse | null;
  readOnly?: boolean;
  canSubmit?: boolean;
  onSaved?: (saved: TaskResponse) => void;
  onRequestDelete?: (task: TaskResponse) => void;
}

export function TaskFormSheet({
  open,
  onOpenChange,
  organizationId,
  members,
  projects,
  projectsMap = {},
  projectsHasMore = false,
  defaultProjectId = "",
  task = null,
  readOnly = false,
  canSubmit = true,
  onSaved,
  onRequestDelete,
}: TaskFormSheetProps) {
  const isEdit = Boolean(task);

  const [projectId, setProjectId] = React.useState("");
  const [title, setTitle] = React.useState("");
  const [status, setStatus] = React.useState<TaskStatus>("todo");
  const [priority, setPriority] = React.useState<WorkPriority>("medium");
  const [dueDate, setDueDate] = React.useState("");
  const [assignedTo, setAssignedTo] = React.useState("");
  const [description, setDescription] = React.useState("");
  const [submitting, setSubmitting] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);
  const [titleError, setTitleError] = React.useState<string | null>(null);

  const titleInputRef = React.useRef<HTMLInputElement | null>(null);
  const wasOpenRef = React.useRef(false);
  const initializedKeyRef = React.useRef<string | null | undefined>(undefined);

  // Keep latest prop values in refs so lookup reference updates never reset user edits.
  const taskRef = React.useRef(task);
  const defaultProjectIdRef = React.useRef(defaultProjectId);
  const projectsRef = React.useRef(projects);
  const submitSeqRef = React.useRef(0);
  const currentOrgIdRef = React.useRef(organizationId);
  const canSubmitRef = React.useRef(canSubmit);
  const readOnlyRef = React.useRef(readOnly);
  React.useEffect(() => {
    taskRef.current = task;
    defaultProjectIdRef.current = defaultProjectId;
    projectsRef.current = projects;
    currentOrgIdRef.current = organizationId;
    canSubmitRef.current = canSubmit;
    readOnlyRef.current = readOnly;
  });

  // Invalidate any in-flight submit when org changes, sheet becomes read-only, or write permission drops.
  React.useEffect(() => {
    submitSeqRef.current += 1;
    setSubmitting(false);
  }, [organizationId, canSubmit, readOnly]);

  const taskKey = task?.id ?? null;

  React.useEffect(() => {
    if (!open) {
      wasOpenRef.current = false;
      initializedKeyRef.current = undefined;
      return;
    }

    const justOpened = !wasOpenRef.current;
    const taskSwitched = initializedKeyRef.current !== taskKey;
    wasOpenRef.current = true;

    if (!justOpened && !taskSwitched) {
      return;
    }

    initializedKeyRef.current = taskKey;
    setError(null);
    setTitleError(null);

    const currentTask = taskRef.current;
    if (currentTask) {
      setProjectId(currentTask.project_id);
      setTitle(currentTask.title);
      setStatus(currentTask.status);
      setPriority(currentTask.priority);
      setDueDate(currentTask.due_date ?? "");
      setAssignedTo(currentTask.assigned_to ?? "");
      setDescription(currentTask.description ?? "");
    } else {
      setProjectId(
        defaultProjectIdRef.current || projectsRef.current[0]?.id || ""
      );
      setTitle("");
      setStatus("todo");
      setPriority("medium");
      setDueDate("");
      setAssignedTo("");
      setDescription("");
    }
  }, [open, taskKey]);

  // Backfill default project only if Create mode opened before projects loaded.
  React.useEffect(() => {
    if (!open || taskKey !== null) return;
    setProjectId((prev) => prev || defaultProjectId || projects[0]?.id || "");
  }, [open, taskKey, defaultProjectId, projects]);

  const activeMembers = React.useMemo(
    () => members.filter((m) => m.is_active),
    [members]
  );

  const unavailableAssignee = React.useMemo(() => {
    if (!assignedTo) return null;
    if (activeMembers.some((m) => m.user_id === assignedTo)) return null;
    const match = members.find((m) => m.user_id === assignedTo);
    return match ? `${match.email} (inactive)` : "Currently assigned member";
  }, [assignedTo, activeMembers, members]);

  const unavailableProject = React.useMemo(() => {
    if (!projectId) return null;
    if (projects.some((p) => p.id === projectId)) return null;
    return projectsMap[projectId] ?? "Currently linked project";
  }, [projectId, projects, projectsMap]);

  const resolveProjectLabel = (id: string) =>
    projects.find((p) => p.id === id)?.name ?? projectsMap[id] ?? "Project";

  const resolveAssigneeLabel = (userId: string | null) => {
    if (!userId) return "Unassigned";
    return members.find((m) => m.user_id === userId)?.email ?? "Team member";
  };

  const handleSubmit = async (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    if (readOnly || !canSubmit || !organizationId) return;
    setError(null);
    setTitleError(null);

    const submitOrgId = organizationId;
    const submitSeq = ++submitSeqRef.current;
    const isStale = () =>
      submitSeq !== submitSeqRef.current ||
      currentOrgIdRef.current !== submitOrgId ||
      !canSubmitRef.current ||
      readOnlyRef.current;

    const trimmedTitle = title.trim();
    if (trimmedTitle.length < 2) {
      setTitleError("Task title must contain at least 2 characters.");
      titleInputRef.current?.focus();
      return;
    }
    if (!projectId.trim()) {
      setError("Please select a project for this task.");
      return;
    }

    const normDue = dueDate.trim() || null;
    const normAssigned = assignedTo.trim() || null;
    const normDescription = description.trim() || null;

    setSubmitting(true);
    try {
      if (isEdit && task) {
        const patch: TaskUpdate = {};
        if (projectId !== task.project_id) patch.project_id = projectId;
        if (trimmedTitle !== task.title) patch.title = trimmedTitle;
        if (status !== task.status) patch.status = status;
        if (priority !== task.priority) patch.priority = priority;
        if (normDue !== (task.due_date ?? null)) patch.due_date = normDue;
        if (normAssigned !== (task.assigned_to ?? null)) {
          patch.assigned_to = normAssigned;
        }
        if (normDescription !== (task.description ?? null)) {
          patch.description = normDescription;
        }

        if (Object.keys(patch).length === 0) {
          onOpenChange(false);
          return;
        }

        const updated = await backendApi<TaskResponse>(`/tasks/${task.id}`, {
          method: "PATCH",
          organizationId: submitOrgId,
          body: patch,
        });
        if (isStale()) return;
        onSaved?.(updated);
        onOpenChange(false);
      } else {
        const payload: TaskCreate = {
          project_id: projectId,
          title: trimmedTitle,
          status,
          priority,
          due_date: normDue,
          assigned_to: normAssigned,
          description: normDescription,
        };
        const created = await backendApi<TaskResponse>("/tasks", {
          method: "POST",
          organizationId: submitOrgId,
          body: payload,
        });
        if (isStale()) return;
        onSaved?.(created);
        onOpenChange(false);
      }
    } catch (err) {
      if (isStale()) return;
      setError(
        err instanceof ApiError
          ? err.message
          : "Unable to save task right now. Please try again."
      );
    } finally {
      if (!isStale()) {
        setSubmitting(false);
      }
    }
  };

  return (
    <Sheet
      open={open}
      onOpenChange={(next) => {
        if (!submitting) onOpenChange(next);
      }}
    >
      <SheetContent className="h-dvh max-w-[440px] bg-white p-0">
        <div className="flex h-full min-h-0 flex-col">
          <div className="border-b border-ivory-200 px-4 py-4 pr-16 sm:px-6 sm:py-5">
            <SheetTitle className="font-sans text-lg font-semibold text-navy-900">
              {readOnly ? "Task Details" : isEdit ? "Edit Task" : "New Task"}
            </SheetTitle>
            <SheetDescription className="mt-1 text-xs text-ink-muted">
              {readOnly
                ? "Read-only view based on your current organization role."
                : isEdit
                  ? "Update task progress, priority, deadline, or assignee."
                  : "Add a deliverable or action item to a project."}
            </SheetDescription>
          </div>

          {readOnly && task ? (
            <div className="flex min-h-0 flex-1 flex-col">
              <div className="flex-1 space-y-5 overflow-y-auto px-4 py-4 sm:px-6 sm:py-5">
                <div>
                  <h3 className="break-words text-base font-semibold text-navy-900">
                    {task.title}
                  </h3>
                  <div className="mt-2 flex flex-wrap items-center gap-2">
                    <TaskStatusBadge status={task.status} />
                    <PriorityBadge priority={task.priority} />
                  </div>
                </div>

                <dl className="grid gap-4 border-t border-ivory-200 pt-4 text-sm sm:grid-cols-2">
                  <div className="min-w-0 sm:col-span-2">
                    <dt className="text-xs text-ink-muted">Project</dt>
                    <dd className="mt-0.5 break-words font-medium text-navy-900">
                      <Link
                        href={`/app/projects/${task.project_id}`}
                        onClick={() => onOpenChange(false)}
                        className="hover:underline"
                      >
                        {resolveProjectLabel(task.project_id)}
                      </Link>
                    </dd>
                  </div>
                  <div className="min-w-0">
                    <dt className="text-xs text-ink-muted">Due Date</dt>
                    <dd className="mt-0.5 font-medium text-navy-900">
                      {formatShortDate(task.due_date)}
                    </dd>
                  </div>
                  <div className="min-w-0">
                    <dt className="text-xs text-ink-muted">Assigned To</dt>
                    <dd className="mt-0.5 [overflow-wrap:anywhere] font-medium text-navy-900">
                      {resolveAssigneeLabel(task.assigned_to)}
                    </dd>
                  </div>
                </dl>

                <div className="border-t border-ivory-200 pt-4">
                  <p className="text-xs font-semibold text-navy-900">Description</p>
                  <p className="mt-1.5 whitespace-pre-wrap [overflow-wrap:anywhere] text-sm leading-relaxed text-ink-secondary">
                    {task.description || "No description provided."}
                  </p>
                </div>

                <dl className="space-y-2 border-t border-ivory-200 pt-4 text-xs">
                  <div className="flex flex-col gap-0.5 sm:flex-row sm:justify-between">
                    <dt className="text-ink-muted">Created</dt>
                    <dd className="font-medium text-navy-900">
                      {formatDateTime(task.created_at)}
                    </dd>
                  </div>
                  <div className="flex flex-col gap-0.5 sm:flex-row sm:justify-between">
                    <dt className="text-ink-muted">Last updated</dt>
                    <dd className="font-medium text-navy-900">
                      {formatDateTime(task.updated_at)}
                    </dd>
                  </div>
                </dl>
              </div>

              <div className="flex justify-end border-t border-ivory-200 px-4 py-3.5 sm:px-6 sm:py-4">
                <Button
                  type="button"
                  variant="outline"
                  onClick={() => onOpenChange(false)}
                  className="w-full sm:w-auto"
                >
                  Close
                </Button>
              </div>
            </div>
          ) : (
            <form
              onSubmit={handleSubmit}
              className="flex min-h-0 flex-1 flex-col overflow-hidden"
              noValidate
            >
              <div className="flex-1 space-y-4 overflow-y-auto px-4 py-4 sm:px-6 sm:py-5">
                {error && (
                  <div
                    role="alert"
                    className="flex items-start gap-2 rounded-lg border border-status-crimson/25 bg-status-crimson-soft p-3 text-xs text-status-crimson"
                  >
                    <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
                    <span className="min-w-0 [overflow-wrap:anywhere]">{error}</span>
                  </div>
                )}

                <div className="min-w-0">
                  <label
                    htmlFor="task-project"
                    className="block text-xs font-medium text-navy-900"
                  >
                    Project *
                  </label>
                  <select
                    id="task-project"
                    required
                    value={projectId}
                    onChange={(e) => setProjectId(e.target.value)}
                    disabled={submitting}
                    className="mt-1.5 h-10 w-full min-w-0 rounded-lg border border-ivory-300 bg-ivory-50/40 px-3 text-sm text-navy-900 focus:border-navy-900 focus:bg-white"
                  >
                    {!projectId && <option value="">Select a project...</option>}
                    {unavailableProject && (
                      <option value={projectId}>{unavailableProject}</option>
                    )}
                    {projects.map((p) => (
                      <option key={p.id} value={p.id}>
                        {p.name}
                      </option>
                    ))}
                  </select>
                  {projectsHasMore && (
                    <p className="mt-1 text-[11px] text-ink-muted">
                      Showing the latest 100 projects.
                    </p>
                  )}
                </div>

                <div className="min-w-0">
                  <label
                    htmlFor="task-title"
                    className="block text-xs font-medium text-navy-900"
                  >
                    Task Title *
                  </label>
                  <input
                    ref={titleInputRef}
                    id="task-title"
                    type="text"
                    required
                    minLength={2}
                    maxLength={200}
                    value={title}
                    aria-invalid={Boolean(titleError)}
                    aria-describedby={titleError ? "task-title-error" : undefined}
                    onChange={(e) => {
                      const nextValue = e.target.value;
                      setTitle(nextValue);
                      if (titleError && nextValue.trim().length >= 2) {
                        setTitleError(null);
                      }
                    }}
                    disabled={submitting}
                    placeholder="e.g. Confirm display shelving delivery"
                    className={
                      titleError
                        ? "mt-1.5 h-10 w-full min-w-0 rounded-lg border border-status-crimson bg-status-crimson-soft/20 px-3 text-sm text-navy-900 focus:border-status-crimson focus:bg-white"
                        : "mt-1.5 h-10 w-full min-w-0 rounded-lg border border-ivory-300 bg-ivory-50/40 px-3 text-sm text-navy-900 focus:border-navy-900 focus:bg-white"
                    }
                  />
                  {titleError && (
                    <p
                      id="task-title-error"
                      role="alert"
                      className="mt-1.5 text-xs text-status-crimson"
                    >
                      {titleError}
                    </p>
                  )}
                </div>

                <div className="grid gap-4 sm:grid-cols-2">
                  <div className="min-w-0">
                    <label
                      htmlFor="task-status"
                      className="block text-xs font-medium text-navy-900"
                    >
                      Status
                    </label>
                    <select
                      id="task-status"
                      value={status}
                      onChange={(e) => setStatus(e.target.value as TaskStatus)}
                      disabled={submitting}
                      className="mt-1.5 h-10 w-full min-w-0 rounded-lg border border-ivory-300 bg-ivory-50/40 px-3 text-sm text-navy-900 focus:border-navy-900 focus:bg-white"
                    >
                      {TASK_STATUSES.map((s) => (
                        <option key={s} value={s}>
                          {TASK_STATUS_LABELS[s]}
                        </option>
                      ))}
                    </select>
                  </div>

                  <div className="min-w-0">
                    <label
                      htmlFor="task-priority"
                      className="block text-xs font-medium text-navy-900"
                    >
                      Priority
                    </label>
                    <select
                      id="task-priority"
                      value={priority}
                      onChange={(e) => setPriority(e.target.value as WorkPriority)}
                      disabled={submitting}
                      className="mt-1.5 h-10 w-full min-w-0 rounded-lg border border-ivory-300 bg-ivory-50/40 px-3 text-sm text-navy-900 focus:border-navy-900 focus:bg-white"
                    >
                      {WORK_PRIORITIES.map((p) => (
                        <option key={p} value={p}>
                          {PRIORITY_LABELS[p]}
                        </option>
                      ))}
                    </select>
                  </div>
                </div>

                <div className="grid gap-4 sm:grid-cols-2">
                  <div className="min-w-0">
                    <label
                      htmlFor="task-due-date"
                      className="block text-xs font-medium text-navy-900"
                    >
                      Due Date
                    </label>
                    <input
                      id="task-due-date"
                      type="date"
                      value={dueDate}
                      onChange={(e) => setDueDate(e.target.value)}
                      disabled={submitting}
                      className="mt-1.5 h-10 w-full min-w-0 rounded-lg border border-ivory-300 bg-ivory-50/40 px-3 text-sm text-navy-900 focus:border-navy-900 focus:bg-white"
                    />
                  </div>

                  <div className="min-w-0">
                    <label
                      htmlFor="task-assignee"
                      className="block text-xs font-medium text-navy-900"
                    >
                      Assigned to
                    </label>
                    <select
                      id="task-assignee"
                      value={assignedTo}
                      onChange={(e) => setAssignedTo(e.target.value)}
                      disabled={submitting}
                      className="mt-1.5 h-10 w-full min-w-0 rounded-lg border border-ivory-300 bg-ivory-50/40 px-3 text-sm text-navy-900 focus:border-navy-900 focus:bg-white"
                    >
                      <option value="">Unassigned</option>
                      {unavailableAssignee && (
                        <option value={assignedTo}>{unavailableAssignee}</option>
                      )}
                      {activeMembers.map((member) => (
                        <option key={member.user_id} value={member.user_id}>
                          {member.email}
                        </option>
                      ))}
                    </select>
                  </div>
                </div>

                <div className="min-w-0">
                  <label
                    htmlFor="task-description"
                    className="block text-xs font-medium text-navy-900"
                  >
                    Description
                  </label>
                  <textarea
                    id="task-description"
                    rows={4}
                    value={description}
                    onChange={(e) => setDescription(e.target.value)}
                    disabled={submitting}
                    placeholder="Details, acceptance notes, or handoff context..."
                    className="mt-1.5 w-full min-w-0 rounded-lg border border-ivory-300 bg-ivory-50/40 px-3 py-2 text-sm text-navy-900 focus:border-navy-900 focus:bg-white"
                  />
                </div>
              </div>

              <div className="flex flex-col-reverse gap-2 border-t border-ivory-200 px-4 py-3.5 sm:flex-row sm:items-center sm:justify-between sm:px-6 sm:py-4">
                <div className="w-full sm:w-auto">
                  {isEdit && task && onRequestDelete && (
                    <Button
                      type="button"
                      variant="outline"
                      disabled={submitting}
                      onClick={() => onRequestDelete(task)}
                      className="w-full border-status-crimson/30 text-status-crimson hover:bg-status-crimson-soft sm:w-auto"
                    >
                      <Trash2 className="h-3.5 w-3.5 shrink-0" />
                      Delete
                    </Button>
                  )}
                </div>

                <div className="flex flex-col-reverse gap-2 sm:flex-row">
                  <Button
                    type="button"
                    variant="outline"
                    disabled={submitting}
                    onClick={() => onOpenChange(false)}
                    className="w-full sm:w-auto"
                  >
                    Cancel
                  </Button>
                  <Button
                    type="submit"
                    variant="default"
                    disabled={submitting || !canSubmit}
                    className="w-full sm:w-auto"
                  >
                    {submitting ? (
                      <>
                        <Loader2 className="h-4 w-4 animate-spin" />
                        Saving...
                      </>
                    ) : isEdit ? (
                      "Save changes"
                    ) : (
                      "Create task"
                    )}
                  </Button>
                </div>
              </div>
            </form>
          )}
        </div>
      </SheetContent>
    </Sheet>
  );
}
