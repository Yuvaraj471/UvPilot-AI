"use client";

import * as React from "react";
import Link from "next/link";
import { CreditCard, ListChecks, Plus, RefreshCw, Wallet } from "lucide-react";
import { CrmPagination } from "@/components/crm/crm-pagination";
import {
  PAYMENT_METHOD_LABELS,
  PaymentMethodBadge,
} from "@/components/finance/finance-badges";
import { PaymentDetailSheet } from "@/components/finance/payment-detail-sheet";
import { PaymentFormSheet } from "@/components/finance/payment-form-sheet";
import {
  EmptyBlock,
  ErrorBlock,
  ForbiddenBlock,
  TableSkeleton,
} from "@/components/app/state-blocks";
import { Button } from "@/components/ui/button";
import { Select } from "@/components/ui/select";
import { StatCard } from "@/components/ui/stat-card";
import { formatMoney } from "@/lib/currency";
import { formatShortDate } from "@/lib/date-ranges";
import {
  getTotalPages,
  summarizePageAmountsByCurrency,
} from "@/lib/finance-helpers";
import {
  PAYMENT_METHODS,
  type InvoiceResponse,
  type PaymentMethod,
  type PaymentResponse,
} from "@/types/finance";
import { cn } from "@/lib/utils";

interface PaymentsSectionProps {
  organizationId: string;
  canModify: boolean;
  payments: PaymentResponse[];
  total: number;
  page: number;
  pageSize: number;
  loading: boolean;
  error: string | null;
  errorStatus: number | null;
  invoiceFilter: string;
  methodFilter: PaymentMethod | "";
  invoicesLookup: InvoiceResponse[];
  invoicesMap: Record<string, InvoiceResponse>;
  invoicesHasMore: boolean;
  invoicesLoaded: boolean;
  onUpdateParams: (updates: Record<string, string | null>) => void;
  onClearFilters: () => void;
  onRefresh: () => void;
  onRecorded: (payment: PaymentResponse) => void;
}

