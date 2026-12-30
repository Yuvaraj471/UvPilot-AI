"use client";

import * as React from "react";
import { AlertCircle, Loader2 } from "lucide-react";
import {
  PRIORITY_LABELS,
  PROJECT_STATUS_LABELS,
} from "@/components/projects/projects-badges";
import { Button } from "@/components/ui/button";
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetTitle,
} from "@/components/ui/sheet";
import { ApiError, backendApi } from "@/lib/api-client";
import type { TeamMemberResponse } from "@/types/api";
import type { ClientResponse } from "@/types/crm";
import {
  PROJECT_STATUSES,
  WORK_PRIORITIES,
  type ProjectCreate,
  type ProjectResponse,
  type ProjectStatus,
  type ProjectUpdate,
  type WorkPriority,
} from "@/types/projects";

interface ProjectFormSheetProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  organizationId: string;
  members: TeamMemberResponse[];
  clients: ClientResponse[];
  clientsMap?: Record<string, string>;
  clientsHasMore?: boolean;
  project?: ProjectResponse | null;
  canSubmit?: boolean;
  onSaved: (saved: ProjectResponse) => void;
}

export function ProjectFormSheet({
  open,
  onOpenChange,
  organizationId,
  members,
  clients,
  clientsMap = {},
  clientsHasMore = false,
  project = null,
  canSubmit = true,
  onSaved,
}: ProjectFormSheetProps) {
  const isEdit = Boolean(project);

  const [name, setName] = React.useState("");
  const [clientId, setClientId] = React.useState("");
  const [status, setStatus] = React.useState<ProjectStatus>("planning");
  const [priority, setPriority] = React.useState<WorkPriority>("medium");
  const [startDate, setStartDate] = React.useState("");
  const [dueDate, setDueDate] = React.useState("");
  const [assignedTo, setAssignedTo] = React.useState("");
  const [description, setDescription] = React.useState("");
  const [submitting, setSubmitting] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);

  const submitSeqRef = React.useRef(0);
  const currentOrgIdRef = React.useRef(organizationId);
  const canSubmitRef = React.useRef(canSubmit);
  React.useEffect(() => {
    currentOrgIdRef.current = organizationId;
    canSubmitRef.current = canSubmit;
  });

  // Invalidate any in-flight submit when org changes or write permission is revoked.
  React.useEffect(() => {
    submitSeqRef.current += 1;
    setSubmitting(false);
  }, [organizationId, canSubmit]);

  React.useEffect(() => {
    if (!open) return;
    setError(null);
    if (project) {
      setName(project.name);
      setClientId(project.client_id ?? "");
      setStatus(project.status);
      setPriority(project.priority);
      setStartDate(project.start_date ?? "");
      setDueDate(project.due_date ?? "");
      setAssignedTo(project.assigned_to ?? "");
      setDescription(project.description ?? "");
    } else {
      setName("");
      setClientId("");
      setStatus("planning");
      setPriority("medium");
      setStartDate("");
      setDueDate("");
      setAssignedTo("");
      setDescription("");
    }
  }, [open, project]);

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

  const unavailableClient = React.useMemo(() => {
    if (!clientId) return null;
    if (clients.some((c) => c.id === clientId)) return null;
    return clientsMap[clientId] ?? "Currently linked customer";
  }, [clientId, clients, clientsMap]);

  const handleSubmit = async (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    if (!canSubmit || !organizationId) return;
    setError(null);

    const submitOrgId = organizationId;
    const submitSeq = ++submitSeqRef.current;
    const isStale = () =>
      submitSeq !== submitSeqRef.current ||
      currentOrgIdRef.current !== submitOrgId ||
      !canSubmitRef.current;

    const trimmedName = name.trim();
    if (trimmedName.length < 2) {
      setError("Project name must contain at least 2 characters.");
      return;
    }

    const normClient = clientId.trim() || null;
    const normStart = startDate.trim() || null;
    const normDue = dueDate.trim() || null;
    const normAssigned = assignedTo.trim() || null;
    const normDescription = description.trim() || null;

    if (normStart && normDue && normDue < normStart) {
      setError("Project due date cannot be before its start date.");
      return;
    }

    setSubmitting(true);
    try {
      if (isEdit && project) {
        const patch: ProjectUpdate = {};
        if (trimmedName !== project.name) patch.name = trimmedName;
        if (normClient !== (project.client_id ?? null)) patch.client_id = normClient;
        if (status !== project.status) patch.status = status;
        if (priority !== project.priority) patch.priority = priority;
        if (normStart !== (project.start_date ?? null)) patch.start_date = normStart;
        if (normDue !== (project.due_date ?? null)) patch.due_date = normDue;
        if (normAssigned !== (project.assigned_to ?? null)) {
          patch.assigned_to = normAssigned;
        }
        if (normDescription !== (project.description ?? null)) {
          patch.description = normDescription;
        }

        if (Object.keys(patch).length === 0) {
          onOpenChange(false);
          return;
        }

        const updated = await backendApi<ProjectResponse>(`/projects/${project.id}`, {
          method: "PATCH",
          organizationId: submitOrgId,
          body: patch,
        });
        if (isStale()) return;
        onSaved(updated);
        onOpenChange(false);
      } else {
        const payload: ProjectCreate = {
          name: trimmedName,
          client_id: normClient,
          status,
          priority,
          start_date: normStart,
          due_date: normDue,
          assigned_to: normAssigned,
          description: normDescription,
        };
        const created = await backendApi<ProjectResponse>("/projects", {
          method: "POST",
          organizationId: submitOrgId,
          body: payload,
        });
        if (isStale()) return;
        onSaved(created);
        onOpenChange(false);
      }
    } catch (err) {
      if (isStale()) return;
      setError(
        err instanceof ApiError
          ? err.message
          : "Unable to save project right now. Please try again."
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
              {isEdit ? "Edit Project" : "New Project"}
            </SheetTitle>
            <SheetDescription className="mt-1 text-xs text-ink-muted">
              {isEdit
                ? "Update schedule, stage, customer link, or assigned team member."
                : "Create a project to organize deliverables and track tasks."}
            </SheetDescription>
          </div>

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
                  htmlFor="project-name"
                  className="block text-xs font-medium text-navy-900"
                >
                  Project Name *
                </label>
                <input
                  id="project-name"
                  type="text"
                  required
                  minLength={2}
                  maxLength={150}
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  disabled={submitting}
                  placeholder="e.g. Koramangala Store Rollout"
                  className="mt-1.5 h-10 w-full min-w-0 rounded-lg border border-ivory-300 bg-ivory-50/40 px-3 text-sm text-navy-900 focus:border-navy-900 focus:bg-white"
                />
              </div>

              <div className="min-w-0">
                <label
                  htmlFor="project-client"
                  className="block text-xs font-medium text-navy-900"
                >
                  Customer (optional)
                </label>
                <select
                  id="project-client"
                  value={clientId}
                  onChange={(e) => setClientId(e.target.value)}
                  disabled={submitting}
                  className="mt-1.5 h-10 w-full min-w-0 rounded-lg border border-ivory-300 bg-ivory-50/40 px-3 text-sm text-navy-900 focus:border-navy-900 focus:bg-white"
                >
                  <option value="">No linked customer</option>
                  {unavailableClient && (
                    <option value={clientId}>{unavailableClient}</option>
                  )}
                  {clients.map((client) => (
                    <option key={client.id} value={client.id}>
                      {client.company
                        ? `${client.name} (${client.company})`
                        : client.name}
                    </option>
                  ))}
                </select>
                {clientsHasMore && (
                  <p className="mt-1 text-[11px] text-ink-muted">
                    Showing the latest 100 customers.
                  </p>
                )}
              </div>

              <div className="grid gap-4 sm:grid-cols-2">
                <div className="min-w-0">
                  <label
                    htmlFor="project-status"
                    className="block text-xs font-medium text-navy-900"
                  >
                    Status
                  </label>
                  <select
                    id="project-status"
                    value={status}
                    onChange={(e) => setStatus(e.target.value as ProjectStatus)}
                    disabled={submitting}
                    className="mt-1.5 h-10 w-full min-w-0 rounded-lg border border-ivory-300 bg-ivory-50/40 px-3 text-sm text-navy-900 focus:border-navy-900 focus:bg-white"
                  >
                    {PROJECT_STATUSES.map((s) => (
                      <option key={s} value={s}>
                        {PROJECT_STATUS_LABELS[s]}
                      </option>
                    ))}
                  </select>
                </div>

                <div className="min-w-0">
                  <label
                    htmlFor="project-priority"
                    className="block text-xs font-medium text-navy-900"
                  >
                    Priority
                  </label>
                  <select
                    id="project-priority"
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
                    htmlFor="project-start-date"
                    className="block text-xs font-medium text-navy-900"
                  >
                    Start Date
                  </label>
                  <input
                    id="project-start-date"
                    type="date"
                    value={startDate}
                    onChange={(e) => setStartDate(e.target.value)}
                    disabled={submitting}
                    className="mt-1.5 h-10 w-full min-w-0 rounded-lg border border-ivory-300 bg-ivory-50/40 px-3 text-sm text-navy-900 focus:border-navy-900 focus:bg-white"
                  />
                </div>

                <div className="min-w-0">
                  <label
                    htmlFor="project-due-date"
                    className="block text-xs font-medium text-navy-900"
                  >
                    Due Date
                  </label>
                  <input
                    id="project-due-date"
                    type="date"
                    value={dueDate}
                    min={startDate || undefined}
                    onChange={(e) => setDueDate(e.target.value)}
                    disabled={submitting}
                    className="mt-1.5 h-10 w-full min-w-0 rounded-lg border border-ivory-300 bg-ivory-50/40 px-3 text-sm text-navy-900 focus:border-navy-900 focus:bg-white"
                  />
                </div>
              </div>

              <div className="min-w-0">
                <label
                  htmlFor="project-assignee"
                  className="block text-xs font-medium text-navy-900"
                >
                  Assigned to
                </label>
                <select
                  id="project-assignee"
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

              <div className="min-w-0">
                <label
                  htmlFor="project-description"
                  className="block text-xs font-medium text-navy-900"
                >
                  Description
                </label>
                <textarea
                  id="project-description"
                  rows={4}
                  value={description}
                  onChange={(e) => setDescription(e.target.value)}
                  disabled={submitting}
                  placeholder="Scope, key milestones, or delivery details..."
                  className="mt-1.5 w-full min-w-0 rounded-lg border border-ivory-300 bg-ivory-50/40 px-3 py-2 text-sm text-navy-900 focus:border-navy-900 focus:bg-white"
                />
              </div>
            </div>

            <div className="flex flex-col-reverse gap-2 border-t border-ivory-200 px-4 py-3.5 sm:flex-row sm:justify-end sm:px-6 sm:py-4">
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
                  "Create project"
                )}
              </Button>
            </div>
          </form>
        </div>
      </SheetContent>
    </Sheet>
  );
}
