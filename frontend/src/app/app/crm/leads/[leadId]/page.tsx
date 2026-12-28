"use client";

import * as React from "react";
import Link from "next/link";
import { useParams, useRouter } from "next/navigation";
import {
  ArrowLeft,
  ArrowRight,
  CheckCircle2,
  Pencil,
  Trash2,
  UserCheck,
} from "lucide-react";
import { useSession } from "@/components/app/session-context";
import {
  ErrorBlock,
  ForbiddenBlock,
  LoadingBlock,
} from "@/components/app/state-blocks";
import { ConfirmDialog, LeadStatusBadge } from "@/components/crm/crm-badges";
import { LeadFormSheet } from "@/components/crm/lead-form-sheet";
import { Button } from "@/components/ui/button";
import { ApiError, backendApi } from "@/lib/api-client";
import { formatDateTime } from "@/lib/date-ranges";
import type { TeamMemberListResponse, TeamMemberResponse } from "@/types/api";
import type { ClientResponse, LeadResponse } from "@/types/crm";

export default function LeadDetailPage() {
  const params = useParams<{ leadId: string }>();
  const router = useRouter();
  const leadId = params.leadId;

  const { activeOrg, activeRole, loadingOrgs } = useSession();
  const canModify =
    activeRole === "owner" || activeRole === "admin" || activeRole === "manager";
  const canDelete = activeRole === "owner" || activeRole === "admin";

  const [lead, setLead] = React.useState<LeadResponse | null>(null);
  const [members, setMembers] = React.useState<TeamMemberResponse[]>([]);
  const [loading, setLoading] = React.useState(true);
  const [error, setError] = React.useState<string | null>(null);
  const [errorStatus, setErrorStatus] = React.useState<number | null>(null);
  const [feedback, setFeedback] = React.useState<string | null>(null);

  const [editOpen, setEditOpen] = React.useState(false);
  const [convertOpen, setConvertOpen] = React.useState(false);
  const [convertBusy, setConvertBusy] = React.useState(false);
  const [convertError, setConvertError] = React.useState<string | null>(null);
  const [deleteOpen, setDeleteOpen] = React.useState(false);
  const [deleteBusy, setDeleteBusy] = React.useState(false);
  const [deleteError, setDeleteError] = React.useState<string | null>(null);

  const reqRef = React.useRef(0);
  const abortRef = React.useRef<AbortController | null>(null);

  const loadLead = React.useCallback(async (orgId: string) => {
    abortRef.current?.abort();
    const controller = new AbortController();
    abortRef.current = controller;
    const reqId = ++reqRef.current;

    setLead(null);
    setLoading(true);
    setError(null);
    setErrorStatus(null);

    try {
      const [leadRes, membersRes] = await Promise.all([
        backendApi<LeadResponse>(`/leads/${leadId}`, {
          organizationId: orgId,
          signal: controller.signal,
        }),
        backendApi<TeamMemberListResponse>(`/organizations/${orgId}/members`, {
          organizationId: orgId,
          signal: controller.signal,
        }).catch(() => ({ members: [], total: 0 })),
      ]);

      if (controller.signal.aborted || reqId !== reqRef.current) return;
      setLead(leadRes);
      setMembers(membersRes.members);
    } catch (err) {
      if (err instanceof DOMException && err.name === "AbortError") return;
      if (reqId !== reqRef.current) return;
      setErrorStatus(err instanceof ApiError ? err.status : null);
      setError(
        err instanceof ApiError ? err.message : "Unable to load lead details."
      );
    } finally {
      if (reqId === reqRef.current) setLoading(false);
    }
  }, [leadId]);

  React.useEffect(() => {
    setEditOpen(false);
    setConvertOpen(false);
    setDeleteOpen(false);
    setConvertError(null);
    setDeleteError(null);
    setFeedback(null);
    if (!activeOrg) return;
    void loadLead(activeOrg.id);
    return () => abortRef.current?.abort();
  }, [activeOrg, loadLead]);

  const assigneeEmail = React.useMemo(() => {
    if (!lead?.assigned_to) return "Unassigned";
    return members.find((m) => m.user_id === lead.assigned_to)?.email ?? "Team member";
  }, [lead, members]);

  const handleConvert = async () => {
    if (!activeOrg || !lead) return;
    setConvertBusy(true);
    setConvertError(null);
    try {
      const createdClient = await backendApi<ClientResponse>(
        `/leads/${lead.id}/convert`,
        {
          method: "POST",
          organizationId: activeOrg.id,
        }
      );
      setConvertOpen(false);
      setLead((prev) =>
        prev
          ? { ...prev, status: "converted", converted_client_id: createdClient.id }
          : prev
      );
      setFeedback(`Lead converted to customer "${createdClient.name}".`);
    } catch (err) {
      setConvertError(
        err instanceof ApiError ? err.message : "Could not convert lead right now."
      );
    } finally {
      setConvertBusy(false);
    }
  };

  const handleDelete = async () => {
    if (!activeOrg || !lead) return;
    setDeleteBusy(true);
    setDeleteError(null);
    try {
      await backendApi<void>(`/leads/${lead.id}`, {
        method: "DELETE",
        organizationId: activeOrg.id,
      });
      setDeleteOpen(false);
      router.replace("/app/crm?tab=leads");
    } catch (err) {
      setDeleteError(
        err instanceof ApiError ? err.message : "Could not delete lead right now."
      );
    } finally {
      setDeleteBusy(false);
    }
  };

  if (loadingOrgs || (activeOrg && loading)) {
    return <LoadingBlock label="Loading lead details..." />;
  }

  if (!activeOrg) {
    return (
      <ErrorBlock
        title="No active organization"
        message="Please select or create an organization before viewing leads."
      />
    );
  }

  if (error) {
    return (
      <div className="space-y-4">
        <Link
          href="/app/crm?tab=leads"
          className="inline-flex items-center gap-1.5 text-xs font-medium text-ink-secondary hover:text-navy-900"
        >
          <ArrowLeft className="h-3.5 w-3.5" />
          Back to Leads
        </Link>
        {errorStatus === 403 ? (
          <ForbiddenBlock message={error} />
        ) : (
          <ErrorBlock
            title={errorStatus === 404 ? "Lead not found" : "Could not load lead"}
            message={error}
            onRetry={errorStatus === 404 ? undefined : () => void loadLead(activeOrg.id)}
          />
        )}
      </div>
    );
  }

  if (!lead) return null;

  const isConverted = lead.status === "converted";

  return (
    <div className="space-y-6">
      <div className="space-y-3">
        <Link
          href="/app/crm?tab=leads"
          className="inline-flex items-center gap-1.5 text-xs font-medium text-ink-secondary hover:text-navy-900"
        >
          <ArrowLeft className="h-3.5 w-3.5" />
          Back to Leads
        </Link>

        <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between sm:gap-4">
          <div className="min-w-0 flex-1">
            <div className="flex flex-wrap items-center gap-2">
              <h1 className="min-w-0 break-words text-xl font-semibold tracking-tight text-navy-900 sm:text-2xl">
                {lead.name}
              </h1>
              <span className="shrink-0">
                <LeadStatusBadge status={lead.status} />
              </span>
            </div>
            <p className="mt-1 break-words text-sm text-ink-secondary">
              {lead.company || "No company specified"}
            </p>
          </div>

          {!isConverted && (canModify || canDelete) && (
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
                    Edit
                  </Button>
                  <Button
                    type="button"
                    variant="default"
                    size="sm"
                    onClick={() => {
                      setConvertError(null);
                      setConvertOpen(true);
                    }}
                    className="h-10 w-full sm:h-9 sm:w-auto"
                  >
                    <UserCheck className="h-3.5 w-3.5 shrink-0" />
                    Convert to Customer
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
                  Delete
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

      {isConverted && (
        <div className="flex flex-col gap-3 rounded-xl border border-status-sage/25 bg-status-sage-soft/65 p-4 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex min-w-0 items-start gap-2.5 text-xs text-navy-900">
            <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-status-sage" />
            <div className="min-w-0">
              <p className="font-semibold">This lead has been converted</p>
              <p className="mt-0.5 text-ink-secondary">
                Converted leads are read-only and cannot be edited or deleted.
              </p>
            </div>
          </div>
          {lead.converted_client_id && (
            <Button
              variant="default"
              size="sm"
              asChild
              className="h-10 w-full shrink-0 sm:h-9 sm:w-auto"
            >
              <Link href={`/app/crm/clients/${lead.converted_client_id}`}>
                View Customer
                <ArrowRight className="h-3.5 w-3.5 shrink-0" />
              </Link>
            </Button>
          )}
        </div>
      )}

      <div className="grid gap-4 lg:grid-cols-12">
        <div className="min-w-0 rounded-xl border border-ivory-200 bg-white p-4 sm:p-5 lg:col-span-7">
          <h2 className="text-sm font-semibold text-navy-900">Contact Details</h2>
          <dl className="mt-4 grid gap-4 text-sm sm:grid-cols-2">
            <div className="min-w-0">
              <dt className="text-xs text-ink-muted">Email</dt>
              <dd className="mt-0.5 [overflow-wrap:anywhere] font-medium text-navy-900">
                {lead.email || "-"}
              </dd>
            </div>
            <div className="min-w-0">
              <dt className="text-xs text-ink-muted">Phone</dt>
              <dd className="mt-0.5 [overflow-wrap:anywhere] font-medium text-navy-900">
                {lead.phone || "-"}
              </dd>
            </div>
            <div className="min-w-0">
              <dt className="text-xs text-ink-muted">Company</dt>
              <dd className="mt-0.5 break-words font-medium text-navy-900">
                {lead.company || "-"}
              </dd>
            </div>
            <div className="min-w-0">
              <dt className="text-xs text-ink-muted">Source</dt>
              <dd className="mt-0.5 break-words font-medium text-navy-900">
                {lead.source || "-"}
              </dd>
            </div>
            <div className="min-w-0 sm:col-span-2">
              <dt className="text-xs text-ink-muted">Assigned To</dt>
              <dd className="mt-0.5 [overflow-wrap:anywhere] font-medium text-navy-900">
                {assigneeEmail}
              </dd>
            </div>
          </dl>

          <div className="mt-6 border-t border-ivory-200 pt-4">
            <h3 className="text-xs font-semibold text-navy-900">Notes</h3>
            <p className="mt-2 whitespace-pre-wrap [overflow-wrap:anywhere] text-sm leading-relaxed text-ink-secondary">
              {lead.notes || "No notes recorded yet."}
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
                  {formatDateTime(lead.created_at)}
                </dd>
              </div>
              <div className="flex flex-col gap-0.5 sm:flex-row sm:items-center sm:justify-between sm:gap-2">
                <dt className="shrink-0 text-ink-muted">Last updated</dt>
                <dd className="min-w-0 break-words font-medium text-navy-900 sm:text-right">
                  {formatDateTime(lead.updated_at)}
                </dd>
              </div>
            </dl>
          </div>

          <div className="min-w-0 rounded-xl border border-ivory-200 bg-ivory-50/80 p-4 text-xs leading-relaxed text-ink-muted">
            <p className="font-medium text-navy-900">AI Lead Qualification</p>
            <p className="mt-1">
              Automated enquiry scoring is not yet connected to a backend API endpoint.
            </p>
          </div>
        </div>
      </div>

      <LeadFormSheet
        open={editOpen}
        onOpenChange={setEditOpen}
        organizationId={activeOrg.id}
        members={members}
        lead={lead}
        onSaved={(updated) => {
          setLead(updated);
          setFeedback("Lead details updated.");
        }}
      />

      <ConfirmDialog
        open={convertOpen}
        onOpenChange={setConvertOpen}
        title="Convert lead to customer?"
        description={`A new customer record will be created using "${lead.name}"'s contact details, notes, and assignee. This lead will become converted and read-only.`}
        confirmLabel="Convert to Customer"
        busy={convertBusy}
        error={convertError}
        onConfirm={handleConvert}
      />

      <ConfirmDialog
        open={deleteOpen}
        onOpenChange={setDeleteOpen}
        title="Delete this lead?"
        description={`"${lead.name}" will be permanently deleted. This action cannot be undone.`}
        confirmLabel="Delete Lead"
        confirmVariant="destructive"
        busy={deleteBusy}
        error={deleteError}
        onConfirm={handleDelete}
      />
    </div>
  );
}
