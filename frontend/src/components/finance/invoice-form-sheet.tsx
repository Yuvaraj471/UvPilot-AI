"use client";

import * as React from "react";
import { AlertCircle, Loader2, Plus, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetTitle,
} from "@/components/ui/sheet";
import { ApiError, backendApi } from "@/lib/api-client";
import { formatMoney } from "@/lib/currency";
import { toIsoDate } from "@/lib/date-ranges";
import {
  calcInvoiceTotals,
  calcLineTotal,
  isValidCurrencyCode,
  normalizeMoneyString,
  normalizeQuantityString,
} from "@/lib/money-math";
import type { ClientResponse } from "@/types/crm";
import {
  COMMON_CURRENCIES,
  type InvoiceCreate,
  type InvoiceItemCreate,
  type InvoiceResponse,
  type InvoiceUpdate,
} from "@/types/finance";

interface DraftItemRow {
  localId: string;
  description: string;
  quantity: string;
  unit_price: string;
}

interface InvoiceFormSheetProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  organizationId: string;
  clients: ClientResponse[];
  clientsMap?: Record<string, string>;
  clientsHasMore?: boolean;
  invoice?: InvoiceResponse | null; // Draft only when editing
  canSubmit?: boolean;
  onSaved: (saved: InvoiceResponse) => void;
}

let rowCounter = 1;
function makeEmptyRow(): DraftItemRow {
  return {
    localId: `row-${rowCounter++}`,
    description: "",
    quantity: "1",
    unit_price: "",
  };
}

function addDaysIso(baseIso: string, days: number): string {
  const [y, m, d] = baseIso.split("-").map(Number);
  const dt = new Date(y, m - 1, d);
  dt.setDate(dt.getDate() + days);
  return toIsoDate(dt);
}

