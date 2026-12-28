"use client";

import * as React from "react";
import Link from "next/link";
import { Plus, RefreshCw, Search } from "lucide-react";
import { CrmPagination } from "@/components/crm/crm-pagination";
import {
  DerivedOverdueBadge,
  INVOICE_STATUS_LABELS,
  InvoiceStatusBadge,
} from "@/components/finance/finance-badges";
import { InvoiceFormSheet } from "@/components/finance/invoice-form-sheet";
import {
  EmptyBlock,
  ErrorBlock,
  ForbiddenBlock,
  LoadingBlock,
} from "@/components/app/state-blocks";
import { Button } from "@/components/ui/button";
import { formatMoney } from "@/lib/currency";
import { formatShortDate } from "@/lib/date-ranges";
import { calcOutstandingBalance, isInvoiceOverdue } from "@/lib/money-math";
import type { ClientResponse } from "@/types/crm";
import {
  INVOICE_STATUSES,
  type InvoiceResponse,
  type InvoiceStatus,
} from "@/types/finance";
import { cn } from "@/lib/utils";

interface InvoicesSectionProps {
  organizationId: string;
  canModify: boolean;
  invoices: InvoiceResponse[];
  total: number;
  page: number;
  pageSize: number;
  loading: boolean;
  error: string | null;
  errorStatus: number | null;
  search: string;
  statusFilter: InvoiceStatus | "";
  clientFilter: string;
  clients: ClientResponse[];
  clientsMap: Record<string, string>;
  clientsHasMore: boolean;
  clientsLoaded: boolean;
  onUpdateParams: (updates: Record<string, string | null>) => void;
  onClearFilters: () => void;
  onRefresh: () => void;
  onCreated: (created: InvoiceResponse) => void;
}

