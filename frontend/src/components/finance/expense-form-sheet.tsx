"use client";

import * as React from "react";
import Link from "next/link";
import { AlertCircle, Ban, Loader2 } from "lucide-react";
import { ExpenseStatusBadge } from "@/components/finance/finance-badges";
import { Button } from "@/components/ui/button";
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetTitle,
} from "@/components/ui/sheet";
import { ApiError, backendApi } from "@/lib/api-client";
import { formatMoney } from "@/lib/currency";
import { formatDateTime, formatShortDate, toIsoDate } from "@/lib/date-ranges";
import {
  isValidCurrencyCode,
  normalizeMoneyString,
  parseCents,
} from "@/lib/money-math";
import {
  COMMON_CURRENCIES,
  type ExpenseCreate,
  type ExpenseResponse,
  type ExpenseUpdate,
} from "@/types/finance";
import type { ProjectResponse } from "@/types/projects";

interface ExpenseFormSheetProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  organizationId: string;
  projects: ProjectResponse[];
  projectsMap?: Record<string, string>;
  projectsHasMore?: boolean;
  categorySuggestions?: string[];
  expense?: ExpenseResponse | null;
  readOnly?: boolean;
  canSubmit?: boolean;
  onSaved?: (saved: ExpenseResponse) => void;
  onRequestVoid?: (expense: ExpenseResponse) => void;
}