export function InvoiceFormSheet({
  open,
  onOpenChange,
  organizationId,
  clients,
  clientsMap = {},
  clientsHasMore = false,
  invoice = null,
  canSubmit = true,
  onSaved,
}: InvoiceFormSheetProps) {
  const isEdit = Boolean(invoice);
  const invoiceKey = invoice?.id ?? null;

  const [clientId, setClientId] = React.useState("");
  const [issueDate, setIssueDate] = React.useState("");
  const [dueDate, setDueDate] = React.useState("");
  const [currency, setCurrency] = React.useState("INR");
  const [taxAmount, setTaxAmount] = React.useState("0");
  const [notes, setNotes] = React.useState("");
  const [items, setItems] = React.useState<DraftItemRow[]>([makeEmptyRow()]);
  const [submitting, setSubmitting] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);

  const wasOpenRef = React.useRef(false);
  const initializedKeyRef = React.useRef<string | null | undefined>(undefined);
  const submitSeqRef = React.useRef(0);
  const currentOrgIdRef = React.useRef(organizationId);
  const canSubmitRef = React.useRef(canSubmit);
  const invoiceRef = React.useRef(invoice);
  const clientsRef = React.useRef(clients);
  React.useEffect(() => {
    currentOrgIdRef.current = organizationId;
    canSubmitRef.current = canSubmit;
    invoiceRef.current = invoice;
    clientsRef.current = clients;
  });

  React.useEffect(() => {
    submitSeqRef.current += 1;
    setSubmitting(false);
  }, [organizationId, canSubmit]);

  React.useEffect(() => {
    if (!open) {
      wasOpenRef.current = false;
      initializedKeyRef.current = undefined;
      return;
    }

    const justOpened = !wasOpenRef.current;
    const switched = initializedKeyRef.current !== invoiceKey;
    wasOpenRef.current = true;
    if (!justOpened && !switched) return;

    initializedKeyRef.current = invoiceKey;
    setError(null);

    const current = invoiceRef.current;
    if (current) {
      setClientId(current.client_id);
      setIssueDate(current.issue_date);
      setDueDate(current.due_date);
      setCurrency(current.currency);
      setTaxAmount(String(current.tax_amount));
      setNotes(current.notes ?? "");
      setItems(
        current.items.length > 0
          ? current.items.map((item) => ({
              localId: item.id,
              description: item.description,
              quantity: String(item.quantity).replace(/(\.\d*?[1-9])0+$/, "$1").replace(/\.0+$/, ""),
              unit_price: String(item.unit_price),
            }))
          : [makeEmptyRow()]
      );
    } else {
      const today = toIsoDate(new Date());
      setClientId(clientsRef.current[0]?.id ?? "");
      setIssueDate(today);
      setDueDate(addDaysIso(today, 30));
      setCurrency("INR");
      setTaxAmount("0");
      setNotes("");
      setItems([makeEmptyRow()]);
    }
  }, [open, invoiceKey]);

  React.useEffect(() => {
    if (!open || invoiceKey !== null) return;
    setClientId((prev) => prev || clients[0]?.id || "");
  }, [open, invoiceKey, clients]);

  const unavailableClient = React.useMemo(() => {
    if (!clientId) return null;
    if (clients.some((c) => c.id === clientId)) return null;
    return clientsMap[clientId] ?? "Currently linked customer";
  }, [clientId, clients, clientsMap]);

  const normalizedCurrency = isValidCurrencyCode(currency)
    ? currency.trim().toUpperCase()
    : "INR";

  const totals = React.useMemo(
    () => calcInvoiceTotals(items, taxAmount),
    [items, taxAmount]
  );

  const updateRow = (
    localId: string,
    field: keyof Omit<DraftItemRow, "localId">,
    value: string
  ) => {
    setItems((prev) =>
      prev.map((row) =>
        row.localId === localId ? { ...row, [field]: value } : row
      )
    );
  };

  const removeRow = (localId: string) => {
    setItems((prev) => (prev.length > 1 ? prev.filter((r) => r.localId !== localId) : prev));
  };

  const handleSubmit = async (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    if (!canSubmit || !organizationId) return;
    setError(null);

    if (!clientId.trim()) {
      setError("Please select a customer for this invoice.");
      return;
    }
    if (!issueDate || !dueDate) {
      setError("Please enter both an issue date and a due date.");
      return;
    }
    if (dueDate < issueDate) {
      setError("Due date cannot be earlier than issue date.");
      return;
    }
    if (!isValidCurrencyCode(currency)) {
      setError("Currency must be a valid 3-letter code (e.g. INR, USD).");
      return;
    }
    const normTax = normalizeMoneyString(taxAmount.trim() || "0");
    if (normTax === null) {
      setError("Tax amount must be a non-negative number with up to 2 decimal places.");
      return;
    }

    const normalizedItems: InvoiceItemCreate[] = [];
    for (let i = 0; i < items.length; i += 1) {
      const row = items[i];
      const desc = row.description.trim();
      if (!desc) {
        setError(`Line item ${i + 1}: description is required.`);
        return;
      }
      if (desc.length > 255) {
        setError(`Line item ${i + 1}: description must be 255 characters or fewer.`);
        return;
      }
      const normQty = normalizeQuantityString(row.quantity);
      if (normQty === null) {
        setError(
          `Line item ${i + 1}: quantity must be greater than 0 with up to 3 decimal places.`
        );
        return;
      }
      const normPrice = normalizeMoneyString(row.unit_price);
      if (normPrice === null) {
        setError(
          `Line item ${i + 1}: unit price must be 0 or greater with up to 2 decimal places.`
        );
        return;
      }
      normalizedItems.push({
        description: desc,
        quantity: normQty,
        unit_price: normPrice,
      });
    }

    const normCurrency = currency.trim().toUpperCase();
    const normNotes = notes.trim() || null;

    const submitOrgId = organizationId;
    const submitSeq = ++submitSeqRef.current;
    const isStale = () =>
      submitSeq !== submitSeqRef.current ||
      currentOrgIdRef.current !== submitOrgId ||
      !canSubmitRef.current;

    setSubmitting(true);
    try {
      if (isEdit && invoice) {
        const patch: InvoiceUpdate = {};
        if (clientId !== invoice.client_id) patch.client_id = clientId;
        if (issueDate !== invoice.issue_date) patch.issue_date = issueDate;
        if (dueDate !== invoice.due_date) patch.due_date = dueDate;
        if (normCurrency !== invoice.currency) patch.currency = normCurrency;
        if (normTax !== normalizeMoneyString(String(invoice.tax_amount))) {
          patch.tax_amount = normTax;
        }
        if (normNotes !== (invoice.notes ?? null)) patch.notes = normNotes;

        const itemsChanged =
          normalizedItems.length !== invoice.items.length ||
          normalizedItems.some((item, idx) => {
            const orig = invoice.items[idx];
            return (
              item.description !== orig.description ||
              item.quantity !== normalizeQuantityString(String(orig.quantity)) ||
              item.unit_price !== normalizeMoneyString(String(orig.unit_price))
            );
          });
        if (itemsChanged) {
          patch.items = normalizedItems;
        }

        if (Object.keys(patch).length === 0) {
          onOpenChange(false);
          return;
        }

        const updated = await backendApi<InvoiceResponse>(`/invoices/${invoice.id}`, {
          method: "PUT",
          organizationId: submitOrgId,
          body: patch,
        });
        if (isStale()) return;
        onSaved(updated);
        onOpenChange(false);
      } else {
        const payload: InvoiceCreate = {
          client_id: clientId,
          issue_date: issueDate,
          due_date: dueDate,
          currency: normCurrency,
          tax_amount: normTax,
          notes: normNotes,
          items: normalizedItems,
        };
        const created = await backendApi<InvoiceResponse>("/invoices", {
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
          : "Unable to save invoice right now. Please try again."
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
      <SheetContent className="h-dvh max-w-[580px] bg-white p-0">
        <div className="flex h-full min-h-0 flex-col">
          <div className="border-b border-ivory-200 px-4 py-4 pr-16 sm:px-6 sm:py-5">
            <SheetTitle className="font-sans text-lg font-semibold text-navy-900">
              {isEdit ? "Edit Draft Invoice" : "New Draft Invoice"}
            </SheetTitle>
            <SheetDescription className="mt-1 text-xs text-ink-muted">
              {isEdit
                ? "Only draft invoices can be modified. Totals recalculate automatically."
                : "Invoice number is assigned automatically. Invoices start in Draft status."}
            </SheetDescription>
          </div>

          <form
            onSubmit={handleSubmit}
            className="flex min-h-0 flex-1 flex-col overflow-hidden"
            noValidate
          >
            <div className="flex-1 space-y-5 overflow-y-auto px-4 py-4 sm:px-6 sm:py-5">
              {error && (
                <div
                  role="alert"
                  className="flex items-start gap-2 rounded-lg border border-status-crimson/25 bg-status-crimson-soft p-3 text-xs text-status-crimson"
                >
                  <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
                  <span className="min-w-0 [overflow-wrap:anywhere]">{error}</span>
                </div>
              )}

              <div className="grid gap-4 sm:grid-cols-2">
                <div className="min-w-0 sm:col-span-2">
                  <label
                    htmlFor="inv-client"
                    className="block text-xs font-medium text-navy-900"
                  >
                    Customer *
                  </label>
                  <select
                    id="inv-client"
                    required
                    value={clientId}
                    onChange={(e) => setClientId(e.target.value)}
                    disabled={submitting}
                    className="mt-1.5 h-10 w-full min-w-0 rounded-lg border border-ivory-300 bg-ivory-50/40 px-3 text-sm text-navy-900 focus:border-navy-900 focus:bg-white"
                  >
                    {!clientId && <option value="">Select a customer...</option>}
                    {unavailableClient && (
                      <option value={clientId}>{unavailableClient}</option>
                    )}
                    {clients.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.company ? `${c.name} (${c.company})` : c.name}
                      </option>
                    ))}
                  </select>
                  {clientsHasMore && (
                    <p className="mt-1 text-[11px] text-ink-muted">
                      Showing the latest 100 customers.
                    </p>
                  )}
                </div>

                <div className="min-w-0">
                  <label
                    htmlFor="inv-issue-date"
                    className="block text-xs font-medium text-navy-900"
                  >
                    Issue Date *
                  </label>
                  <input
                    id="inv-issue-date"
                    type="date"
                    required
                    value={issueDate}
                    onChange={(e) => setIssueDate(e.target.value)}
                    disabled={submitting}
                    className="mt-1.5 h-10 w-full min-w-0 rounded-lg border border-ivory-300 bg-ivory-50/40 px-3 text-sm text-navy-900 focus:border-navy-900 focus:bg-white"
                  />
                </div>

                <div className="min-w-0">
                  <label
                    htmlFor="inv-due-date"
                    className="block text-xs font-medium text-navy-900"
                  >
                    Due Date *
                  </label>
                  <input
                    id="inv-due-date"
                    type="date"
                    required
                    min={issueDate || undefined}
                    value={dueDate}
                    onChange={(e) => setDueDate(e.target.value)}
                    disabled={submitting}
                    className="mt-1.5 h-10 w-full min-w-0 rounded-lg border border-ivory-300 bg-ivory-50/40 px-3 text-sm text-navy-900 focus:border-navy-900 focus:bg-white"
                  />
                </div>

                <div className="min-w-0">
                  <label
                    htmlFor="inv-currency"
                    className="block text-xs font-medium text-navy-900"
                  >
                    Currency (3-letter code) *
                  </label>
                  <input
                    id="inv-currency"
                    type="text"
                    list="inv-currency-list"
                    maxLength={3}
                    value={currency}
                    onChange={(e) => setCurrency(e.target.value.toUpperCase())}
                    disabled={submitting}
                    placeholder="INR"
                    className="mt-1.5 h-10 w-full min-w-0 rounded-lg border border-ivory-300 bg-ivory-50/40 px-3 text-sm uppercase text-navy-900 focus:border-navy-900 focus:bg-white"
                  />
                  <datalist id="inv-currency-list">
                    {COMMON_CURRENCIES.map((code) => (
                      <option key={code} value={code} />
                    ))}
                  </datalist>
                </div>

                <div className="min-w-0">
                  <label
                    htmlFor="inv-tax"
                    className="block text-xs font-medium text-navy-900"
                  >
                    Flat Tax Amount ({normalizedCurrency})
                  </label>
                  <input
                    id="inv-tax"
                    type="text"
                    inputMode="decimal"
                    value={taxAmount}
                    onChange={(e) => setTaxAmount(e.target.value)}
                    disabled={submitting}
                    placeholder="0.00"
                    className="mt-1.5 h-10 w-full min-w-0 rounded-lg border border-ivory-300 bg-ivory-50/40 px-3 text-sm text-navy-900 tabular-nums focus:border-navy-900 focus:bg-white"
                  />
                </div>
              </div>

              {/* Dynamic Line Items */}
              <div className="space-y-3 border-t border-ivory-200 pt-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <h3 className="text-xs font-semibold text-navy-900">
                      Line Items *
                    </h3>
                    <p className="text-[11px] text-ink-muted">
                      Quantity allows up to 3 decimals; unit price up to 2.
                    </p>
                  </div>
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    disabled={submitting}
                    onClick={() => setItems((prev) => [...prev, makeEmptyRow()])}
                    className="h-8 text-xs"
                  >
                    <Plus className="h-3.5 w-3.5" />
                    Add item
                  </Button>
                </div>

                <div className="space-y-2.5">
                  {items.map((row, index) => (
                    <div
                      key={row.localId}
                      className="rounded-xl border border-ivory-200 bg-ivory-50/50 p-3 space-y-2.5"
                    >
                      <div className="flex items-start justify-between gap-2">
                        <label
                          htmlFor={`item-desc-${row.localId}`}
                          className="text-[11px] font-medium text-ink-muted"
                        >
                          Item {index + 1}
                        </label>
                        {items.length > 1 && (
                          <button
                            type="button"
                            disabled={submitting}
                            aria-label={`Remove line item ${index + 1}`}
                            onClick={() => removeRow(row.localId)}
                            className="cursor-pointer rounded p-0.5 text-status-crimson hover:bg-status-crimson-soft disabled:opacity-50"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        )}
                      </div>

                      <input
                        id={`item-desc-${row.localId}`}
                        type="text"
                        maxLength={255}
                        value={row.description}
                        onChange={(e) =>
                          updateRow(row.localId, "description", e.target.value)
                        }
                        disabled={submitting}
                        placeholder="Product or service description"
                        className="h-9 w-full min-w-0 rounded-lg border border-ivory-300 bg-white px-3 text-sm text-navy-900 focus:border-navy-900"
                      />

                      <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-3">
                        <div className="min-w-0">
                          <label
                            htmlFor={`item-qty-${row.localId}`}
                            className="block text-[10.5px] text-ink-muted"
                          >
                            Qty
                          </label>
                          <input
                            id={`item-qty-${row.localId}`}
                            type="text"
                            inputMode="decimal"
                            value={row.quantity}
                            onChange={(e) =>
                              updateRow(row.localId, "quantity", e.target.value)
                            }
                            disabled={submitting}
                            placeholder="1"
                            className="mt-1 h-9 w-full min-w-0 rounded-lg border border-ivory-300 bg-white px-2.5 text-sm text-navy-900 tabular-nums focus:border-navy-900"
                          />
                        </div>

                        <div className="min-w-0">
                          <label
                            htmlFor={`item-price-${row.localId}`}
                            className="block text-[10.5px] text-ink-muted"
                          >
                            Unit Price
                          </label>
                          <input
                            id={`item-price-${row.localId}`}
                            type="text"
                            inputMode="decimal"
                            value={row.unit_price}
                            onChange={(e) =>
                              updateRow(row.localId, "unit_price", e.target.value)
                            }
                            disabled={submitting}
                            placeholder="0.00"
                            className="mt-1 h-9 w-full min-w-0 rounded-lg border border-ivory-300 bg-white px-2.5 text-sm text-navy-900 tabular-nums focus:border-navy-900"
                          />
                        </div>

                        <div className="col-span-2 flex items-center justify-between border-t border-ivory-200 pt-2 sm:col-span-1 sm:flex-col sm:items-end sm:justify-end sm:border-t-0 sm:pt-0">
                          <span className="text-[10.5px] text-ink-muted">
                            Line total
                          </span>
                          <span className="text-sm font-semibold text-navy-900 tabular-nums">
                            {formatMoney(
                              calcLineTotal(row.quantity, row.unit_price),
                              normalizedCurrency
                            )}
                          </span>
                        </div>
                      </div>
                    </div>
                  ))}
                </div>
              </div>

              {/* Exact Calculated Totals */}
              <div className="rounded-xl border border-ivory-200 bg-ivory-50 p-4 space-y-2 text-xs">
                <div className="flex justify-between gap-2">
                  <span className="text-ink-muted">Subtotal</span>
                  <span className="font-medium text-navy-900 tabular-nums">
                    {formatMoney(totals.subtotal, normalizedCurrency)}
                  </span>
                </div>
                <div className="flex justify-between gap-2">
                  <span className="text-ink-muted">Tax (flat amount)</span>
                  <span className="font-medium text-navy-900 tabular-nums">
                    {formatMoney(totals.tax, normalizedCurrency)}
                  </span>
                </div>
                <div className="flex justify-between gap-2 border-t border-ivory-200 pt-2 text-sm font-semibold text-navy-900">
                  <span>Total ({normalizedCurrency})</span>
                  <span className="tabular-nums">
                    {formatMoney(totals.total, normalizedCurrency)}
                  </span>
                </div>
              </div>

              <div className="min-w-0">
                <label
                  htmlFor="inv-notes"
                  className="block text-xs font-medium text-navy-900"
                >
                  Notes
                </label>
                <textarea
                  id="inv-notes"
                  rows={3}
                  value={notes}
                  onChange={(e) => setNotes(e.target.value)}
                  disabled={submitting}
                  placeholder="Payment instructions or terms..."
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
                  "Save draft"
                ) : (
                  "Create draft invoice"
                )}
              </Button>
            </div>
          </form>
        </div>
      </SheetContent>
    </Sheet>
  );
}
