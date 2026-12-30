"use client";

import * as React from "react";
import Link from "next/link";
import { Ban, CheckCircle2, Plus, Receipt, RefreshCw, Search, Wallet } from "lucide-react";
import { ConfirmDialog } from "@/components/crm/crm-badges";
import { CrmPagination } from "@/components/crm/crm-pagination";
import {
  EXPENSE_STATUS_LABELS,
  ExpenseStatusBadge,
} from "@/components/finance/finance-badges";
import { ExpenseFormSheet } from "@/components/finance/expense-form-sheet";
import {
  EmptyBlock,
  ErrorBlock,
  ForbiddenBlock,
  TableSkeleton,
} from "@/components/app/state-blocks";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { StatCard } from "@/components/ui/stat-card";
import { ApiError, backendApi } from "@/lib/api-client";
import { formatMoney } from "@/lib/currency";
import { formatShortDate } from "@/lib/date-ranges";
import {
  getTotalPages,
  summarizePageAmountsByCurrency,
} from "@/lib/finance-helpers";
import {
  EXPENSE_STATUSES,
  type ExpenseResponse,
  type ExpenseStatus,
} from "@/types/finance";
import type { ProjectResponse } from "@/types/projects";
import { cn } from "@/lib/utils";

interface ExpensesSectionProps {
  organizationId: string;
  canModify: boolean;
  expenses: ExpenseResponse[];
  total: number;
  page: number;
  pageSize: number;
  loading: boolean;
  error: string | null;
  errorStatus: number | null;
  search: string;
  categoryFilter: string;
  statusFilter: ExpenseStatus | "";
  projects: ProjectResponse[];
  projectsMap: Record<string, string>;
  projectsHasMore: boolean;
  onUpdateParams: (updates: Record<string, string | null>) => void;
  onClearFilters: () => void;
  onRefresh: () => void;
  onChanged: (message: string) => void;
}

