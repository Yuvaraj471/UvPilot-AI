"use client";

import * as React from "react";
import Link from "next/link";
import { useParams, useRouter } from "next/navigation";
import { ArrowLeft, CheckCircle2, Pencil, Trash2 } from "lucide-react";
import { useSession } from "@/components/app/session-context";
import {
  ErrorBlock,
  ForbiddenBlock,
  LoadingBlock,
} from "@/components/app/state-blocks";
import { ClientFormSheet } from "@/components/crm/client-form-sheet";
import { ConfirmDialog } from "@/components/crm/crm-badges";
import { Button } from "@/components/ui/button";
import { ApiError, backendApi } from "@/lib/api-client";
import { formatDateTime } from "@/lib/date-ranges";
import type { TeamMemberListResponse, TeamMemberResponse } from "@/types/api";
import type { ClientResponse } from "@/types/crm";

export default function ClientDetailPage() {
  const params = useParams<{ clientId: string }>();
  const router = useRouter();
  const clientId = params.clientId;

  const { activeOrg, activeRole, loadingOrgs } = useSession();
  const canModify =
    activeRole === "owner" || activeRole === "admin" || activeRole === "manager";
  const canDelete = activeRole === "owner" || activeRole === "admin";

  const [client, setClient] = React.useState<ClientResponse | null>(null);
  const [members, setMembers] = React.useState<TeamMemberResponse[]>([]);
  const [loading, setLoading] = React.useState(true);
  const [error, setError] = React.useState<string | null>(null);
  const [errorStatus, setErrorStatus] = React.useState<number | null>(null);
  const [feedback, setFeedback] = React.useState<string | null>(null);

  const [editOpen, setEditOpen] = React.useState(false);
  const [deleteOpen, setDeleteOpen] = React.useState(false);
  const [deleteBusy, setDeleteBusy] = React.useState(false);
  const [deleteError, setDeleteError] = React.useState<string | null>(null);

  const reqRef = React.useRef(0);
  const abortRef = React.useRef<AbortController | null>(null);

  const loadClient = React.useCallback(async (orgId: string) => {
    abortRef.current?.abort();
    const controller = new AbortController();
    abortRef.current = controller;
    const reqId = ++reqRef.current;

    setClient(null);
    setLoading(true);
    setError(null);
    setErrorStatus(null);

    try {
      const [clientRes, membersRes] = await Promise.all([
        backendApi<ClientResponse>(`/clients/${clientId}`, {
          organizationId: orgId,
          signal: controller.signal,
        }),
        backendApi<TeamMemberListResponse>(`/organizations/${orgId}/members`, {
          organizationId: orgId,
          signal: controller.signal,
        }).catch(() => ({ members: [], total: 0 })),
      ]);

      if (controller.signal.aborted || reqId !== reqRef.current) return;
      setClient(clientRes);
      setMembers(membersRes.members);
    } catch (err) {
      if (err instanceof DOMException && err.name === "AbortError") return;
      if (reqId !== reqRef.current) return;
      setErrorStatus(err instanceof ApiError ? err.status : null);
      setError(
        err instanceof ApiError ? err.message : "Unable to load customer details."
      );
    } finally {
      if (reqId === reqRef.current) setLoading(false);
    }
  }, [clientId]);

  React.useEffect(() => {
    setEditOpen(false);
    setDeleteOpen(false);
    setDeleteError(null);
    setFeedback(null);
    if (!activeOrg) return;
    void loadClient(activeOrg.id);
    return () => abortRef.current?.abort();
  }, [activeOrg, loadClient]);

  const assigneeEmail = React.useMemo(() => {
    if (!client?.assigned_to) return "Unassigned";
    return members.find((m) => m.user_id === client.assigned_to)?.email ?? "Team member";
  }, [client, members]);

  const handleDelete = async () => {
    if (!activeOrg || !client) return;
    setDeleteBusy(true);
    setDeleteError(null);
    try {
      await backendApi<void>(`/clients/${client.id}`, {
        method: "DELETE",
        organizationId: activeOrg.id,
      });
      setDeleteOpen(false);
      router.replace("/app/crm?tab=clients");
    } catch (err) {
      setDeleteError(
        err instanceof ApiError
          ? err.message
          : "Could not delete customer right now."
      );
    } finally {
      setDeleteBusy(false);
    }
  };

  if (loadingOrgs || (activeOrg && loading)) {
    return <LoadingBlock label="Loading customer details..." />;
  }

  if (!activeOrg) {
    return (
      <ErrorBlock
        title="No active organization"
        message="Please select or create an organization before viewing customers."
      />
    );
  }

  if (error) {
    return (
      <div className="space-y-4">
        <Link
          href="/app/crm?tab=clients"
          className="inline-flex items-center gap-1.5 text-xs font-medium text-ink-secondary hover:text-navy-900"
        >
          <ArrowLeft className="h-3.5 w-3.5" />
          Back to Customers
        </Link>
        {errorStatus === 403 ? (
          <ForbiddenBlock message={error} />
        ) : (
          <ErrorBlock
            title={
              errorStatus === 404 ? "Customer not found" : "Could not load customer"
            }
            message={error}
            onRetry={
              errorStatus === 404 ? undefined : () => void loadClient(activeOrg.id)
            }
          />
        )}
      </div>
    );
  }

  if (!client) return null;

  return (
    <div className="space-y-6">
      <div className="space-y-3">
        <Link
          href="/app/crm?tab=clients"
          className="inline-flex items-center gap-1.5 text-xs font-medium text-ink-secondary hover:text-navy-900"
        >
          <ArrowLeft className="h-3.5 w-3.5" />
          Back to Customers
        </Link>

        <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between sm:gap-4">
          <div className="min-w-0 flex-1">
            <h1 className="min-w-0 break-words text-xl font-semibold tracking-tight text-navy-900 sm:text-2xl">
              {client.name}
            </h1>
            <p className="mt-1 break-words text-sm text-ink-secondary">
              {client.company || "No company specified"}
            </p>
          </div>

          {(canModify || canDelete) && (
            <div className="flex w-full flex-col gap-2 sm:w-auto sm:shrink-0 sm:flex-row sm:flex-wrap sm:items-center">
              {canModify && (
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

      <div className="grid gap-4 lg:grid-cols-12">
        <div className="min-w-0 rounded-xl border border-ivory-200 bg-white p-4 sm:p-5 lg:col-span-7">
          <h2 className="text-sm font-semibold text-navy-900">Contact Details</h2>
          <dl className="mt-4 grid gap-4 text-sm sm:grid-cols-2">
            <div className="min-w-0">
              <dt className="text-xs text-ink-muted">Email</dt>
              <dd className="mt-0.5 [overflow-wrap:anywhere] font-medium text-navy-900">
                {client.email || "-"}
              </dd>
            </div>
            <div className="min-w-0">
              <dt className="text-xs text-ink-muted">Phone</dt>
              <dd className="mt-0.5 [overflow-wrap:anywhere] font-medium text-navy-900">
                {client.phone || "-"}
              </dd>
            </div>
            <div className="min-w-0">
              <dt className="text-xs text-ink-muted">Company</dt>
              <dd className="mt-0.5 break-words font-medium text-navy-900">
                {client.company || "-"}
              </dd>
            </div>
            <div className="min-w-0">
              <dt className="text-xs text-ink-muted">Assigned To</dt>
              <dd className="mt-0.5 [overflow-wrap:anywhere] font-medium text-navy-900">
                {assigneeEmail}
              </dd>
            </div>
            <div className="min-w-0 sm:col-span-2">
              <dt className="text-xs text-ink-muted">Address</dt>
              <dd className="mt-0.5 whitespace-pre-wrap [overflow-wrap:anywhere] font-medium text-navy-900">
                {client.address || "-"}
              </dd>
            </div>
          </dl>

          <div className="mt-6 border-t border-ivory-200 pt-4">
            <h3 className="text-xs font-semibold text-navy-900">Notes</h3>
            <p className="mt-2 whitespace-pre-wrap [overflow-wrap:anywhere] text-sm leading-relaxed text-ink-secondary">
              {client.notes || "No notes recorded yet."}
            </p>
          </div>
        </div>

        <div className="min-w-0 lg:col-span-5">
          <div className="min-w-0 rounded-xl border border-ivory-200 bg-white p-4 sm:p-5">
            <h2 className="text-sm font-semibold text-navy-900">Record Information</h2>
            <dl className="mt-4 space-y-3 text-xs">
              <div className="flex flex-col gap-0.5 sm:flex-row sm:items-center sm:justify-between sm:gap-2">
                <dt className="shrink-0 text-ink-muted">Created</dt>
                <dd className="min-w-0 break-words font-medium text-navy-900 sm:text-right">
                  {formatDateTime(client.created_at)}
                </dd>
              </div>
              <div className="flex flex-col gap-0.5 sm:flex-row sm:items-center sm:justify-between sm:gap-2">
                <dt className="shrink-0 text-ink-muted">Last updated</dt>
                <dd className="min-w-0 break-words font-medium text-navy-900 sm:text-right">
                  {formatDateTime(client.updated_at)}
                </dd>
              </div>
            </dl>
          </div>
        </div>
      </div>

      <ClientFormSheet
        open={editOpen}
        onOpenChange={setEditOpen}
        organizationId={activeOrg.id}
        members={members}
        client={client}
        onSaved={(updated) => {
          setClient(updated);
          setFeedback("Customer details updated.");
        }}
      />

      <ConfirmDialog
        open={deleteOpen}
        onOpenChange={setDeleteOpen}
        title="Delete this customer?"
        description={`"${client.name}" will be permanently deleted if no invoices or projects reference it. This action cannot be undone.`}
        confirmLabel="Delete Customer"
        confirmVariant="destructive"
        busy={deleteBusy}
        error={deleteError}
        onConfirm={handleDelete}
      />
    </div>
  );
}
