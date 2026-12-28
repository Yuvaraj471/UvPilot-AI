"use client";

import Link from "next/link";
import { PaymentMethodBadge } from "@/components/finance/finance-badges";
import { Button } from "@/components/ui/button";
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetTitle,
} from "@/components/ui/sheet";
import { formatMoney } from "@/lib/currency";
import { formatDateTime, formatShortDate } from "@/lib/date-ranges";
import type { PaymentResponse } from "@/types/finance";

interface PaymentDetailSheetProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  payment: PaymentResponse | null;
  invoiceNumber?: string;
  invoiceCurrency?: string | null;
}

export function PaymentDetailSheet({
  open,
  onOpenChange,
  payment,
  invoiceNumber,
  invoiceCurrency = null,
}: PaymentDetailSheetProps) {
  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      <SheetContent className="h-dvh max-w-[440px] bg-white p-0">
        <div className="flex h-full min-h-0 flex-col">
          <div className="border-b border-ivory-200 px-4 py-4 pr-16 sm:px-6 sm:py-5">
            <SheetTitle className="font-sans text-lg font-semibold text-navy-900">
              Payment Details
            </SheetTitle>
            <SheetDescription className="mt-1 text-xs text-ink-muted">
              Payments are immutable ledger entries and cannot be edited, deleted, or
              refunded.
            </SheetDescription>
          </div>

          {payment && (
            <>
              <div className="flex-1 space-y-5 overflow-y-auto px-4 py-4 sm:px-6 sm:py-5">
                <div>
                  <p className="text-xs text-ink-muted">Amount Received</p>
                  <p className="mt-1 text-2xl font-semibold text-navy-900 tabular-nums">
                    {invoiceCurrency
                      ? formatMoney(payment.amount, invoiceCurrency)
                      : String(payment.amount)}
                  </p>
                  <div className="mt-2">
                    <PaymentMethodBadge method={payment.payment_method} />
                  </div>
                </div>

                <dl className="grid gap-4 border-t border-ivory-200 pt-4 text-sm sm:grid-cols-2">
                  <div className="min-w-0 sm:col-span-2">
                    <dt className="text-xs text-ink-muted">Invoice</dt>
                    <dd className="mt-0.5 break-words font-medium text-navy-900">
                      <Link
                        href={`/app/finance/invoices/${payment.invoice_id}`}
                        onClick={() => onOpenChange(false)}
                        className="hover:underline"
                      >
                        {invoiceNumber ?? "View invoice"}
                      </Link>
                    </dd>
                  </div>
                  <div className="min-w-0">
                    <dt className="text-xs text-ink-muted">Payment Date</dt>
                    <dd className="mt-0.5 font-medium text-navy-900">
                      {formatShortDate(payment.payment_date)}
                    </dd>
                  </div>
                  <div className="min-w-0">
                    <dt className="text-xs text-ink-muted">Reference</dt>
                    <dd className="mt-0.5 [overflow-wrap:anywhere] font-medium text-navy-900">
                      {payment.transaction_reference || "-"}
                    </dd>
                  </div>
                </dl>

                <div className="border-t border-ivory-200 pt-4">
                  <p className="text-xs font-semibold text-navy-900">Notes</p>
                  <p className="mt-1.5 whitespace-pre-wrap [overflow-wrap:anywhere] text-sm leading-relaxed text-ink-secondary">
                    {payment.notes || "No notes recorded."}
                  </p>
                </div>

                <dl className="space-y-2 border-t border-ivory-200 pt-4 text-xs">
                  <div className="flex flex-col gap-0.5 sm:flex-row sm:justify-between">
                    <dt className="text-ink-muted">Recorded On</dt>
                    <dd className="font-medium text-navy-900">
                      {formatDateTime(payment.created_at)}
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
            </>
          )}
        </div>
      </SheetContent>
    </Sheet>
  );
}