export function InvoicesSection({
  organizationId,
  canModify,
  invoices,
  total,
  page,
  pageSize,
  loading,
  error,
  errorStatus,
  search,
  statusFilter,
  clientFilter,
  clients,
  clientsMap,
  clientsHasMore,
  clientsLoaded,
  onUpdateParams,
  onClearFilters,
  onRefresh,
  onCreated,
}: InvoicesSectionProps) {
  const [searchInput, setSearchInput] = React.useState(search);
  const [sheetOpen, setSheetOpen] = React.useState(false);

  React.useEffect(() => {
    setSearchInput(search);
  }, [search]);

  React.useEffect(() => {
    if (!canModify) setSheetOpen(false);
  }, [canModify]);

  React.useEffect(() => {
    setSheetOpen(false);
  }, [organizationId]);

  const hasFilters = Boolean(search.trim() || statusFilter || clientFilter);
  const noClientsForInvoice = clientsLoaded && clients.length === 0;

  return (
    <div className="space-y-4">
      {/* Toolbar */}
      <div className="space-y-3 rounded-xl border border-ivory-200 bg-white p-3 sm:p-3.5">
        <div className="flex flex-col gap-2 sm:flex-row">
          <form
            onSubmit={(e) => {
              e.preventDefault();
              onUpdateParams({
                search: searchInput.trim() || null,
                page: null,
              });
            }}
            className="flex min-w-0 flex-1 flex-col gap-2 sm:flex-row"
          >
            <div className="relative min-w-0 flex-1">
              <Search className="pointer-events-none absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 text-ink-muted" />
              <input
                type="search"
                aria-label="Search invoices by invoice number"
                value={searchInput}
                onChange={(e) => setSearchInput(e.target.value)}
                placeholder="Search by invoice number (e.g. INV-2026...)"
                maxLength={50}
                className="h-10 w-full min-w-0 rounded-lg border border-ivory-300 bg-ivory-50/40 pr-3 pl-9 text-sm text-navy-900 placeholder:text-ink-muted/70 focus:border-navy-900 focus:bg-white"
              />
            </div>
            <div className="flex w-full items-center gap-2 sm:w-auto">
              <Button
                type="submit"
                variant="default"
                size="sm"
                className="h-10 flex-1 px-4 sm:flex-none"
              >
                Search
              </Button>
              {hasFilters && (
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={() => {
                    setSearchInput("");
                    onClearFilters();
                  }}
                  className="h-10 flex-1 sm:flex-none"
                >
                  Clear
                </Button>
              )}
            </div>
          </form>

          <div className="w-full min-w-0 sm:w-[210px] sm:shrink-0">
            <select
              aria-label="Filter invoices by customer"
              value={clientFilter}
              onChange={(e) =>
                onUpdateParams({
                  client_id: e.target.value || null,
                  page: null,
                })
              }
              className="h-10 w-full min-w-0 rounded-lg border border-ivory-300 bg-ivory-50/40 px-3 text-sm text-navy-900 focus:border-navy-900 focus:bg-white"
            >
              <option value="">All customers</option>
              {clientFilter && !clients.some((c) => c.id === clientFilter) && (
                <option value={clientFilter}>
                  {clientsMap[clientFilter] ?? "Selected customer"}
                </option>
              )}
              {clients.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}
                </option>
              ))}
            </select>
          </div>
        </div>

        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div
            role="group"
            aria-label="Filter invoices by status"
            className="flex flex-wrap items-center gap-1.5"
          >
            <button
              type="button"
              aria-pressed={!statusFilter}
              onClick={() => onUpdateParams({ status: null, page: null })}
              className={cn(
                "shrink-0 rounded-lg px-3 py-1.5 text-xs font-medium transition-colors cursor-pointer",
                !statusFilter
                  ? "bg-navy-900 text-ivory-50"
                  : "border border-ivory-200 bg-ivory-50 text-ink-secondary hover:text-navy-900"
              )}
            >
              All
            </button>
            {INVOICE_STATUSES.map((s) => (
              <button
                key={s}
                type="button"
                aria-pressed={statusFilter === s}
                onClick={() => onUpdateParams({ status: s, page: null })}
                className={cn(
                  "shrink-0 rounded-lg px-3 py-1.5 text-xs font-medium transition-colors cursor-pointer",
                  statusFilter === s
                    ? "bg-navy-900 text-ivory-50"
                    : "border border-ivory-200 bg-ivory-50 text-ink-secondary hover:text-navy-900"
                )}
              >
                {INVOICE_STATUS_LABELS[s]}
              </button>
            ))}
          </div>

          <div className="flex w-full items-center gap-2 sm:w-auto sm:shrink-0">
            <Button
              type="button"
              variant="outline"
              size="sm"
              disabled={loading}
              onClick={onRefresh}
              className="h-10 flex-1 sm:h-9 sm:flex-none"
            >
              <RefreshCw
                className={cn("h-3.5 w-3.5 shrink-0", loading && "animate-spin")}
              />
              Refresh
            </Button>
            {canModify && (
              <Button
                type="button"
                variant="default"
                size="sm"
                disabled={noClientsForInvoice}
                onClick={() => setSheetOpen(true)}
                className="h-10 flex-1 sm:h-9 sm:flex-none"
              >
                <Plus className="h-4 w-4 shrink-0" />
                New Invoice
              </Button>
            )}
          </div>
        </div>
      </div>

      {error &&
        (errorStatus === 403 ? (
          <ForbiddenBlock message={error} />
        ) : (
          <ErrorBlock
            title="Could not load invoices"
            message={error}
            onRetry={onRefresh}
          />
        ))}

      {loading ? (
        <LoadingBlock label="Loading invoices..." />
      ) : error ? null : invoices.length === 0 ? (
        <EmptyBlock
          title={
            noClientsForInvoice && !hasFilters
              ? "Add a customer first"
              : total > 0 && page > 1
                ? "No invoices on this page"
                : hasFilters
                  ? "No matching invoices found"
                  : "No invoices yet"
          }
          description={
            noClientsForInvoice && !hasFilters
              ? "Every invoice must be linked to a CRM customer. Create a customer before issuing an invoice."
              : total > 0 && page > 1
                ? "The current page is beyond the available results."
                : hasFilters
                  ? "Try clearing your search or selecting another status or customer filter."
                  : canModify
                    ? "Create your first draft invoice to bill a customer."
                    : "No invoices have been created in this organization yet."
          }
          action={
            noClientsForInvoice && !hasFilters ? (
              <Button variant="outline" size="sm" asChild>
                <Link href="/app/crm?tab=clients">Go to Customers</Link>
              </Button>
            ) : total > 0 && page > 1 ? (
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
            ) : canModify ? (
              <Button size="sm" onClick={() => setSheetOpen(true)}>
                <Plus className="h-4 w-4" />
                New Invoice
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
                  <th className="px-4 py-3">Invoice</th>
                  <th className="px-4 py-3">Status</th>
                  <th className="px-4 py-3">Issue / Due</th>
                  <th className="px-4 py-3 text-right">Total</th>
                  <th className="px-4 py-3 text-right">Balance Due</th>
                  <th className="px-4 py-3 text-right">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-ivory-200/70">
                {invoices.map((inv) => {
                  const balance = calcOutstandingBalance(
                    inv.total_amount,
                    inv.amount_paid
                  );
                  const overdue = isInvoiceOverdue(inv.due_date, inv.status);
                  return (
                    <tr key={inv.id} className="hover:bg-ivory-50/50">
                      <td className="max-w-[240px] px-4 py-3.5">
                        <Link
                          href={`/app/finance/invoices/${inv.id}`}
                          className="font-mono text-xs font-semibold text-navy-900 hover:underline"
                        >
                          {inv.invoice_number}
                        </Link>
                        <p className="mt-0.5 break-words text-[11px] text-ink-muted">
                          <Link
                            href={`/app/crm/clients/${inv.client_id}`}
                            className="hover:underline"
                          >
                            {clientsMap[inv.client_id] ?? "Customer"}
                          </Link>
                        </p>
                      </td>
                      <td className="px-4 py-3.5">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <InvoiceStatusBadge status={inv.status} />
                          {overdue && <DerivedOverdueBadge />}
                        </div>
                      </td>
                      <td className="whitespace-nowrap px-4 py-3.5 text-ink-secondary">
                        <div>{formatShortDate(inv.issue_date)}</div>
                        <div className="text-[11px] text-ink-muted">
                          Due {formatShortDate(inv.due_date)}
                        </div>
                      </td>
                      <td className="whitespace-nowrap px-4 py-3.5 text-right font-medium text-navy-900 tabular-nums">
                        {formatMoney(inv.total_amount, inv.currency)}
                      </td>
                      <td className="whitespace-nowrap px-4 py-3.5 text-right font-semibold text-navy-900 tabular-nums">
                        {formatMoney(balance, inv.currency)}
                      </td>
                      <td className="whitespace-nowrap px-4 py-3.5 text-right">
                        <Link
                          href={`/app/finance/invoices/${inv.id}`}
                          className="font-medium text-navy-900 hover:underline"
                        >
                          View
                        </Link>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>

          {/* Mobile Cards */}
          <div className="space-y-2.5 md:hidden">
            {invoices.map((inv) => {
              const balance = calcOutstandingBalance(
                inv.total_amount,
                inv.amount_paid
              );
              const overdue = isInvoiceOverdue(inv.due_date, inv.status);
              return (
                <Link
                  key={inv.id}
                  href={`/app/finance/invoices/${inv.id}`}
                  className="block min-w-0 overflow-hidden rounded-xl border border-ivory-200 bg-white p-3.5 transition-colors hover:border-ivory-300 sm:p-4"
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0 flex-1">
                      <p className="font-mono text-xs font-semibold text-navy-900">
                        {inv.invoice_number}
                      </p>
                      <p className="mt-0.5 break-words text-xs text-ink-muted">
                        {clientsMap[inv.client_id] ?? "Customer"}
                      </p>
                    </div>
                    <div className="flex shrink-0 flex-col items-end gap-1">
                      <InvoiceStatusBadge status={inv.status} />
                      {overdue && <DerivedOverdueBadge />}
                    </div>
                  </div>

                  <div className="mt-3 flex flex-wrap items-center justify-between gap-2 border-t border-ivory-200 pt-2.5 text-xs">
                    <span className="text-ink-muted">
                      Due {formatShortDate(inv.due_date)}
                    </span>
                    <div className="text-right tabular-nums">
                      <p className="font-semibold text-navy-900">
                        {formatMoney(balance, inv.currency)}{" "}
                        <span className="text-[10.5px] font-normal text-ink-muted">
                          due
                        </span>
                      </p>
                      <p className="text-[10.5px] text-ink-muted">
                        Total {formatMoney(inv.total_amount, inv.currency)}
                      </p>
                    </div>
                  </div>
                </Link>
              );
            })}
          </div>

          <CrmPagination
            total={total}
            page={page}
            pageSize={pageSize}
            label="invoices"
            disabled={loading}
            onPageChange={(nextPage) =>
              onUpdateParams({ page: nextPage === 1 ? null : String(nextPage) })
            }
          />
        </>
      )}

      <InvoiceFormSheet
        open={sheetOpen}
        onOpenChange={setSheetOpen}
        organizationId={organizationId}
        clients={clients}
        clientsMap={clientsMap}
        clientsHasMore={clientsHasMore}
        canSubmit={canModify}
        onSaved={onCreated}
      />
    </div>
  );
}
