"use client";

import * as React from "react";
import Link from "next/link";
import { useParams, useRouter } from "next/navigation";
import {
  ArrowLeft,
  ArrowRight,
  CheckCircle2,
  FolderKanban,
  Landmark,
  Pencil,
  Trash2,
} from "lucide-react";
import { useSession } from "@/components/app/session-context";
import {
  EmptyBlock,
  ErrorBlock,
  ForbiddenBlock,
  PageHeaderSkeleton,
  PanelSkeleton,
} from "@/components/app/state-blocks";
import { ClientFormSheet } from "@/components/crm/client-form-sheet";
import { ConfirmDialog } from "@/components/crm/crm-badges";
import { Badge } from "@/components/ui/badge";
import { Breadcrumbs } from "@/components/ui/breadcrumbs";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { useToast } from "@/components/ui/toast";
import { ApiError, backendApi } from "@/lib/api-client";
import { getCrmPermissions } from "@/lib/crm-helpers";
import { formatMoney } from "@/lib/currency";
import { formatDateTime, formatShortDate } from "@/lib/date-ranges";
import type { TeamMemberListResponse, TeamMemberResponse } from "@/types/api";
import type { ClientResponse } from "@/types/crm";
import type { InvoiceListResponse, InvoiceResponse, InvoiceStatus } from "@/types/finance";

const INVOICE_BADGE_VARIANT: Record<
  InvoiceStatus,
  "default" | "navySoft" | "amber" | "sage" | "crimson"
> = {
  draft: "default",
  sent: "navySoft",
  partially_paid: "amber",
  paid: "sage",
  cancelled: "crimson",
};