export function ExpenseFormSheet({
  open,
  onOpenChange,
  organizationId,
  projects,
  projectsMap = {},
  projectsHasMore = false,
  categorySuggestions = [],
  expense = null,
  readOnly = false,
  canSubmit = true,
  onSaved,
  onRequestVoid,
}: ExpenseFormSheetProps) {
  const isEdit = Boolean(expense);
  const expenseKey = expense?.id ?? null;

  const [title, setTitle] = React.useState("");
  const [category, setCategory] = React.useState("");
  const [amount, setAmount] = React.useState("");
  const [currency, setCurrency] = React.useState("INR");
  const [expenseDate, setExpenseDate] = React.useState("");
  const [projectId, setProjectId] = React.useState("");
  const [description, setDescription] = React.useState("");
  const [submitting, setSubmitting] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);

  const wasOpenRef = React.useRef(false);
  const initializedKeyRef = React.useRef<string | null | undefined>(undefined);
  const submitSeqRef = React.useRef(0);
  const currentOrgIdRef = React.useRef(organizationId);
  const canSubmitRef = React.useRef(canSubmit);
  const readOnlyRef = React.useRef(readOnly);
  const expenseRef = React.useRef(expense);
  React.useEffect(() => {
    currentOrgIdRef.current = organizationId;
    canSubmitRef.current = canSubmit;
    readOnlyRef.current = readOnly;
    expenseRef.current = expense;
  });

  React.useEffect(() => {
    submitSeqRef.current += 1;
    setSubmitting(false);
  }, [organizationId, canSubmit, readOnly]);

  React.useEffect(() => {
    if (!open) {
      wasOpenRef.current = false;
      initializedKeyRef.current = undefined;
      return;
    }

    const justOpened = !wasOpenRef.current;
    const switched = initializedKeyRef.current !== expenseKey;
    wasOpenRef.current = true;
    if (!justOpened && !switched) return;

    initializedKeyRef.current = expenseKey;
    setError(null);

    const current = expenseRef.current;
    if (current) {
      setTitle(current.title);
      setCategory(current.category);
      setAmount(String(current.amount));
      setCurrency(current.currency);
      setExpenseDate(current.expense_date);
      setProjectId(current.project_id ?? "");
      setDescription(current.description ?? "");
    } else {
      setTitle("");
      setCategory("");
      setAmount("");
      setCurrency("INR");
      setExpenseDate(toIsoDate(new Date()));
      setProjectId("");
      setDescription("");
    }
  }, [open, expenseKey]);

  const unavailableProject = React.useMemo(() => {
    if (!projectId) return null;
    if (projects.some((p) => p.id === projectId)) return null;
    return projectsMap[projectId] ?? "Currently linked project";
  }, [projectId, projects, projectsMap]);

  const handleSubmit = async (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    if (readOnly || !canSubmit || !organizationId) return;
    setError(null);

    const trimmedTitle = title.trim();
    if (trimmedTitle.length < 2) {
      setError("Title must contain at least 2 characters.");
      return;
    }
    const trimmedCategory = category.trim();
    if (trimmedCategory.length < 2) {
      setError("Category must contain at least 2 characters.");
      return;
    }
    const normAmount = normalizeMoneyString(amount);
    const amountCents = parseCents(amount);
    if (normAmount === null || amountCents === null || amountCents <= BigInt(0)) {
      setError("Amount must be greater than 0 with up to 2 decimal places.");
      return;
    }
    if (!isValidCurrencyCode(currency)) {
      setError("Currency must be a valid 3-letter code (e.g. INR, USD).");
      return;
    }
    if (!expenseDate) {
      setError("Please select an expense date.");
      return;
    }

    const normCurrency = currency.trim().toUpperCase();
    const normProject = projectId.trim() || null;
    const normDescription = description.trim() || null;

    const submitOrgId = organizationId;
    const submitSeq = ++submitSeqRef.current;
    const isStale = () =>
      submitSeq !== submitSeqRef.current ||
      currentOrgIdRef.current !== submitOrgId ||
      !canSubmitRef.current ||
      readOnlyRef.current;

    setSubmitting(true);
    try {
      if (isEdit && expense) {
        const patch: ExpenseUpdate = {};
        if (trimmedTitle !== expense.title) patch.title = trimmedTitle;
        if (trimmedCategory !== expense.category) patch.category = trimmedCategory;
        if (normAmount !== normalizeMoneyString(String(expense.amount))) {
          patch.amount = normAmount;
        }
        if (normCurrency !== expense.currency) patch.currency = normCurrency;
        if (expenseDate !== expense.expense_date) patch.expense_date = expenseDate;
        if (normProject !== (expense.project_id ?? null)) {
          patch.project_id = normProject; // explicit null unlinks project
        }
        if (normDescription !== (expense.description ?? null)) {
          patch.description = normDescription;
        }

        if (Object.keys(patch).length === 0) {
          onOpenChange(false);
          return;
        }

        const updated = await backendApi<ExpenseResponse>(`/expenses/${expense.id}`, {
          method: "PUT",
          organizationId: submitOrgId,
          body: patch,
        });
        if (isStale()) return;
        onSaved?.(updated);
        onOpenChange(false);
      } else {
        const payload: ExpenseCreate = {
          title: trimmedTitle,
          category: trimmedCategory,
          amount: normAmount,
          currency: normCurrency,
          expense_date: expenseDate,
          project_id: normProject,
          description: normDescription,
        };
        const created = await backendApi<ExpenseResponse>("/expenses", {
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
          : "Unable to save expense right now. Please try again."
      );
    } finally {
      if (!isStale()) setSubmitting(false);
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
              {readOnly ? "Expense Details" : isEdit ? "Edit Expense" : "New Expense"}
            </SheetTitle>
            <SheetDescription className="mt-1 text-xs text-ink-muted">
              {readOnly
                ? expense?.status === "voided"
                  ? "Voided expenses are read-only and retained for audit history."
                  : "Read-only view based on your current organization role."
                : "Record business spending with optional project association."}
            </SheetDescription>
          </div>

          {readOnly && expense ? (
            <div className="flex min-h-0 flex-1 flex-col">
              <div className="flex-1 space-y-5 overflow-y-auto px-4 py-4 sm:px-6 sm:py-5">
                <div>
                  <h3 className="break-words text-base font-semibold text-navy-900">
                    {expense.title}
                  </h3>
                  <div className="mt-2 flex flex-wrap items-center gap-2">
                    <ExpenseStatusBadge status={expense.status} />
                    <span className="text-sm font-semibold text-navy-900 tabular-nums">
                      {formatMoney(expense.amount, expense.currency)}
                    </span>
                  </div>
                </div>

                <dl className="grid gap-4 border-t border-ivory-200 pt-4 text-sm sm:grid-cols-2">
                  <div className="min-w-0">
                    <dt className="text-xs text-ink-muted">Category</dt>
                    <dd className="mt-0.5 break-words font-medium text-navy-900">
                      {expense.category}
                    </dd>
                  </div>
                  <div className="min-w-0">
                    <dt className="text-xs text-ink-muted">Date</dt>
                    <dd className="mt-0.5 font-medium text-navy-900">
                      {formatShortDate(expense.expense_date)}
                    </dd>
                  </div>
                  <div className="min-w-0 sm:col-span-2">
                    <dt className="text-xs text-ink-muted">Project</dt>
                    <dd className="mt-0.5 break-words font-medium text-navy-900">
                      {expense.project_id ? (
                        <Link
                          href={`/app/projects/${expense.project_id}`}
                          onClick={() => onOpenChange(false)}
                          className="hover:underline"
                        >
                          {projectsMap[expense.project_id] ?? "Project"}
                        </Link>
                      ) : (
                        "None"
                      )}
                    </dd>
                  </div>
                </dl>

                <div className="border-t border-ivory-200 pt-4">
                  <p className="text-xs font-semibold text-navy-900">Description</p>
                  <p className="mt-1.5 whitespace-pre-wrap [overflow-wrap:anywhere] text-sm leading-relaxed text-ink-secondary">
                    {expense.description || "No description provided."}
                  </p>
                </div>

                <dl className="space-y-2 border-t border-ivory-200 pt-4 text-xs">
                  <div className="flex flex-col gap-0.5 sm:flex-row sm:justify-between">
                    <dt className="text-ink-muted">Created</dt>
                    <dd className="font-medium text-navy-900">
                      {formatDateTime(expense.created_at)}
                    </dd>
                  </div>
                  <div className="flex flex-col gap-0.5 sm:flex-row sm:justify-between">
                    <dt className="text-ink-muted">Last updated</dt>
                    <dd className="font-medium text-navy-900">
                      {formatDateTime(expense.updated_at)}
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
                    htmlFor="exp-title"
                    className="block text-xs font-medium text-navy-900"
                  >
                    Title *
                  </label>
                  <input
                    id="exp-title"
                    type="text"
                    required
                    minLength={2}
                    maxLength={150}
                    value={title}
                    onChange={(e) => setTitle(e.target.value)}
                    disabled={submitting}
                    placeholder="e.g. Cloud hosting subscription"
                    className="mt-1.5 h-10 w-full min-w-0 rounded-lg border border-ivory-300 bg-ivory-50/40 px-3 text-sm text-navy-900 focus:border-navy-900 focus:bg-white"
                  />
                </div>

                <div className="grid gap-4 sm:grid-cols-2">
                  <div className="min-w-0">
                    <label
                      htmlFor="exp-category"
                      className="block text-xs font-medium text-navy-900"
                    >
                      Category *
                    </label>
                    <input
                      id="exp-category"
                      type="text"
                      list="exp-category-list"
                      required
                      minLength={2}
                      maxLength={50}
                      value={category}
                      onChange={(e) => setCategory(e.target.value)}
                      disabled={submitting}
                      placeholder="e.g. Software, Travel"
                      className="mt-1.5 h-10 w-full min-w-0 rounded-lg border border-ivory-300 bg-ivory-50/40 px-3 text-sm text-navy-900 focus:border-navy-900 focus:bg-white"
                    />
                    <datalist id="exp-category-list">
                      {categorySuggestions.map((cat) => (
                        <option key={cat} value={cat} />
                      ))}
                    </datalist>
                  </div>

                  <div className="min-w-0">
                    <label
                      htmlFor="exp-date"
                      className="block text-xs font-medium text-navy-900"
                    >
                      Expense Date *
                    </label>
                    <input
                      id="exp-date"
                      type="date"
                      required
                      value={expenseDate}
                      onChange={(e) => setExpenseDate(e.target.value)}
                      disabled={submitting}
                      className="mt-1.5 h-10 w-full min-w-0 rounded-lg border border-ivory-300 bg-ivory-50/40 px-3 text-sm text-navy-900 focus:border-navy-900 focus:bg-white"
                    />
                  </div>
                </div>

                <div className="grid gap-4 sm:grid-cols-2">
                  <div className="min-w-0">
                    <label
                      htmlFor="exp-amount"
                      className="block text-xs font-medium text-navy-900"
                    >
                      Amount *
                    </label>
                    <input
                      id="exp-amount"
                      type="text"
                      inputMode="decimal"
                      required
                      value={amount}
                      onChange={(e) => setAmount(e.target.value)}
                      disabled={submitting}
                      placeholder="0.00"
                      className="mt-1.5 h-10 w-full min-w-0 rounded-lg border border-ivory-300 bg-ivory-50/40 px-3 text-sm text-navy-900 tabular-nums focus:border-navy-900 focus:bg-white"
                    />
                  </div>

                  <div className="min-w-0">
                    <label
                      htmlFor="exp-currency"
                      className="block text-xs font-medium text-navy-900"
                    >
                      Currency *
                    </label>
                    <input
                      id="exp-currency"
                      type="text"
                      list="exp-currency-list"
                      maxLength={3}
                      value={currency}
                      onChange={(e) => setCurrency(e.target.value.toUpperCase())}
                      disabled={submitting}
                      placeholder="INR"
                      className="mt-1.5 h-10 w-full min-w-0 rounded-lg border border-ivory-300 bg-ivory-50/40 px-3 text-sm uppercase text-navy-900 focus:border-navy-900 focus:bg-white"
                    />
                    <datalist id="exp-currency-list">
                      {COMMON_CURRENCIES.map((code) => (
                        <option key={code} value={code} />
                      ))}
                    </datalist>
                  </div>
                </div>

                <div className="min-w-0">
                  <label
                    htmlFor="exp-project"
                    className="block text-xs font-medium text-navy-900"
                  >
                    Project (optional)
                  </label>
                  <select
                    id="exp-project"
                    value={projectId}
                    onChange={(e) => setProjectId(e.target.value)}
                    disabled={submitting}
                    className="mt-1.5 h-10 w-full min-w-0 rounded-lg border border-ivory-300 bg-ivory-50/40 px-3 text-sm text-navy-900 focus:border-navy-900 focus:bg-white"
                  >
                    <option value="">No linked project</option>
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
                    htmlFor="exp-description"
                    className="block text-xs font-medium text-navy-900"
                  >
                    Description
                  </label>
                  <textarea
                    id="exp-description"
                    rows={3}
                    value={description}
                    onChange={(e) => setDescription(e.target.value)}
                    disabled={submitting}
                    placeholder="Vendor details, receipt reference, or notes..."
                    className="mt-1.5 w-full min-w-0 rounded-lg border border-ivory-300 bg-ivory-50/40 px-3 py-2 text-sm text-navy-900 focus:border-navy-900 focus:bg-white"
                  />
                </div>
              </div>

              <div className="flex flex-col-reverse gap-2 border-t border-ivory-200 px-4 py-3.5 sm:flex-row sm:items-center sm:justify-between sm:px-6 sm:py-4">
                <div className="w-full sm:w-auto">
                  {isEdit && expense && expense.status === "recorded" && onRequestVoid && (
                    <Button
                      type="button"
                      variant="outline"
                      disabled={submitting}
                      onClick={() => onRequestVoid(expense)}
                      className="w-full border-status-crimson/30 text-status-crimson hover:bg-status-crimson-soft sm:w-auto"
                    >
                      <Ban className="h-3.5 w-3.5 shrink-0" />
                      Void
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
                      "Record expense"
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
