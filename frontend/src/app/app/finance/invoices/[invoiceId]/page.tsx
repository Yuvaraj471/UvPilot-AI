"use client";

import * as React from "react";
import Link from "next/link";
import { useParams } from "next/navigation";
import {
  AlertTriangle,
  ArrowLeft,
  CheckCircle2,
  CreditCard,
  FileText,
  Landmark,
  Pencil,
  Send,
  Wallet,
} from "lucide-react";
import { useSession } from "@/components/app/session-context";
import {
  EmptyBlock,
  ErrorBlock,
  ForbiddenBlock,
  PageHeaderSkeleton,
  PanelSkeleton,
  TableSkeleton,
} from "@/components/app/state-blocks";
import { ConfirmDialog } from "@/components/crm/crm-badges";
import { CrmPagination } from "@/components/crm/crm-pagination";
import {
  DerivedOverdueBadge,
  InvoiceStatusBadge,
  PaymentMethodBadge,
} from "@/components/finance/finance-badges";
import { InvoiceFormSheet } from "@/components/finance/invoice-form-sheet";
import { PaymentDetailSheet } from "@/components/finance/payment-detail-sheet";
import { PaymentFormSheet } from "@/components/finance/payment-form-sheet";
import { Breadcrumbs } from "@/components/ui/breadcrumbs";
import { Button } from "@/components/ui/button";
import { StatCard } from "@/components/ui/stat-card";
import { ApiError, backendApi } from "@/lib/api-client";
import { formatMoney } from "@/lib/currency";
import { formatDateTime, formatShortDate } from "@/lib/date-ranges";
import {
  deriveInvoiceRemainingBalance,
  getFinancePermissions,
  isInvoiceEditable,
  isInvoicePayable,
} from "@/lib/finance-helpers";
import {
  formatQuantityDisplay,
  isInvoiceOverdue,
} from "@/lib/money-math";
import type { ClientListResponse, ClientResponse } from "@/types/crm";
import type {
  InvoiceResponse,
  PaymentListResponse,
  PaymentResponse,
} from "@/types/finance";

const PAYMENT_PAGE_SIZE = 20;

