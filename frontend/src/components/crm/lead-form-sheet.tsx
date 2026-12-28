"use client";

import * as React from "react";
import { AlertCircle, Loader2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetTitle,
} from "@/components/ui/sheet";
import { ApiError, backendApi } from "@/lib/api-client";
import type { TeamMemberResponse } from "@/types/api";
import {
  LEAD_EDITABLE_STATUSES,
  type LeadCreate,
  type LeadEditableStatus,
  type LeadResponse,
  type LeadUpdate,
} from "@/types/crm";

interface LeadFormSheetProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  organizationId: string;
  members: TeamMemberResponse[];
  lead?: LeadResponse | null; // if provided -> Edit mode
  onSaved: (saved: LeadResponse) => void;
}

const STATUS_LABELS: Record<LeadEditableStatus, string> = {
  new: "New",
  contacted: "Contacted",
  qualified: "Qualified",
  lost: "Lost",
};

export function LeadFormSheet({
  open,
  onOpenChange,
  organizationId,
  members,
  lead = null,
  onSaved,
}: LeadFormSheetProps) {
  const isEdit = Boolean(lead);

  const [name, setName] = React.useState("");
  const [email, setEmail] = React.useState("");
  const [phone, setPhone] = React.useState("");
  const [company, setCompany] = React.useState("");
  const [source, setSource] = React.useState("");
  const [status, setStatus] = React.useState<LeadEditableStatus>("new");
  const [assignedTo, setAssignedTo] = React.useState("");
  const [notes, setNotes] = React.useState("");
  const [submitting, setSubmitting] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);

  React.useEffect(() => {
    if (!open) return;
    setError(null);
    if (lead) {
      setName(lead.name);
      setEmail(lead.email ?? "");
      setPhone(lead.phone ?? "");
      setCompany(lead.company ?? "");
      setSource(lead.source ?? "");
      setStatus(
        lead.status === "converted"
          ? "qualified"
          : lead.status
      );
      setAssignedTo(lead.assigned_to ?? "");
      setNotes(lead.notes ?? "");
    } else {
      setName("");
      setEmail("");
      setPhone("");
      setCompany("");
      setSource("");
      setStatus("new");
      setAssignedTo("");
      setNotes("");
    }
  }, [open, lead]);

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

  const handleSubmit = async (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    setError(null);

    const trimmedName = name.trim();
    if (trimmedName.length < 2) {
      setError("Lead name must contain at least 2 characters.");
      return;
    }

    const normEmail = email.trim() || null;
    const normPhone = phone.trim() || null;
    const normCompany = company.trim() || null;
    const normSource = source.trim() || null;
    const normNotes = notes.trim() || null;
    const normAssigned = assignedTo.trim() || null;

    setSubmitting(true);
    try {
      if (isEdit && lead) {
        // Send only changed fields to satisfy PATCH semantics and avoid empty 400 errors.
        const patch: LeadUpdate = {};
        if (trimmedName !== lead.name) patch.name = trimmedName;
        if (normEmail !== (lead.email ?? null)) patch.email = normEmail;
        if (normPhone !== (lead.phone ?? null)) patch.phone = normPhone;
        if (normCompany !== (lead.company ?? null)) patch.company = normCompany;
        if (normSource !== (lead.source ?? null)) patch.source = normSource;
        if (lead.status !== "converted" && status !== lead.status) patch.status = status;
        if (normNotes !== (lead.notes ?? null)) patch.notes = normNotes;
        if (normAssigned !== (lead.assigned_to ?? null)) patch.assigned_to = normAssigned;

        if (Object.keys(patch).length === 0) {
          onOpenChange(false);
          return;
        }

        const updated = await backendApi<LeadResponse>(`/leads/${lead.id}`, {
          method: "PATCH",
          organizationId,
          body: patch,
        });
        onSaved(updated);
        onOpenChange(false);
      } else {
        const payload: LeadCreate = {
          name: trimmedName,
          email: normEmail,
          phone: normPhone,
          company: normCompany,
          source: normSource,
          status,
          notes: normNotes,
          assigned_to: normAssigned,
        };
        const created = await backendApi<LeadResponse>("/leads", {
          method: "POST",
          organizationId,
          body: payload,
        });
        onSaved(created);
        onOpenChange(false);
      }
    } catch (err) {
      setError(
        err instanceof ApiError
          ? err.message
          : "Unable to save lead right now. Please try again."
      );
    } finally {
      setSubmitting(false);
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
              {isEdit ? "Edit Lead" : "New Lead"}
            </SheetTitle>
            <SheetDescription className="mt-1 text-xs text-ink-muted">
              {isEdit
                ? "Update contact details, stage, or assigned team member."
                : "Capture a potential customer enquiry for your organization."}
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
                  htmlFor="lead-name"
                  className="block text-xs font-medium text-navy-900"
                >
                  Name *
                </label>
                <input
                  id="lead-name"
                  type="text"
                  required
                  minLength={2}
                  maxLength={150}
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  disabled={submitting}
                  placeholder="e.g. Ananya Deshmukh"
                  className="mt-1.5 h-10 w-full min-w-0 rounded-lg border border-ivory-300 bg-ivory-50/40 px-3 text-sm text-navy-900 focus:border-navy-900 focus:bg-white"
                />
              </div>

              <div className="grid gap-4 sm:grid-cols-2">
                <div className="min-w-0">
                  <label
                    htmlFor="lead-email"
                    className="block text-xs font-medium text-navy-900"
                  >
                    Email
                  </label>
                  <input
                    id="lead-email"
                    type="email"
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    disabled={submitting}
                    placeholder="name@company.in"
                    className="mt-1.5 h-10 w-full min-w-0 rounded-lg border border-ivory-300 bg-ivory-50/40 px-3 text-sm text-navy-900 focus:border-navy-900 focus:bg-white"
                  />
                </div>
                <div className="min-w-0">
                  <label
                    htmlFor="lead-phone"
                    className="block text-xs font-medium text-navy-900"
                  >
                    Phone
                  </label>
                  <input
                    id="lead-phone"
                    type="tel"
                    maxLength={20}
                    value={phone}
                    onChange={(e) => setPhone(e.target.value)}
                    disabled={submitting}
                    placeholder="+91 98765 43210"
                    className="mt-1.5 h-10 w-full min-w-0 rounded-lg border border-ivory-300 bg-ivory-50/40 px-3 text-sm text-navy-900 focus:border-navy-900 focus:bg-white"
                  />
                </div>
              </div>

              <div className="grid gap-4 sm:grid-cols-2">
                <div className="min-w-0">
                  <label
                    htmlFor="lead-company"
                    className="block text-xs font-medium text-navy-900"
                  >
                    Company
                  </label>
                  <input
                    id="lead-company"
                    type="text"
                    maxLength={150}
                    value={company}
                    onChange={(e) => setCompany(e.target.value)}
                    disabled={submitting}
                    placeholder="e.g. Deccan Retail"
                    className="mt-1.5 h-10 w-full min-w-0 rounded-lg border border-ivory-300 bg-ivory-50/40 px-3 text-sm text-navy-900 focus:border-navy-900 focus:bg-white"
                  />
                </div>
                <div className="min-w-0">
                  <label
                    htmlFor="lead-source"
                    className="block text-xs font-medium text-navy-900"
                  >
                    Source
                  </label>
                  <input
                    id="lead-source"
                    type="text"
                    maxLength={100}
                    value={source}
                    onChange={(e) => setSource(e.target.value)}
                    disabled={submitting}
                    placeholder="e.g. Website, Referral"
                    className="mt-1.5 h-10 w-full min-w-0 rounded-lg border border-ivory-300 bg-ivory-50/40 px-3 text-sm text-navy-900 focus:border-navy-900 focus:bg-white"
                  />
                </div>
              </div>

              <div className="grid gap-4 sm:grid-cols-2">
                <div className="min-w-0">
                  <label
                    htmlFor="lead-status"
                    className="block text-xs font-medium text-navy-900"
                  >
                    Status
                  </label>
                  <select
                    id="lead-status"
                    value={status}
                    onChange={(e) =>
                      setStatus(e.target.value as LeadEditableStatus)
                    }
                    disabled={submitting}
                    className="mt-1.5 h-10 w-full min-w-0 rounded-lg border border-ivory-300 bg-ivory-50/40 px-3 text-sm text-navy-900 focus:border-navy-900 focus:bg-white"
                  >
                    {LEAD_EDITABLE_STATUSES.map((s) => (
                      <option key={s} value={s}>
                        {STATUS_LABELS[s]}
                      </option>
                    ))}
                  </select>
                </div>

                <div className="min-w-0">
                  <label
                    htmlFor="lead-assignee"
                    className="block text-xs font-medium text-navy-900"
                  >
                    Assigned to
                  </label>
                  <select
                    id="lead-assignee"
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
                  htmlFor="lead-notes"
                  className="block text-xs font-medium text-navy-900"
                >
                  Notes
                </label>
                <textarea
                  id="lead-notes"
                  rows={4}
                  value={notes}
                  onChange={(e) => setNotes(e.target.value)}
                  disabled={submitting}
                  placeholder="Context from the enquiry or follow-up details..."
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
                disabled={submitting}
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
                  "Create lead"
                )}
              </Button>
            </div>
          </form>
        </div>
      </SheetContent>
    </Sheet>
  );
}