export function PaymentsSection({
  organizationId,
  canModify,
  payments,
  total,
  page,
  pageSize,
  loading,
  error,
  errorStatus,
  invoiceFilter,
  methodFilter,
  invoicesLookup,
  invoicesMap,
  invoicesHasMore,
  invoicesLoaded,
  onUpdateParams,
  onClearFilters,
  onRefresh,
  onRecorded,
}: PaymentsSectionProps) {
  const [formOpen, setFormOpen] = React.useState(false);
  const [viewingPayment, setViewingPayment] = React.useState<PaymentResponse | null>(
    null
  );

  React.useEffect(() => {
    setFormOpen(false);
    setViewingPayment(null);
  }, [organizationId]);

  React.useEffect(() => {
    if (!canModify) setFormOpen(false);
  }, [canModify]);

  const eligibleInvoices = React.useMemo(
    () =>
      invoicesLookup.filter(
        (inv) => inv.status === "sent" || inv.status === "partially_paid"
      ),
    [invoicesLookup]
  );

  const noEligibleInvoices = invoicesLoaded && eligibleInvoices.length === 0;
  const hasFilters = Boolean(invoiceFilter || methodFilter);
  const totalPages = getTotalPages(total, pageSize);

  const pageSummary = React.useMemo(
    () =>
      summarizePageAmountsByCurrency(
        payments.map((pay) => ({
          currency: invoicesMap[pay.invoice_id]?.currency ?? null,
          amount: pay.amount,
        }))
      ),
    [payments, invoicesMap]
  );

  const paymentTotalValue = pageSummary.singleCurrency
    ? formatMoney(pageSummary.entries[0].amount, pageSummary.singleCurrency)
    : pageSummary.entries.length > 1
      ? `${pageSummary.entries.length} currencies`
      : pageSummary.hasUnresolvedCurrency
        ? "Pending currency"
        : "—";

  const paymentTotalHint = pageSummary.hasUnresolvedCurrency
    ? `${pageSummary.unresolvedCount} payment${pageSummary.unresolvedCount === 1 ? "" : "s"} awaiting invoice currency`
    : pageSummary.entries.length > 1
      ? `Current page only: ${pageSummary.entries
          .map((e) => formatMoney(e.amount, e.currency))
          .join(" · ")}`
      : "Current page only · no conversion";

  return (
    <div className="space-y-4">
      {!loading && !error && payments.length > 0 && (
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
          <StatCard
            label={hasFilters ? "Matching Payments" : "Total Payments"}
            value={total}
            hint={
              totalPages > 1
                ? `Page ${page} of ${totalPages}`
                : "Backend-reported count"
            }
            icon={CreditCard}
            tone="default"
          />
          <StatCard
            label="Shown on This Page"
            value={payments.length}
            hint="Immutable recorded payment entries"
            icon={ListChecks}
            tone="sage"
          />
          <StatCard
            label="Page Payment Total"
            value={paymentTotalValue}
            hint={paymentTotalHint}
            icon={Wallet}
            tone="default"
          />
        </div>
      )}

      <div className="space-y-3 rounded-xl border border-ivory-200 bg-white p-3 sm:p-3.5">
        <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
          <div className="w-full min-w-0 sm:max-w-xs">
            <Select
              aria-label="Filter payments by invoice"
              value={invoiceFilter}
              onChange={(e) =>
                onUpdateParams({
                  invoice_id: e.target.value || null,
                  page: null,
                })
              }
              className="h-11 bg-ivory-50/40 focus:bg-white sm:h-10"
            >
              <option value="">All invoices</option>
              {invoiceFilter && !invoicesLookup.some((i) => i.id === invoiceFilter) && (
                <option value={invoiceFilter}>
                  {invoicesMap[invoiceFilter]?.invoice_number ?? "Selected invoice"}
                </option>
              )}
              {invoicesLookup.map((inv) => (
                <option key={inv.id} value={inv.id}>
                  {inv.invoice_number}
                </option>
              ))}
            </Select>
            {invoicesHasMore && (
              <p className="mt-1 text-[11px] text-ink-muted">
                Showing the latest 100 invoices.
              </p>
            )}
          </div>

          <div className="flex w-full items-center gap-2 sm:w-auto sm:shrink-0">
            {hasFilters && (
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={onClearFilters}
                className="h-11 flex-1 sm:h-9 sm:flex-none"
              >
                Clear
              </Button>
            )}
            <Button
              type="button"
              variant="outline"
              size="sm"
              disabled={loading}
              onClick={onRefresh}
              className="h-11 flex-1 sm:h-9 sm:flex-none"
            >
              <RefreshCw
                aria-hidden="true"
                className={cn(
                  "h-3.5 w-3.5 shrink-0 motion-reduce:animate-none",
                  loading && "animate-spin"
                )}
              />
              Refresh
            </Button>
            {canModify && (
              <Button
                type="button"
                variant="default"
                size="sm"
                disabled={noEligibleInvoices}
                onClick={() => setFormOpen(true)}
                className="h-11 flex-1 sm:h-9 sm:flex-none"
              >
                <Plus className="h-4 w-4 shrink-0" aria-hidden="true" />
                Record Payment
              </Button>
            )}
          </div>
        </div>

        <div
          role="group"
          aria-label="Filter payments by method"
          className="flex flex-wrap items-center gap-1.5"
        >
          <button
            type="button"
            aria-pressed={!methodFilter}
            onClick={() => onUpdateParams({ payment_method: null, page: null })}
            className={cn(
              "min-h-[38px] shrink-0 rounded-lg px-3 py-1.5 text-xs font-medium transition-colors cursor-pointer motion-reduce:transition-none sm:min-h-0",
              !methodFilter
                ? "bg-navy-900 text-ivory-50"
                : "border border-ivory-200 bg-ivory-50 text-ink-secondary hover:text-navy-900"
            )}
          >
            All
          </button>
          {PAYMENT_METHODS.map((m) => (
            <button
              key={m}
              type="button"
              aria-pressed={methodFilter === m}
              onClick={() => onUpdateParams({ payment_method: m, page: null })}
              className={cn(
                "min-h-[38px] shrink-0 rounded-lg px-3 py-1.5 text-xs font-medium transition-colors cursor-pointer motion-reduce:transition-none sm:min-h-0",
                methodFilter === m
                  ? "bg-navy-900 text-ivory-50"
                  : "border border-ivory-200 bg-ivory-50 text-ink-secondary hover:text-navy-900"
              )}
            >
              {PAYMENT_METHOD_LABELS[m]}
            </button>
          ))}
        </div>
      </div>

      {error &&
        (errorStatus === 403 ? (
          <ForbiddenBlock message={error} />
        ) : (
          <ErrorBlock
            title="Could not load payments"
            message={error}
            onRetry={onRefresh}
          />
        ))}

      {loading ? (
        <TableSkeleton rows={5} columns={6} />
      ) : error ? null : payments.length === 0 ? (
        <EmptyBlock
          title={
            total > 0 && page > 1
              ? "No payments on this page"
              : hasFilters
                ? "No matching payments found"
                : "No payments recorded yet"
          }
          description={
            total > 0 && page > 1
              ? "The current page is beyond the available results."
              : hasFilters
                ? "Try clearing your invoice or payment method filter."
                : noEligibleInvoices
                  ? "Issue a draft invoice first — payments can only be recorded against sent or partially paid invoices."
                  : canModify
                    ? "Record a payment received against an issued invoice."
                    : "No payments have been recorded in this organization yet."
          }
          action={
            total > 0 && page > 1 ? (
              <Button
                variant="outline"
                size="sm"
                onClick={() => onUpdateParams({ page: null })}
              >
                Go to page 1
              </Button>
            ) : hasFilters ? (
              <Button variant="outline" size="sm" onClick={onClearFilters}>
                Clear filters
              </Button>
            ) : noEligibleInvoices ? (
              <Button
                variant="outline"
                size="sm"
                onClick={() =>
                  onUpdateParams({
                    tab: null,
                    invoice_id: null,
                    payment_method: null,
                    page: null,
                  })
                }
              >
                Go to Invoices
              </Button>
            ) : canModify ? (
              <Button size="sm" onClick={() => setFormOpen(true)}>
                <Plus className="h-4 w-4" />
                Record Payment
              </Button>
            ) : undefined
          }
        />
      ) : (
        <>
          {/* Desktop Table */}
          <div className="hidden overflow-x-auto rounded-xl border border-ivory-200 bg-white md:block">
            <table className="w-full border-collapse text-left text-xs">
              <thead>
                <tr className="border-b border-ivory-200 bg-ivory-50/80 text-[11px] font-medium text-ink-muted">
                  <th className="px-4 py-3">Date</th>
                  <th className="px-4 py-3">Invoice</th>
                  <th className="px-4 py-3">Method</th>
                  <th className="px-4 py-3">Reference</th>
                  <th className="px-4 py-3 text-right">Amount</th>
                  <th className="px-4 py-3 text-right">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-ivory-200/70">
                {payments.map((pay) => {
                  const inv = invoicesMap[pay.invoice_id];
                  return (
                    <tr key={pay.id} className="hover:bg-ivory-50/50">
                      <td className="whitespace-nowrap px-4 py-3.5 text-ink-secondary">
                        {formatShortDate(pay.payment_date)}
                      </td>
                      <td className="px-4 py-3.5">
                        <Link
                          href={`/app/finance/invoices/${pay.invoice_id}`}
                          className="font-mono text-xs font-semibold text-navy-900 hover:underline"
                        >
                          {inv?.invoice_number ?? "View invoice"}
                        </Link>
                      </td>
                      <td className="px-4 py-3.5">
                        <PaymentMethodBadge method={pay.payment_method} />
                      </td>
                      <td className="max-w-[200px] break-all px-4 py-3.5 text-ink-muted">
                        {pay.transaction_reference || "-"}
                      </td>
                      <td className="whitespace-nowrap px-4 py-3.5 text-right font-semibold text-navy-900 tabular-nums">
                        {inv
                          ? formatMoney(pay.amount, inv.currency)
                          : String(pay.amount)}
                      </td>
                      <td className="whitespace-nowrap px-4 py-3.5 text-right">
                        <button
                          type="button"
                          onClick={() => setViewingPayment(pay)}
                          className="cursor-pointer font-medium text-navy-900 hover:underline"
                        >
                          View
                        </button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>

          {/* Mobile Cards */}
          <div className="space-y-2.5 md:hidden">
            {payments.map((pay) => {
              const inv = invoicesMap[pay.invoice_id];
              return (
                <div
                  key={pay.id}
                  className="min-w-0 overflow-hidden rounded-xl border border-ivory-200 bg-white p-3.5 sm:p-4"
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0 flex-1">
                      <Link
                        href={`/app/finance/invoices/${pay.invoice_id}`}
                        className="font-mono text-xs font-semibold text-navy-900 hover:underline"
                      >
                        {inv?.invoice_number ?? "View invoice"}
                      </Link>
                      <p className="mt-0.5 text-xs text-ink-muted">
                        {formatShortDate(pay.payment_date)}
                      </p>
                    </div>
                    <span className="shrink-0">
                      <PaymentMethodBadge method={pay.payment_method} />
                    </span>
                  </div>

                  <div className="mt-3 flex flex-wrap items-center justify-between gap-2 border-t border-ivory-200 pt-2.5 text-xs">
                    <span className="min-w-0 truncate text-ink-muted">
                      {pay.transaction_reference || "No reference"}
                    </span>
                    <span className="shrink-0 font-semibold text-navy-900 tabular-nums">
                      {inv
                        ? formatMoney(pay.amount, inv.currency)
                        : String(pay.amount)}
                    </span>
                  </div>

                  <div className="mt-2 flex justify-end border-t border-ivory-200/70 pt-2">
                    <button
                      type="button"
                      onClick={() => setViewingPayment(pay)}
                      className="cursor-pointer text-[11px] font-medium text-navy-900 hover:underline"
                    >
                      View details
                    </button>
                  </div>
                </div>
              );
            })}
          </div>

          <CrmPagination
            total={total}
            page={page}
            pageSize={pageSize}
            label="payments"
            disabled={loading}
            onPageChange={(nextPage) =>
              onUpdateParams({ page: nextPage === 1 ? null : String(nextPage) })
            }
          />
        </>
      )}

      <PaymentFormSheet
        open={formOpen}
        onOpenChange={setFormOpen}
        organizationId={organizationId}
        eligibleInvoices={eligibleInvoices}
        canSubmit={canModify}
        onSaved={onRecorded}
      />

      <PaymentDetailSheet
        open={Boolean(viewingPayment)}
        onOpenChange={(next) => {
          if (!next) setViewingPayment(null);
        }}
        payment={viewingPayment}
        invoiceNumber={
          viewingPayment ? invoicesMap[viewingPayment.invoice_id]?.invoice_number : undefined
        }
        invoiceCurrency={
          viewingPayment ? invoicesMap[viewingPayment.invoice_id]?.currency ?? null : null
        }
      />
    </div>
  );
}