export default function ClientDetailPage() {
  const params = useParams<{ clientId: string }>();
  const router = useRouter();
  const clientId = params.clientId;

  const { activeOrg, activeRole, loadingOrgs } = useSession();
  const { toast } = useToast();
  const { canModify, canDelete } = getCrmPermissions(activeRole);

  const [client, setClient] = React.useState<ClientResponse | null>(null);
  const [members, setMembers] = React.useState<TeamMemberResponse[]>([]);
  const [invoices, setInvoices] = React.useState<InvoiceResponse[]>([]);
  const [invoicesTotal, setInvoicesTotal] = React.useState(0);
  const [invoicesError, setInvoicesError] = React.useState<string | null>(null);
  const [invoicesLoading, setInvoicesLoading] = React.useState(false);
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
    setInvoices([]);
    setInvoicesTotal(0);
    setInvoicesError(null);
    setInvoicesLoading(true);
    setLoading(true);
    setError(null);
    setErrorStatus(null);

    try {
      const [clientRes, membersRes, invoicesRes] = await Promise.all([
        backendApi<ClientResponse>(`/clients/${clientId}`, {
          organizationId: orgId,
          signal: controller.signal,
        }),
        backendApi<TeamMemberListResponse>(`/organizations/${orgId}/members`, {
          organizationId: orgId,
          signal: controller.signal,
        }).catch(() => ({ members: [], total: 0 })),
        backendApi<InvoiceListResponse>(
          `/invoices?client_id=${encodeURIComponent(clientId)}&skip=0&limit=5`,
          {
            organizationId: orgId,
            signal: controller.signal,
          }
        ).catch((err) => {
          if (err instanceof DOMException && err.name === "AbortError") throw err;
          return { __error: err instanceof ApiError ? err.message : "Could not load linked invoices." };
        }),
      ]);

      if (controller.signal.aborted || reqId !== reqRef.current) return;
      setClient(clientRes);
      setMembers(membersRes.members);
      if ("__error" in invoicesRes) {
        setInvoicesError(invoicesRes.__error);
        setInvoices([]);
        setInvoicesTotal(0);
      } else {
        setInvoices(invoicesRes.items);
        setInvoicesTotal(invoicesRes.total);
      }
    } catch (err) {
      if (err instanceof DOMException && err.name === "AbortError") return;
      if (reqId !== reqRef.current) return;
      setErrorStatus(err instanceof ApiError ? err.status : null);
      setError(
        err instanceof ApiError ? err.message : "Unable to load customer details."
      );
    } finally {
      if (reqId === reqRef.current) {
        setLoading(false);
        setInvoicesLoading(false);
      }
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
      toast({
        variant: "success",
        title: "Customer deleted",
        description: client.name,
      });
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
    return (
      <div className="space-y-6">
        <PageHeaderSkeleton />
        <div className="grid gap-4 lg:grid-cols-12">
          <div className="lg:col-span-7">
            <PanelSkeleton lines={6} />
          </div>
          <div className="lg:col-span-5">
            <PanelSkeleton lines={4} />
          </div>
        </div>
      </div>
    );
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
        <div className="flex flex-wrap items-center justify-between gap-2">
          <Breadcrumbs
            items={[
              { label: "CRM", href: "/app/crm" },
              { label: "Customers", href: "/app/crm?tab=clients" },
              { label: client.name },
            ]}
          />
          <Link
            href="/app/crm?tab=clients"
            className="inline-flex items-center gap-1.5 text-xs font-medium text-ink-secondary hover:text-navy-900"
          >
            <ArrowLeft className="h-3.5 w-3.5" aria-hidden="true" />
            Back to Customers
          </Link>
        </div>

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

        <div className="min-w-0 space-y-4 lg:col-span-5">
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

          {/* Linked Invoices (real GET /invoices?client_id= relationship) */}
          <section
            aria-labelledby="client-invoices-heading"
            className="min-w-0 rounded-xl border border-ivory-200 bg-white p-4 sm:p-5"
          >
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <Landmark className="h-4 w-4 text-accent-orange" aria-hidden="true" />
                <h2
                  id="client-invoices-heading"
                  className="text-sm font-semibold text-navy-900"
                >
                  Invoices
                </h2>
                {!invoicesLoading && !invoicesError && (
                  <span className="text-[11px] text-ink-muted tabular-nums">
                    ({invoicesTotal})
                  </span>
                )}
              </div>
              <Link
                href="/app/finance"
                className="inline-flex items-center gap-1 text-xs font-medium text-ink-secondary hover:text-navy-900"
              >
                Finance
                <ArrowRight className="h-3 w-3" aria-hidden="true" />
              </Link>
            </div>

            {invoicesLoading ? (
              <div className="mt-3 space-y-2">
                <Skeleton className="h-11 rounded-lg" />
                <Skeleton className="h-11 rounded-lg" />
              </div>
            ) : invoicesError ? (
              <div className="mt-3">
                <ErrorBlock
                  title="Invoices unavailable"
                  message={invoicesError}
                  onRetry={() => void loadClient(activeOrg.id)}
                />
              </div>
            ) : invoices.length === 0 ? (
              <div className="mt-3">
                <EmptyBlock
                  title="No invoices yet"
                  description="Invoices linked to this customer will appear here."
                />
              </div>
            ) : (
              <ul className="mt-3 divide-y divide-ivory-200/70 overflow-hidden rounded-lg border border-ivory-200">
                {invoices.map((inv) => (
                  <li key={inv.id}>
                    <Link
                      href={`/app/finance/invoices/${inv.id}`}
                      className="flex min-h-11 items-center justify-between gap-2 px-3 py-2.5 text-xs transition-colors hover:bg-ivory-50/70"
                    >
                      <div className="min-w-0">
                        <p className="truncate font-mono font-medium text-navy-900">
                          {inv.invoice_number}
                        </p>
                        <p className="text-[11px] text-ink-muted">
                          Due {formatShortDate(inv.due_date)}
                        </p>
                      </div>
                      <div className="flex shrink-0 flex-col items-end gap-1">
                        <span className="font-semibold text-navy-900 tabular-nums">
                          {formatMoney(inv.total_amount, inv.currency)}
                        </span>
                        <Badge
                          variant={INVOICE_BADGE_VARIANT[inv.status]}
                          className="text-[10px] capitalize"
                        >
                          {inv.status.replace("_", " ")}
                        </Badge>
                      </div>
                    </Link>
                  </li>
                ))}
              </ul>
            )}
          </section>

          {/* Projects shortcut (API does not yet filter projects by client_id) */}
          <Link
            href="/app/projects"
            className="group flex min-h-11 items-center justify-between gap-3 rounded-xl border border-ivory-200 bg-ivory-50/70 px-4 py-3 text-xs transition-colors hover:border-navy-600/35 hover:bg-white"
          >
            <div className="flex items-center gap-2.5">
              <FolderKanban className="h-4 w-4 text-navy-900" aria-hidden="true" />
              <div>
                <p className="font-semibold text-navy-900">Browse Projects</p>
                <p className="text-[11px] text-ink-muted">
                  View organization projects and tasks
                </p>
              </div>
            </div>
            <ArrowRight
              aria-hidden="true"
              className="h-3.5 w-3.5 shrink-0 text-ink-muted transition-transform group-hover:translate-x-0.5 group-hover:text-accent-orange motion-reduce:transform-none"
            />
          </Link>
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
          toast({
            variant: "success",
            title: "Customer updated",
            description: updated.name,
          });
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