export default function InvoiceDetailPage() {
  const params = useParams<{ invoiceId: string }>();
  const invoiceId = params.invoiceId;

  const {
    activeOrg,
    activeRole,
    loadingOrgs,
    loadingRole,
    roleError,
    roleErrorStatus,
    switchingOrg,
    retryRoleVerification,
  } = useSession();

  const isVerifyingRole = loadingRole || switchingOrg;
  const roleUnavailable = Boolean(roleError || !activeRole);
  const roleReady = Boolean(activeOrg) && !isVerifyingRole && !roleUnavailable;
  const { canModify } = getFinancePermissions(activeRole, roleReady);

  const [invoice, setInvoice] = React.useState<InvoiceResponse | null>(null);
  const [clients, setClients] = React.useState<ClientResponse[]>([]);
  const [clientsHasMore, setClientsHasMore] = React.useState(false);
  const [fallbackClientName, setFallbackClientName] = React.useState<string | null>(
    null
  );

  const [payments, setPayments] = React.useState<PaymentResponse[]>([]);
  const [paymentsTotal, setPaymentsTotal] = React.useState(0);
  const [paymentsPage, setPaymentsPage] = React.useState(1);
  const [paymentsLoading, setPaymentsLoading] = React.useState(false);
  const [paymentsError, setPaymentsError] = React.useState<string | null>(null);

  const [loading, setLoading] = React.useState(true);
  const [error, setError] = React.useState<string | null>(null);
  const [errorStatus, setErrorStatus] = React.useState<number | null>(null);
  const [feedback, setFeedback] = React.useState<string | null>(null);

  const [editOpen, setEditOpen] = React.useState(false);
  const [sendOpen, setSendOpen] = React.useState(false);
  const [sendBusy, setSendBusy] = React.useState(false);
  const [sendError, setSendError] = React.useState<string | null>(null);
  const [paymentFormOpen, setPaymentFormOpen] = React.useState(false);
  const [viewingPayment, setViewingPayment] = React.useState<PaymentResponse | null>(
    null
  );

  const reqRef = React.useRef(0);
  const payReqRef = React.useRef(0);
  const sendSeqRef = React.useRef(0);
  const abortRef = React.useRef<AbortController | null>(null);
  const payAbortRef = React.useRef<AbortController | null>(null);
  const currentOrgIdRef = React.useRef<string | null>(activeOrg?.id ?? null);
  const canModifyRef = React.useRef(canModify);
  React.useEffect(() => {
    currentOrgIdRef.current = activeOrg?.id ?? null;
    canModifyRef.current = canModify;
  });

  const loadInvoice = React.useCallback(
    async (orgId: string) => {
      abortRef.current?.abort();
      const controller = new AbortController();
      abortRef.current = controller;
      const reqId = ++reqRef.current;

      setInvoice(null);
      setFallbackClientName(null);
      setLoading(true);
      setError(null);
      setErrorStatus(null);

      try {
        const [invRes, clientsRes] = await Promise.all([
          backendApi<InvoiceResponse>(`/invoices/${invoiceId}`, {
            organizationId: orgId,
            signal: controller.signal,
          }),
          backendApi<ClientListResponse>("/clients?limit=100", {
            organizationId: orgId,
            signal: controller.signal,
          }).catch(() => ({ items: [], total: 0, skip: 0, limit: 100 })),
        ]);
        if (controller.signal.aborted || reqId !== reqRef.current) return;

        setInvoice(invRes);
        setClients(clientsRes.items);
        setClientsHasMore(clientsRes.total > clientsRes.items.length);

        if (!clientsRes.items.some((c) => c.id === invRes.client_id)) {
          void backendApi<ClientResponse>(`/clients/${invRes.client_id}`, {
            organizationId: orgId,
            signal: controller.signal,
          })
            .then((c) => {
              if (controller.signal.aborted || reqId !== reqRef.current) return;
              setFallbackClientName(c.name);
            })
            .catch(() => {});
        }
      } catch (err) {
        if (err instanceof DOMException && err.name === "AbortError") return;
        if (reqId !== reqRef.current) return;
        setErrorStatus(err instanceof ApiError ? err.status : null);
        setError(
          err instanceof ApiError ? err.message : "Unable to load invoice details."
        );
      } finally {
        if (reqId === reqRef.current) setLoading(false);
      }
    },
    [invoiceId]
  );

  const loadPayments = React.useCallback(
    async (orgId: string, page: number) => {
      payAbortRef.current?.abort();
      const controller = new AbortController();
      payAbortRef.current = controller;
      const reqId = ++payReqRef.current;

      setPayments([]);
      setPaymentsTotal(0);
      setPaymentsLoading(true);
      setPaymentsError(null);

      try {
        const params = new URLSearchParams({
          invoice_id: invoiceId,
          skip: String((page - 1) * PAYMENT_PAGE_SIZE),
          limit: String(PAYMENT_PAGE_SIZE),
        });
        const res = await backendApi<PaymentListResponse>(
          `/payments?${params.toString()}`,
          { organizationId: orgId, signal: controller.signal }
        );
        if (controller.signal.aborted || reqId !== payReqRef.current) return;
        setPayments(res.items);
        setPaymentsTotal(res.total);
      } catch (err) {
        if (err instanceof DOMException && err.name === "AbortError") return;
        if (reqId !== payReqRef.current) return;
        setPaymentsError(
          err instanceof ApiError ? err.message : "Unable to load payment history."
        );
      } finally {
        if (reqId === payReqRef.current) setPaymentsLoading(false);
      }
    },
    [invoiceId]
  );

  React.useEffect(() => {
    if (!canModify) {
      sendSeqRef.current += 1;
      setSendBusy(false);
      setEditOpen(false);
      setSendOpen(false);
      setSendError(null);
      setPaymentFormOpen(false);
    }
  }, [canModify]);

  React.useEffect(() => {
    sendSeqRef.current += 1;
    setSendBusy(false);
    setEditOpen(false);
    setSendOpen(false);
    setSendError(null);
    setPaymentFormOpen(false);
    setViewingPayment(null);
    setFeedback(null);
    setPaymentsPage(1);

    if (!activeOrg || !roleReady) {
      abortRef.current?.abort();
      payAbortRef.current?.abort();
      return;
    }
    void loadInvoice(activeOrg.id);
    return () => {
      abortRef.current?.abort();
      payAbortRef.current?.abort();
    };
  }, [activeOrg, roleReady, loadInvoice]);

  const loadedInvoiceId = invoice?.id ?? null;
  React.useEffect(() => {
    if (!activeOrg || !roleReady || !loadedInvoiceId) return;
    void loadPayments(activeOrg.id, paymentsPage);
  }, [activeOrg, roleReady, loadedInvoiceId, paymentsPage, loadPayments]);

  const invoiceClientId = invoice?.client_id ?? null;
  const clientsMap = React.useMemo(() => {
    const map: Record<string, string> = {};
    if (invoiceClientId && fallbackClientName) {
      map[invoiceClientId] = fallbackClientName;
    }
    for (const c of clients) map[c.id] = c.name;
    return map;
  }, [clients, invoiceClientId, fallbackClientName]);

  const handleSendInvoice = async () => {
    if (!activeOrg || !invoice || !canModify || invoice.status !== "draft") return;
    const submitOrgId = activeOrg.id;
    const submitSeq = ++sendSeqRef.current;
    const isStale = () =>
      submitSeq !== sendSeqRef.current ||
      currentOrgIdRef.current !== submitOrgId ||
      !canModifyRef.current;

    setSendBusy(true);
    setSendError(null);
    try {
      const updated = await backendApi<InvoiceResponse>(
        `/invoices/${invoice.id}/send`,
        { method: "POST", organizationId: submitOrgId }
      );
      if (isStale()) return;
      setInvoice(updated);
      setSendOpen(false);
      setFeedback(
        `Invoice "${updated.invoice_number}" issued and marked as Sent.`
      );
    } catch (err) {
      if (isStale()) return;
      setSendError(
        err instanceof ApiError ? err.message : "Could not issue invoice right now."
      );
    } finally {
      if (!isStale()) setSendBusy(false);
    }
  };

  if (loadingOrgs || isVerifyingRole || loading) {
    return (
      <div className="space-y-6">
        <PageHeaderSkeleton />
        <div className="grid gap-4 lg:grid-cols-12">
          <div className="lg:col-span-7">
            <PanelSkeleton lines={6} />
          </div>
          <div className="lg:col-span-5">
            <PanelSkeleton lines={5} />
          </div>
        </div>
        <TableSkeleton rows={3} columns={4} />
      </div>
    );
  }

  if (!activeOrg) {
    return (
      <ErrorBlock
        title="No active organization"
        message="Please select or create an organization before viewing invoices."
      />
    );
  }

  if (roleUnavailable) {
    return (
      <div className="space-y-4">
        <Link
          href="/app/finance"
          className="inline-flex items-center gap-1.5 text-xs font-medium text-ink-secondary hover:text-navy-900"
        >
          <ArrowLeft className="h-3.5 w-3.5" aria-hidden="true" />
          Back to Invoices
        </Link>
        {roleErrorStatus === 403 ? (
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
        )}
      </div>
    );
  }

  if (error) {
    return (
      <div className="space-y-4">
        <Link
          href="/app/finance"
          className="inline-flex items-center gap-1.5 text-xs font-medium text-ink-secondary hover:text-navy-900"
        >
          <ArrowLeft className="h-3.5 w-3.5" />
          Back to Invoices
        </Link>
        {errorStatus === 403 ? (
          <ForbiddenBlock message={error} />
        ) : (
          <ErrorBlock
            title={
              errorStatus === 404 ? "Invoice not found" : "Could not load invoice"
            }
            message={error}
            onRetry={
              errorStatus === 404 ? undefined : () => void loadInvoice(activeOrg.id)
            }
          />
        )}
      </div>
    );
  }

  if (!invoice) return null;

  const derivedBalance = deriveInvoiceRemainingBalance(
    invoice.total_amount,
    invoice.amount_paid
  );
  const balanceDisplay = derivedBalance
    ? formatMoney(derivedBalance.remaining, invoice.currency)
    : "Unavailable";
  const overdue = isInvoiceOverdue(invoice.due_date, invoice.status);
  const isDraft = isInvoiceEditable(invoice.status);
  const canPay = isInvoicePayable(invoice.status);
  const clientLabel = clientsMap[invoice.client_id] ?? "Customer";

  return (
    <div className="space-y-6">
      <div className="space-y-3 border-b border-ivory-200 pb-5">
        <Breadcrumbs
          className="print:hidden"
          items={[
            { label: "Finance", href: "/app/finance" },
            { label: "Invoices", href: "/app/finance" },
            { label: invoice.invoice_number },
          ]}
        />

        <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between sm:gap-4">
          <div className="min-w-0 flex-1">
            <div className="flex flex-wrap items-center gap-2">
              <h1 className="min-w-0 break-all font-mono text-xl font-semibold tracking-tight text-navy-900 sm:text-2xl">
                {invoice.invoice_number}
              </h1>
              <InvoiceStatusBadge status={invoice.status} />
              {overdue && <DerivedOverdueBadge />}
            </div>
            <p className="mt-1 break-words text-sm text-ink-secondary">
              Customer:{" "}
              <Link
                href={`/app/crm/clients/${invoice.client_id}`}
                className="font-medium text-navy-900 hover:underline"
              >
                {clientLabel}
              </Link>
              <span className="mx-1.5 text-ivory-300" aria-hidden="true">
                ·
              </span>
              <span className="font-mono text-xs text-ink-muted">
                {invoice.currency}
              </span>
            </p>
          </div>

          {canModify && (isDraft || canPay) && (
            <div className="flex w-full flex-col gap-2 print:hidden sm:w-auto sm:shrink-0 sm:flex-row sm:items-center">
              {isDraft && (
                <>
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    onClick={() => setEditOpen(true)}
                    className="h-11 w-full sm:h-9 sm:w-auto"
                  >
                    <Pencil className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                    Edit Draft
                  </Button>
                  <Button
                    type="button"
                    variant="default"
                    size="sm"
                    onClick={() => {
                      setSendError(null);
                      setSendOpen(true);
                    }}
                    className="h-11 w-full sm:h-9 sm:w-auto"
                  >
                    <Send className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                    Issue Invoice
                  </Button>
                </>
              )}
              {canPay && (
                <Button
                  type="button"
                  variant="default"
                  size="sm"
                  onClick={() => setPaymentFormOpen(true)}
                  className="h-11 w-full sm:h-9 sm:w-auto"
                >
                  <CreditCard className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                  Record Payment
                </Button>
              )}
            </div>
          )}
        </div>
      </div>

      <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
        <StatCard
          label={`Invoice Total (${invoice.currency})`}
          value={formatMoney(invoice.total_amount, invoice.currency)}
          hint={`Subtotal ${formatMoney(invoice.subtotal, invoice.currency)} + tax ${formatMoney(invoice.tax_amount, invoice.currency)}`}
          icon={FileText}
          tone="default"
        />
        <StatCard
          label="Amount Paid"
          value={formatMoney(invoice.amount_paid, invoice.currency)}
          hint="Backend-reported total of recorded payments"
          icon={Wallet}
          tone={derivedBalance?.isSettled ? "sage" : "default"}
        />
        <StatCard
          label="Balance Due (Derived)"
          value={balanceDisplay}
          hint={
            derivedBalance?.isOverpaid
              ? `Payments exceed total by ${formatMoney(derivedBalance.rawDifference.replace(/^-/, ""), invoice.currency)} — verify records`
              : derivedBalance
                ? "Derived as total minus amount paid"
                : "Total or paid amount could not be validated"
          }
          icon={derivedBalance?.isOverpaid ? AlertTriangle : Landmark}
          tone={
            derivedBalance?.isOverpaid
              ? "crimson"
              : derivedBalance && !derivedBalance.isSettled
                ? "accent"
                : "sage"
          }
        />
      </div>

      {derivedBalance?.isOverpaid && (
        <div
          role="alert"
          className="flex items-start gap-2.5 rounded-lg border border-status-crimson/30 bg-status-crimson-soft/75 px-3.5 py-2.5 text-xs text-status-crimson"
        >
          <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
          <span>
            Recorded payments exceed the invoice total. Balance due is clamped
            to {formatMoney("0.00", invoice.currency)} — review payment history
            with your finance administrator.
          </span>
        </div>
      )}

      {feedback && (
        <div
          role="status"
          className="flex items-start gap-2 rounded-lg border border-status-sage/25 bg-status-sage-soft/75 px-3.5 py-2.5 text-xs text-status-sage print:hidden sm:items-center"
        >
          <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 sm:mt-0" aria-hidden="true" />
          <span className="min-w-0 break-words">{feedback}</span>
        </div>
      )}

      <div className="grid gap-4 lg:grid-cols-12">
        {/* Line Items & Totals */}
        <div className="min-w-0 space-y-4 lg:col-span-7">
          <div className="rounded-xl border border-ivory-200 bg-white p-4 sm:p-5">
            <h2 className="text-sm font-semibold text-navy-900">Line Items</h2>

            {/* Desktop Table */}
            <div className="mt-4 hidden overflow-x-auto rounded-lg border border-ivory-200 sm:block">
              <table className="w-full border-collapse text-left text-xs">
                <thead>
                  <tr className="border-b border-ivory-200 bg-ivory-50/80 text-[11px] font-medium text-ink-muted">
                    <th className="px-3.5 py-2.5">Description</th>
                    <th className="px-3.5 py-2.5 text-right">Qty</th>
                    <th className="px-3.5 py-2.5 text-right">Unit Price</th>
                    <th className="px-3.5 py-2.5 text-right">Line Total</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-ivory-200/70">
                  {invoice.items.map((item) => (
                    <tr key={item.id}>
                      <td className="break-words px-3.5 py-3 text-navy-900">
                        {item.description}
                      </td>
                      <td className="whitespace-nowrap px-3.5 py-3 text-right text-ink-secondary tabular-nums">
                        {formatQuantityDisplay(item.quantity)}
                      </td>
                      <td className="whitespace-nowrap px-3.5 py-3 text-right text-ink-secondary tabular-nums">
                        {formatMoney(item.unit_price, invoice.currency)}
                      </td>
                      <td className="whitespace-nowrap px-3.5 py-3 text-right font-medium text-navy-900 tabular-nums">
                        {formatMoney(item.line_total, invoice.currency)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            {/* Mobile Cards */}
            <div className="mt-4 space-y-2 sm:hidden">
              {invoice.items.map((item) => (
                <div
                  key={item.id}
                  className="rounded-lg border border-ivory-200 bg-ivory-50/40 p-3 text-xs"
                >
                  <p className="break-words font-medium text-navy-900">
                    {item.description}
                  </p>
                  <div className="mt-2 flex items-center justify-between gap-2 text-ink-muted">
                    <span className="tabular-nums">
                      {formatQuantityDisplay(item.quantity)} x{" "}
                      {formatMoney(item.unit_price, invoice.currency)}
                    </span>
                    <span className="font-semibold text-navy-900 tabular-nums">
                      {formatMoney(item.line_total, invoice.currency)}
                    </span>
                  </div>
                </div>
              ))}
            </div>

            {/* Totals Summary */}
            <dl className="mt-5 space-y-2 border-t border-ivory-200 pt-4 text-xs sm:ml-auto sm:max-w-xs">
              <div className="flex justify-between gap-2">
                <dt className="text-ink-muted">Subtotal</dt>
                <dd className="font-medium text-navy-900 tabular-nums">
                  {formatMoney(invoice.subtotal, invoice.currency)}
                </dd>
              </div>
              <div className="flex justify-between gap-2">
                <dt className="text-ink-muted">Tax</dt>
                <dd className="font-medium text-navy-900 tabular-nums">
                  {formatMoney(invoice.tax_amount, invoice.currency)}
                </dd>
              </div>
              <div className="flex justify-between gap-2 border-t border-ivory-200 pt-2 text-sm font-semibold text-navy-900">
                <dt>Total ({invoice.currency})</dt>
                <dd className="tabular-nums">
                  {formatMoney(invoice.total_amount, invoice.currency)}
                </dd>
              </div>
              <div className="flex justify-between gap-2">
                <dt className="text-ink-muted">Amount Paid</dt>
                <dd className="font-medium text-status-sage tabular-nums">
                  {formatMoney(invoice.amount_paid, invoice.currency)}
                </dd>
              </div>
              <div className="flex justify-between gap-2 border-t border-ivory-200 pt-2 text-sm font-semibold text-navy-900">
                <dt>Balance Due</dt>
                <dd className="tabular-nums">{balanceDisplay}</dd>
              </div>
            </dl>
          </div>

          {invoice.notes && (
            <div className="rounded-xl border border-ivory-200 bg-white p-4 sm:p-5">
              <h2 className="text-xs font-semibold text-navy-900">Notes</h2>
              <p className="mt-2 whitespace-pre-wrap [overflow-wrap:anywhere] text-sm leading-relaxed text-ink-secondary">
                {invoice.notes}
              </p>
            </div>
          )}
        </div>

        {/* Side Metadata */}
        <div className="min-w-0 space-y-4 lg:col-span-5">
          <div className="min-w-0 rounded-xl border border-ivory-200 bg-white p-4 sm:p-5">
            <h2 className="text-sm font-semibold text-navy-900">Invoice Details</h2>
            <dl className="mt-4 space-y-3 text-xs">
              <div className="flex flex-col gap-0.5 sm:flex-row sm:justify-between">
                <dt className="text-ink-muted">Issue Date</dt>
                <dd className="font-medium text-navy-900">
                  {formatShortDate(invoice.issue_date)}
                </dd>
              </div>
              <div className="flex flex-col gap-0.5 sm:flex-row sm:justify-between">
                <dt className="text-ink-muted">Due Date</dt>
                <dd className="font-medium text-navy-900">
                  {formatShortDate(invoice.due_date)}
                </dd>
              </div>
              <div className="flex flex-col gap-0.5 sm:flex-row sm:justify-between">
                <dt className="text-ink-muted">Currency</dt>
                <dd className="font-mono font-medium text-navy-900">
                  {invoice.currency}
                </dd>
              </div>
              <div className="flex flex-col gap-0.5 border-t border-ivory-200 pt-3 sm:flex-row sm:justify-between">
                <dt className="text-ink-muted">Created</dt>
                <dd className="font-medium text-navy-900">
                  {formatDateTime(invoice.created_at)}
                </dd>
              </div>
              <div className="flex flex-col gap-0.5 sm:flex-row sm:justify-between">
                <dt className="text-ink-muted">Last updated</dt>
                <dd className="font-medium text-navy-900">
                  {formatDateTime(invoice.updated_at)}
                </dd>
              </div>
            </dl>
          </div>

          <div className="rounded-xl border border-ivory-200 bg-ivory-50/80 p-4 text-xs leading-relaxed text-ink-muted print:hidden">
            <p className="font-medium text-navy-900">Available Actions Note</p>
            <p className="mt-1">
              PDF export, email delivery, GST breakdowns, and invoice cancellation
              are not yet available in the backend API. Issuing a draft updates its
              status to Sent without sending an email.
            </p>
          </div>
        </div>
      </div>

      {/* Payment History */}
      <section
        aria-labelledby="invoice-payments-heading"
        className="space-y-4 rounded-xl border border-ivory-200 bg-white p-4 sm:p-5"
      >
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2
              id="invoice-payments-heading"
              className="text-base font-semibold text-navy-900"
            >
              Payment History
            </h2>
            <p className="mt-0.5 text-xs text-ink-muted">
              Immutable payment entries recorded against this invoice.
            </p>
          </div>
          {canModify && canPay && (
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => setPaymentFormOpen(true)}
            >
              <CreditCard className="h-3.5 w-3.5" />
              Record Payment
            </Button>
          )}
        </div>

        {paymentsError && (
          <ErrorBlock
            title="Could not load payment history"
            message={paymentsError}
            onRetry={() => void loadPayments(activeOrg.id, paymentsPage)}
          />
        )}

        {paymentsLoading ? (
          <TableSkeleton rows={3} columns={5} />
        ) : paymentsError ? null : payments.length === 0 ? (
          <EmptyBlock
            title="No payments recorded yet"
            description={
              isDraft
                ? "Issue this draft invoice before recording payments."
                : "Payments recorded against this invoice will appear here."
            }
          />
        ) : (
          <>
            <div className="hidden overflow-x-auto rounded-lg border border-ivory-200 sm:block">
              <table className="w-full border-collapse text-left text-xs">
                <thead>
                  <tr className="border-b border-ivory-200 bg-ivory-50/80 text-[11px] font-medium text-ink-muted">
                    <th className="px-4 py-2.5">Date</th>
                    <th className="px-4 py-2.5">Method</th>
                    <th className="px-4 py-2.5">Reference</th>
                    <th className="px-4 py-2.5 text-right">Amount</th>
                    <th className="px-4 py-2.5 text-right">Action</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-ivory-200/70">
                  {payments.map((pay) => (
                    <tr key={pay.id} className="hover:bg-ivory-50/50">
                      <td className="whitespace-nowrap px-4 py-3 text-ink-secondary">
                        {formatShortDate(pay.payment_date)}
                      </td>
                      <td className="px-4 py-3">
                        <PaymentMethodBadge method={pay.payment_method} />
                      </td>
                      <td className="max-w-[200px] break-all px-4 py-3 text-ink-muted">
                        {pay.transaction_reference || "-"}
                      </td>
                      <td className="whitespace-nowrap px-4 py-3 text-right font-semibold text-navy-900 tabular-nums">
                        {formatMoney(pay.amount, invoice.currency)}
                      </td>
                      <td className="whitespace-nowrap px-4 py-3 text-right">
                        <button
                          type="button"
                          onClick={() => setViewingPayment(pay)}
                          className="cursor-pointer font-medium text-navy-900 hover:underline"
                        >
                          View
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            <div className="space-y-2 sm:hidden">
              {payments.map((pay) => (
                <div
                  key={pay.id}
                  className="rounded-lg border border-ivory-200 bg-ivory-50/40 p-3 text-xs"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-ink-muted">
                      {formatShortDate(pay.payment_date)}
                    </span>
                    <PaymentMethodBadge method={pay.payment_method} />
                  </div>
                  <div className="mt-2 flex items-center justify-between gap-2">
                    <span className="min-w-0 truncate text-ink-muted">
                      {pay.transaction_reference || "No reference"}
                    </span>
                    <span className="shrink-0 font-semibold text-navy-900 tabular-nums">
                      {formatMoney(pay.amount, invoice.currency)}
                    </span>
                  </div>
                  <div className="mt-2 flex justify-end border-t border-ivory-200/70 pt-1.5">
                    <button
                      type="button"
                      onClick={() => setViewingPayment(pay)}
                      className="cursor-pointer text-[11px] font-medium text-navy-900 hover:underline"
                    >
                      View details
                    </button>
                  </div>
                </div>
              ))}
            </div>

            <div className="print:hidden">
              <CrmPagination
                total={paymentsTotal}
                page={paymentsPage}
                pageSize={PAYMENT_PAGE_SIZE}
                label="payments"
                disabled={paymentsLoading}
                onPageChange={(next) => setPaymentsPage(next)}
              />
            </div>
          </>
        )}
      </section>

      <InvoiceFormSheet
        open={editOpen}
        onOpenChange={setEditOpen}
        organizationId={activeOrg.id}
        clients={clients}
        clientsMap={clientsMap}
        clientsHasMore={clientsHasMore}
        invoice={invoice}
        canSubmit={canModify && isDraft}
        onSaved={(updated) => {
          setInvoice(updated);
          setFeedback("Draft invoice updated.");
        }}
      />

      <ConfirmDialog
        open={sendOpen}
        onOpenChange={setSendOpen}
        title="Issue this invoice?"
        description={`This changes "${invoice.invoice_number}" from Draft to Sent and locks it from editing so payments can be recorded. It does not send an email or generate a PDF.`}
        confirmLabel="Issue Invoice"
        busy={sendBusy}
        error={sendError}
        onConfirm={handleSendInvoice}
      />

      <PaymentFormSheet
        open={paymentFormOpen}
        onOpenChange={setPaymentFormOpen}
        organizationId={activeOrg.id}
        eligibleInvoices={[invoice]}
        defaultInvoice={invoice}
        canSubmit={canModify && canPay}
        onSaved={() => {
          setFeedback("Payment recorded and invoice balance updated.");
          void loadInvoice(activeOrg.id);
          void loadPayments(activeOrg.id, 1);
          setPaymentsPage(1);
        }}
      />

      <PaymentDetailSheet
        open={Boolean(viewingPayment)}
        onOpenChange={(next) => {
          if (!next) setViewingPayment(null);
        }}
        payment={viewingPayment}
        invoiceNumber={invoice.invoice_number}
        invoiceCurrency={invoice.currency}
      />
    </div>
  );
}