export function ExpensesSection({
  organizationId,
  canModify,
  expenses,
  total,
  page,
  pageSize,
  loading,
  error,
  errorStatus,
  search,
  categoryFilter,
  statusFilter,
  projects,
  projectsMap,
  projectsHasMore,
  onUpdateParams,
  onClearFilters,
  onRefresh,
  onChanged,
}: ExpensesSectionProps) {
  const [searchInput, setSearchInput] = React.useState(search);
  const [categoryInput, setCategoryInput] = React.useState(categoryFilter);
  const [sheetOpen, setSheetOpen] = React.useState(false);
  const [editingExpense, setEditingExpense] = React.useState<ExpenseResponse | null>(
    null
  );
  const [voidTarget, setVoidTarget] = React.useState<ExpenseResponse | null>(null);
  const [voidBusy, setVoidBusy] = React.useState(false);
  const [voidError, setVoidError] = React.useState<string | null>(null);

  const voidSeqRef = React.useRef(0);
  const currentOrgIdRef = React.useRef(organizationId);
  const canModifyRef = React.useRef(canModify);
  const prevCanModifyRef = React.useRef(canModify);
  React.useEffect(() => {
    currentOrgIdRef.current = organizationId;
    canModifyRef.current = canModify;
  });

  React.useEffect(() => {
    setSearchInput(search);
  }, [search]);

  React.useEffect(() => {
    setCategoryInput(categoryFilter);
  }, [categoryFilter]);

  React.useEffect(() => {
    voidSeqRef.current += 1;
    setVoidBusy(false);
    setSheetOpen(false);
    setEditingExpense(null);
    setVoidTarget(null);
    setVoidError(null);
  }, [organizationId]);

  React.useEffect(() => {
    const revoked = prevCanModifyRef.current && !canModify;
    prevCanModifyRef.current = canModify;
    if (!canModify) {
      voidSeqRef.current += 1;
      setVoidBusy(false);
      setVoidTarget(null);
      setVoidError(null);
      if (revoked || (sheetOpen && !editingExpense)) {
        setSheetOpen(false);
        setEditingExpense(null);
      }
    }
  }, [canModify, sheetOpen, editingExpense]);

  const categorySuggestions = React.useMemo(() => {
    const set = new Set<string>();
    for (const e of expenses) {
      if (e.category) set.add(e.category);
    }
    return Array.from(set).sort((a, b) => a.localeCompare(b));
  }, [expenses]);

  const handleVoidConfirm = async () => {
    if (!voidTarget || !canModify) return;
    const submitOrgId = organizationId;
    const submitSeq = ++voidSeqRef.current;
    const isStale = () =>
      submitSeq !== voidSeqRef.current ||
      currentOrgIdRef.current !== submitOrgId ||
      !canModifyRef.current;

    setVoidBusy(true);
    setVoidError(null);
    try {
      await backendApi<ExpenseResponse>(`/expenses/${voidTarget.id}/void`, {
        method: "POST",
        organizationId: submitOrgId,
      });
      if (isStale()) return;
      const voidedTitle = voidTarget.title;
      setVoidTarget(null);
      setSheetOpen(false);
      setEditingExpense(null);
      onChanged(`Expense "${voidedTitle}" voided.`);
    } catch (err) {
      if (isStale()) return;
      setVoidError(
        err instanceof ApiError ? err.message : "Could not void expense right now."
      );
    } finally {
      if (!isStale()) setVoidBusy(false);
    }
  };

  const hasFilters = Boolean(search.trim() || categoryFilter.trim() || statusFilter);
  const totalPages = getTotalPages(total, pageSize);

  const pageStats = React.useMemo(() => {
    const recorded = expenses.filter((e) => e.status === "recorded");
    const voidedCount = expenses.length - recorded.length;
    const recordedTotals = summarizePageAmountsByCurrency(
      recorded.map((e) => ({ currency: e.currency, amount: e.amount }))
    );
    return { recordedCount: recorded.length, voidedCount, recordedTotals };
  }, [expenses]);

  const recordedValue = pageStats.recordedTotals.singleCurrency
    ? formatMoney(
        pageStats.recordedTotals.entries[0].amount,
        pageStats.recordedTotals.singleCurrency
      )
    : pageStats.recordedTotals.entries.length > 1
      ? `${pageStats.recordedTotals.entries.length} currencies`
      : "—";

  const recordedHint =
    pageStats.recordedTotals.entries.length > 1
      ? `Current page only (voided excluded): ${pageStats.recordedTotals.entries
          .map((e) => formatMoney(e.amount, e.currency))
          .join(" · ")}`
      : "Current page only · voided excluded";

  return (
    <div className="space-y-4">
      {!loading && !error && expenses.length > 0 && (
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
          <StatCard
            label={hasFilters ? "Matching Expenses" : "Total Expenses"}
            value={total}
            hint={
              totalPages > 1
                ? `Page ${page} of ${totalPages} (${expenses.length} shown)`
                : "Backend-reported count"
            }
            icon={Receipt}
            tone="default"
          />
          <StatCard
            label="Recorded on This Page"
            value={pageStats.recordedCount}
            hint={
              pageStats.voidedCount > 0
                ? `${pageStats.voidedCount} voided excluded from totals`
                : "All items on current page are recorded"
            }
            icon={CheckCircle2}
            tone="sage"
          />
          <StatCard
            label="Page Recorded Total"
            value={recordedValue}
            hint={recordedHint}
            icon={Wallet}
            tone="default"
          />
        </div>
      )}

      <div className="space-y-3 rounded-xl border border-ivory-200 bg-white p-3 sm:p-3.5">
        <form
          onSubmit={(e) => {
            e.preventDefault();
            onUpdateParams({
              search: searchInput.trim() || null,
              category: categoryInput.trim() || null,
              page: null,
            });
          }}
          className="flex flex-col gap-2 sm:flex-row"
        >
          <div className="relative min-w-0 flex-1">
            <Search
              aria-hidden="true"
              className="pointer-events-none absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 text-ink-muted"
            />
            <Input
              type="search"
              aria-label="Search expenses by title or description"
              value={searchInput}
              onChange={(e) => setSearchInput(e.target.value)}
              placeholder="Search title or description..."
              maxLength={50}
              className="h-11 bg-ivory-50/40 pl-9 focus:bg-white sm:h-10"
            />
          </div>

          <Input
            type="text"
            list="exp-filter-cat-list"
            aria-label="Filter expenses by exact category"
            value={categoryInput}
            onChange={(e) => setCategoryInput(e.target.value)}
            placeholder="Exact category"
            maxLength={50}
            className="h-11 bg-ivory-50/40 focus:bg-white sm:h-10 sm:w-[170px] sm:shrink-0"
          />
          <datalist id="exp-filter-cat-list">
            {categorySuggestions.map((cat) => (
              <option key={cat} value={cat} />
            ))}
          </datalist>

          <div className="flex w-full items-center gap-2 sm:w-auto sm:shrink-0">
            <Button
              type="submit"
              variant="default"
              size="sm"
              className="h-11 flex-1 px-4 sm:h-10 sm:flex-none"
            >
              Filter
            </Button>
            {hasFilters && (
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => {
                  setSearchInput("");
                  setCategoryInput("");
                  onClearFilters();
                }}
                className="h-11 flex-1 sm:h-10 sm:flex-none"
              >
                Clear
              </Button>
            )}
          </div>
        </form>

        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div
            role="group"
            aria-label="Filter expenses by status"
            className="flex flex-wrap items-center gap-1.5"
          >
            <button
              type="button"
              aria-pressed={!statusFilter}
              onClick={() => onUpdateParams({ status: null, page: null })}
              className={cn(
                "min-h-[38px] shrink-0 rounded-lg px-3 py-1.5 text-xs font-medium transition-colors cursor-pointer motion-reduce:transition-none sm:min-h-0",
                !statusFilter
                  ? "bg-navy-900 text-ivory-50"
                  : "border border-ivory-200 bg-ivory-50 text-ink-secondary hover:text-navy-900"
              )}
            >
              All
            </button>
            {EXPENSE_STATUSES.map((s) => (
              <button
                key={s}
                type="button"
                aria-pressed={statusFilter === s}
                onClick={() => onUpdateParams({ status: s, page: null })}
                className={cn(
                  "min-h-[38px] shrink-0 rounded-lg px-3 py-1.5 text-xs font-medium transition-colors cursor-pointer motion-reduce:transition-none sm:min-h-0",
                  statusFilter === s
                    ? "bg-navy-900 text-ivory-50"
                    : "border border-ivory-200 bg-ivory-50 text-ink-secondary hover:text-navy-900"
                )}
              >
                {EXPENSE_STATUS_LABELS[s]}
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
                onClick={() => {
                  setEditingExpense(null);
                  setSheetOpen(true);
                }}
                className="h-11 flex-1 sm:h-9 sm:flex-none"
              >
                <Plus className="h-4 w-4 shrink-0" aria-hidden="true" />
                New Expense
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
            title="Could not load expenses"
            message={error}
            onRetry={onRefresh}
          />
        ))}

      {loading ? (
        <TableSkeleton rows={5} columns={6} />
      ) : error ? null : expenses.length === 0 ? (
        <EmptyBlock
          title={
            total > 0 && page > 1
              ? "No expenses on this page"
              : hasFilters
                ? "No matching expenses found"
                : "No expenses recorded yet"
          }
          description={
            total > 0 && page > 1
              ? "The current page is beyond the available results."
              : hasFilters
                ? "Try clearing your search, category, or status filters."
                : canModify
                  ? "Record business expenses to keep spending organized."
                  : "No expenses have been recorded in this organization yet."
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
            ) : canModify ? (
              <Button
                size="sm"
                onClick={() => {
                  setEditingExpense(null);
                  setSheetOpen(true);
                }}
              >
                <Plus className="h-4 w-4" />
                New Expense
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
                  <th className="px-4 py-3">Expense</th>
                  <th className="px-4 py-3">Category</th>
                  <th className="px-4 py-3">Date</th>
                  <th className="px-4 py-3">Status</th>
                  <th className="px-4 py-3 text-right">Amount</th>
                  <th className="px-4 py-3 text-right">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-ivory-200/70">
                {expenses.map((exp) => {
                  const isVoided = exp.status === "voided";
                  return (
                    <tr key={exp.id} className="hover:bg-ivory-50/50">
                      <td className="max-w-[240px] px-4 py-3.5">
                        <button
                          type="button"
                          onClick={() => {
                            setEditingExpense(exp);
                            setSheetOpen(true);
                          }}
                          className="cursor-pointer break-words text-left font-semibold text-navy-900 hover:underline"
                        >
                          {exp.title}
                        </button>
                        {exp.project_id && (
                          <p className="mt-0.5 break-words text-[11px] text-ink-muted">
                            <Link
                              href={`/app/projects/${exp.project_id}`}
                              className="hover:underline"
                            >
                              {projectsMap[exp.project_id] ?? "Project"}
                            </Link>
                          </p>
                        )}
                      </td>
                      <td className="break-words px-4 py-3.5 text-ink-secondary">
                        {exp.category}
                      </td>
                      <td className="whitespace-nowrap px-4 py-3.5 text-ink-secondary">
                        {formatShortDate(exp.expense_date)}
                      </td>
                      <td className="px-4 py-3.5">
                        <ExpenseStatusBadge status={exp.status} />
                      </td>
                      <td
                        className={cn(
                          "whitespace-nowrap px-4 py-3.5 text-right font-semibold tabular-nums",
                          isVoided
                            ? "text-ink-muted line-through"
                            : "text-navy-900"
                        )}
                      >
                        {formatMoney(exp.amount, exp.currency)}
                      </td>
                      <td className="whitespace-nowrap px-4 py-3.5 text-right">
                        <div className="inline-flex items-center gap-3">
                          <button
                            type="button"
                            onClick={() => {
                              setEditingExpense(exp);
                              setSheetOpen(true);
                            }}
                            className="cursor-pointer font-medium text-navy-900 hover:underline"
                          >
                            {canModify && !isVoided ? "Edit" : "View"}
                          </button>
                          {canModify && !isVoided && (
                            <button
                              type="button"
                              aria-label={`Void expense ${exp.title}`}
                              onClick={() => {
                                setVoidError(null);
                                setVoidTarget(exp);
                              }}
                              className="cursor-pointer rounded p-1 text-status-crimson hover:bg-status-crimson-soft"
                            >
                              <Ban className="h-3.5 w-3.5" />
                            </button>
                          )}
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>

          {/* Mobile Cards */}
          <div className="space-y-2.5 md:hidden">
            {expenses.map((exp) => {
              const isVoided = exp.status === "voided";
              return (
                <div
                  key={exp.id}
                  className="min-w-0 overflow-hidden rounded-xl border border-ivory-200 bg-white p-3.5 sm:p-4"
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0 flex-1">
                      <button
                        type="button"
                        onClick={() => {
                          setEditingExpense(exp);
                          setSheetOpen(true);
                        }}
                        className="cursor-pointer break-words text-left text-sm font-semibold text-navy-900 hover:underline"
                      >
                        {exp.title}
                      </button>
                      <p className="mt-0.5 break-words text-xs text-ink-muted">
                        {exp.category}
                        {exp.project_id
                          ? ` | ${projectsMap[exp.project_id] ?? "Project"}`
                          : ""}
                      </p>
                    </div>
                    <span className="shrink-0">
                      <ExpenseStatusBadge status={exp.status} />
                    </span>
                  </div>

                  <div className="mt-3 flex flex-wrap items-center justify-between gap-2 border-t border-ivory-200 pt-2.5 text-xs">
                    <span className="text-ink-muted">
                      {formatShortDate(exp.expense_date)}
                    </span>
                    <span
                      className={cn(
                        "font-semibold tabular-nums",
                        isVoided ? "text-ink-muted line-through" : "text-navy-900"
                      )}
                    >
                      {formatMoney(exp.amount, exp.currency)}
                    </span>
                  </div>

                  <div className="mt-2.5 flex items-center justify-end gap-4 border-t border-ivory-200/70 pt-2 text-[11px]">
                    <button
                      type="button"
                      onClick={() => {
                        setEditingExpense(exp);
                        setSheetOpen(true);
                      }}
                      className="cursor-pointer font-medium text-navy-900 hover:underline"
                    >
                      {canModify && !isVoided ? "Edit" : "View"}
                    </button>
                    {canModify && !isVoided && (
                      <button
                        type="button"
                        onClick={() => {
                          setVoidError(null);
                          setVoidTarget(exp);
                        }}
                        className="cursor-pointer font-medium text-status-crimson hover:underline"
                      >
                        Void
                      </button>
                    )}
                  </div>
                </div>
              );
            })}
          </div>

          <CrmPagination
            total={total}
            page={page}
            pageSize={pageSize}
            label="expenses"
            disabled={loading}
            onPageChange={(nextPage) =>
              onUpdateParams({ page: nextPage === 1 ? null : String(nextPage) })
            }
          />
        </>
      )}

      <ExpenseFormSheet
        open={sheetOpen}
        onOpenChange={setSheetOpen}
        organizationId={organizationId}
        projects={projects}
        projectsMap={projectsMap}
        projectsHasMore={projectsHasMore}
        categorySuggestions={categorySuggestions}
        expense={editingExpense}
        readOnly={
          Boolean(editingExpense) &&
          (!canModify || editingExpense?.status === "voided")
        }
        canSubmit={canModify && editingExpense?.status !== "voided"}
        onRequestVoid={
          canModify
            ? (target) => {
                setVoidError(null);
                setVoidTarget(target);
              }
            : undefined
        }
        onSaved={(saved) =>
          onChanged(
            `Expense "${saved.title}" ${editingExpense ? "updated" : "recorded"}.`
          )
        }
      />

      <ConfirmDialog
        open={Boolean(voidTarget)}
        onOpenChange={(next) => {
          if (!next) {
            setVoidTarget(null);
            setVoidError(null);
          }
        }}
        title="Void this expense?"
        description={
          voidTarget
            ? `Voiding "${voidTarget.title}" permanently marks it as voided and excludes it from financial analytics. Voided expenses cannot be edited or restored, and the record is kept for audit history (not deleted).`
            : ""
        }
        confirmLabel="Void Expense"
        confirmVariant="destructive"
        busy={voidBusy}
        error={voidError}
        onConfirm={handleVoidConfirm}
      />
    </div>
  );
}
