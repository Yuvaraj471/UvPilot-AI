"use client";

import * as React from "react";
import { AlertCircle, Loader2 } from "lucide-react";
import { PAYMENT_METHOD_LABELS } from "@/components/finance/finance-badges";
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
  calcOutstandingBalance,
  compareMoney,
  normalizeMoneyString,
  parseCents,
} from "@/lib/money-math";
import {
  PAYMENT_METHODS,
  type InvoiceResponse,
  type PaymentCreate,
  type PaymentMethod,
  type PaymentResponse,
} from "@/types/finance";

interface PaymentFormSheetProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  organizationId: string;
  eligibleInvoices: InvoiceResponse[];
  defaultInvoice?: InvoiceResponse | null;
  canSubmit?: boolean;
  onSaved: (payment: PaymentResponse) => void;
}

export function PaymentFormSheet({
  open,
  onOpenChange,
  organizationId,
  eligibleInvoices,
  defaultInvoice = null,
  canSubmit = true,
  onSaved,
}: PaymentFormSheetProps) {
  const [invoiceId, setInvoiceId] = React.useState("");
  const [amount, setAmount] = React.useState("");
  const [paymentDate, setPaymentDate] = React.useState("");
  const [paymentMethod, setPaymentMethod] = React.useState<PaymentMethod>("upi");
  const [reference, setReference] = React.useState("");
  const [notes, setNotes] = React.useState("");
  const [submitting, setSubmitting] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);

  const wasOpenRef = React.useRef(false);
  const submitSeqRef = React.useRef(0);
  const currentOrgIdRef = React.useRef(organizationId);
  const canSubmitRef = React.useRef(canSubmit);
  const defaultInvoiceRef = React.useRef(defaultInvoice);
  const eligibleRef = React.useRef(eligibleInvoices);
  React.useEffect(() => {
    currentOrgIdRef.current = organizationId;
    canSubmitRef.current = canSubmit;
    defaultInvoiceRef.current = defaultInvoice;
    eligibleRef.current = eligibleInvoices;
  });

  React.useEffect(() => {
    submitSeqRef.current += 1;
    setSubmitting(false);
  }, [organizationId, canSubmit]);

  React.useEffect(() => {
    if (!open) {
      wasOpenRef.current = false;
      return;
    }
    if (wasOpenRef.current) return;
    wasOpenRef.current = true;
    setError(null);

    const target = defaultInvoiceRef.current ?? eligibleRef.current[0] ?? null;
    setInvoiceId(target?.id ?? "");
    setAmount(
      target ? calcOutstandingBalance(target.total_amount, target.amount_paid) : ""
    );
    setPaymentDate(toIsoDate(new Date()));
    setPaymentMethod("upi");
    setReference("");
    setNotes("");
  }, [open]);

  const invoiceOptions = React.useMemo(() => {
    if (
      defaultInvoice &&
      !eligibleInvoices.some((inv) => inv.id === defaultInvoice.id)
    ) {
      return [defaultInvoice, ...eligibleInvoices];
    }
    return eligibleInvoices;
  }, [defaultInvoice, eligibleInvoices]);

  const selectedInvoice = React.useMemo(
    () => invoiceOptions.find((inv) => inv.id === invoiceId) ?? null,
    [invoiceOptions, invoiceId]
  );

  const outstanding = selectedInvoice
    ? calcOutstandingBalance(selectedInvoice.total_amount, selectedInvoice.amount_paid)
    : null;

  const handleSubmit = async (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    if (!canSubmit || !organizationId) return;
    setError(null);

    if (!selectedInvoice) {
      setError("Please select an eligible sent or partially paid invoice.");
      return;
    }
    const normAmount = normalizeMoneyString(amount);
    const amountCents = parseCents(amount);
    if (normAmount === null || amountCents === null || amountCents <= BigInt(0)) {
      setError("Payment amount must be greater than 0 with up to 2 decimal places.");
      return;
    }
    if (outstanding && compareMoney(normAmount, outstanding) === 1) {
      setError(
        `Payment exceeds the outstanding balance of ${formatMoney(outstanding, selectedInvoice.currency)}.`
      );
      return;
    }
    if (!paymentDate) {
      setError("Please select a payment date.");
      return;
    }

    const submitOrgId = organizationId;
    const submitSeq = ++submitSeqRef.current;
    const isStale = () =>
      submitSeq !== submitSeqRef.current ||
      currentOrgIdRef.current !== submitOrgId ||
      !canSubmitRef.current;

    const payload: PaymentCreate = {
      invoice_id: selectedInvoice.id,
      amount: normAmount,
      payment_date: paymentDate,
      payment_method: paymentMethod,
      transaction_reference: reference.trim() || null,
      notes: notes.trim() || null,
    };

    setSubmitting(true);
    try {
      const created = await backendApi<PaymentResponse>("/payments", {
        method: "POST",
        organizationId: submitOrgId,
        body: payload,
      });
      if (isStale()) return;
      onSaved(created);
      onOpenChange(false);
    } catch (err) {
      if (isStale()) return;
      setError(
        err instanceof ApiError
          ? err.message
          : "Unable to record payment right now. Please try again."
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
              Record Payment
            </SheetTitle>
            <SheetDescription className="mt-1 text-xs text-ink-muted">
              Payments are immutable ledger entries that immediately update the invoice
              balance.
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
                  htmlFor="pay-invoice"
                  className="block text-xs font-medium text-navy-900"
                >
                  Invoice *
                </label>
                <select
                  id="pay-invoice"
                  required
                  value={invoiceId}
                  onChange={(e) => {
                    const nextId = e.target.value;
                    setInvoiceId(nextId);
                    const inv = invoiceOptions.find((x) => x.id === nextId);
                    if (inv) {
                      setAmount(
                        calcOutstandingBalance(inv.total_amount, inv.amount_paid)
                      );
                    }
                  }}
                  disabled={submitting || Boolean(defaultInvoice)}
                  className="mt-1.5 h-10 w-full min-w-0 rounded-lg border border-ivory-300 bg-ivory-50/40 px-3 text-sm text-navy-900 focus:border-navy-900 focus:bg-white disabled:opacity-70"
                >
                  {!invoiceId && <option value="">Select an invoice...</option>}
                  {invoiceOptions.map((inv) => {
                    const bal = calcOutstandingBalance(inv.total_amount, inv.amount_paid);
                    return (
                      <option key={inv.id} value={inv.id}>
                        {inv.invoice_number} — Balance {formatMoney(bal, inv.currency)}
                      </option>
                    );
                  })}
                </select>
              </div>

              {selectedInvoice && outstanding && (
                <div className="rounded-xl border border-ivory-200 bg-ivory-50 p-3.5 text-xs space-y-1.5">
                  <div className="flex justify-between gap-2">
                    <span className="text-ink-muted">Invoice Total</span>
                    <span className="font-medium text-navy-900 tabular-nums">
                      {formatMoney(selectedInvoice.total_amount, selectedInvoice.currency)}
                    </span>
                  </div>
                  <div className="flex justify-between gap-2">
                    <span className="text-ink-muted">Already Paid</span>
                    <span className="font-medium text-navy-900 tabular-nums">
                      {formatMoney(selectedInvoice.amount_paid, selectedInvoice.currency)}
                    </span>
                  </div>
                  <div className="flex justify-between gap-2 border-t border-ivory-200 pt-1.5 font-semibold text-navy-900">
                    <span>Outstanding Balance</span>
                    <span className="tabular-nums">
                      {formatMoney(outstanding, selectedInvoice.currency)}
                    </span>
                  </div>
                </div>
              )}

              <div className="grid gap-4 sm:grid-cols-2">
                <div className="min-w-0">
                  <label
                    htmlFor="pay-amount"
                    className="block text-xs font-medium text-navy-900"
                  >
                    Amount{" "}
                    {selectedInvoice ? `(${selectedInvoice.currency}) *` : "*"}
                  </label>
                  <input
                    id="pay-amount"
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
                    htmlFor="pay-date"
                    className="block text-xs font-medium text-navy-900"
                  >
                    Payment Date *
                  </label>
                  <input
                    id="pay-date"
                    type="date"
                    required
                    value={paymentDate}
                    onChange={(e) => setPaymentDate(e.target.value)}
                    disabled={submitting}
                    className="mt-1.5 h-10 w-full min-w-0 rounded-lg border border-ivory-300 bg-ivory-50/40 px-3 text-sm text-navy-900 focus:border-navy-900 focus:bg-white"
                  />
                </div>
              </div>

              <div className="grid gap-4 sm:grid-cols-2">
                <div className="min-w-0">
                  <label
                    htmlFor="pay-method"
                    className="block text-xs font-medium text-navy-900"
                  >
                    Method *
                  </label>
                  <select
                    id="pay-method"
                    value={paymentMethod}
                    onChange={(e) => setPaymentMethod(e.target.value as PaymentMethod)}
                    disabled={submitting}
                    className="mt-1.5 h-10 w-full min-w-0 rounded-lg border border-ivory-300 bg-ivory-50/40 px-3 text-sm text-navy-900 focus:border-navy-900 focus:bg-white"
                  >
                    {PAYMENT_METHODS.map((m) => (
                      <option key={m} value={m}>
                        {PAYMENT_METHOD_LABELS[m]}
                      </option>
                    ))}
                  </select>
                </div>

                <div className="min-w-0">
                  <label
                    htmlFor="pay-ref"
                    className="block text-xs font-medium text-navy-900"
                  >
                    Reference
                  </label>
                  <input
                    id="pay-ref"
                    type="text"
                    maxLength={100}
                    value={reference}
                    onChange={(e) => setReference(e.target.value)}
                    disabled={submitting}
                    placeholder="UTR / Txn ID"
                    className="mt-1.5 h-10 w-full min-w-0 rounded-lg border border-ivory-300 bg-ivory-50/40 px-3 text-sm text-navy-900 focus:border-navy-900 focus:bg-white"
                  />
                </div>
              </div>

              <div className="min-w-0">
                <label
                  htmlFor="pay-notes"
                  className="block text-xs font-medium text-navy-900"
                >
                  Notes
                </label>
                <textarea
                  id="pay-notes"
                  rows={3}
                  value={notes}
                  onChange={(e) => setNotes(e.target.value)}
                  disabled={submitting}
                  placeholder="Optional receipt notes..."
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
                disabled={submitting || !canSubmit || !selectedInvoice}
                className="w-full sm:w-auto"
              >
                {submitting ? (
                  <>
                    <Loader2 className="h-4 w-4 animate-spin" />
                    Recording...
                  </>
                ) : (
                  "Record payment"
                )}
              </Button>
            </div>
          </form>
        </div>
      </SheetContent>
    </Sheet>
  );
}
