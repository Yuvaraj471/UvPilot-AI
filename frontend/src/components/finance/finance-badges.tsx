"use client";

import { Badge } from "@/components/ui/badge";
import type { ExpenseStatus, InvoiceStatus, PaymentMethod } from "@/types/finance";

export const INVOICE_STATUS_LABELS: Record<InvoiceStatus, string> = {
  draft: "Draft",
  sent: "Sent",
  partially_paid: "Partially Paid",
  paid: "Paid",
  cancelled: "Cancelled",
};

const INVOICE_STATUS_VARIANT: Record<
  InvoiceStatus,
  "default" | "navySoft" | "amber" | "sage" | "crimson"
> = {
  draft: "default",
  sent: "navySoft",
  partially_paid: "amber",
  paid: "sage",
  cancelled: "crimson",
};

export const EXPENSE_STATUS_LABELS: Record<ExpenseStatus, string> = {
  recorded: "Recorded",
  voided: "Voided",
};

export const PAYMENT_METHOD_LABELS: Record<PaymentMethod, string> = {
  cash: "Cash",
  bank_transfer: "Bank Transfer",
  card: "Card",
  upi: "UPI",
  other: "Other",
};

export function InvoiceStatusBadge({ status }: { status: InvoiceStatus }) {
  return (
    <Badge
      variant={INVOICE_STATUS_VARIANT[status]}
      className="text-[11px] font-medium"
    >
      {INVOICE_STATUS_LABELS[status]}
    </Badge>
  );
}

/** Derived UI indicator strictly based on due_date < today and open invoice status. */
export function DerivedOverdueBadge() {
  return (
    <Badge
      variant="orange"
      title="Derived from due date (not a stored invoice status)"
      className="text-[10px] font-medium"
    >
      Overdue
    </Badge>
  );
}

export function ExpenseStatusBadge({ status }: { status: ExpenseStatus }) {
  return (
    <Badge
      variant={status === "recorded" ? "sage" : "default"}
      className="text-[11px] font-medium"
    >
      {EXPENSE_STATUS_LABELS[status]}
    </Badge>
  );
}

export function PaymentMethodBadge({ method }: { method: PaymentMethod }) {
  return (
    <Badge variant="navySoft" className="text-[11px] font-medium">
      {PAYMENT_METHOD_LABELS[method] ?? method}
    </Badge>
  );
}
