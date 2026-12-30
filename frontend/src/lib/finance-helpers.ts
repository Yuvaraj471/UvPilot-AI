import type { MemberRole } from "../types/api";
import type {
  ExpenseStatus,
  InvoiceStatus,
  PaymentMethod,
} from "../types/finance";

export type FinanceTab = "invoices" | "expenses" | "payments";

const ALL_INVOICE_STATUSES: readonly InvoiceStatus[] = [
  "draft",
  "sent",
  "partially_paid",
  "paid",
  "cancelled",
];

const ALL_EXPENSE_STATUSES: readonly ExpenseStatus[] = ["recorded", "voided"];

const ALL_PAYMENT_METHODS: readonly PaymentMethod[] = [
  "cash",
  "bank_transfer",
  "card",
  "upi",
  "other",
];

const UUID_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const ZERO = BigInt(0);
const HUNDRED = BigInt(100);

export function parseFinanceTab(raw: string | null | undefined): FinanceTab {
  if (raw === "expenses") return "expenses";
  if (raw === "payments") return "payments";
  return "invoices";
}

export function parseInvoiceStatus(
  raw: string | null | undefined
): InvoiceStatus | "" {
  if (raw && (ALL_INVOICE_STATUSES as readonly string[]).includes(raw)) {
    return raw as InvoiceStatus;
  }
  return "";
}

export function parseExpenseStatus(
  raw: string | null | undefined
): ExpenseStatus | "" {
  if (raw && (ALL_EXPENSE_STATUSES as readonly string[]).includes(raw)) {
    return raw as ExpenseStatus;
  }
  return "";
}

export function parsePaymentMethod(
  raw: string | null | undefined
): PaymentMethod | "" {
  if (raw && (ALL_PAYMENT_METHODS as readonly string[]).includes(raw)) {
    return raw as PaymentMethod;
  }
  return "";
}

export function parseFinanceUuid(raw: string | null | undefined): string {
  return raw && UUID_PATTERN.test(raw) ? raw : "";
}

export function parseFinancePage(raw: string | null | undefined): number {
  const n = Number.parseInt(raw ?? "1", 10);
  return Number.isFinite(n) && n >= 1 ? n : 1;
}

export interface InvoiceListQueryInput {
  page: number;
  pageSize: number;
  search?: string | null;
  status?: InvoiceStatus | "" | null;
  clientId?: string | null;
}

export function buildInvoiceListParams({
  page,
  pageSize,
  search,
  status,
  clientId,
}: InvoiceListQueryInput): string {
  const safePage = Number.isFinite(page) && page >= 1 ? Math.floor(page) : 1;
  const safeSize =
    Number.isFinite(pageSize) && pageSize >= 1 ? Math.floor(pageSize) : 20;
  const params = new URLSearchParams({
    skip: String((safePage - 1) * safeSize),
    limit: String(safeSize),
  });
  const trimmed = search?.trim();
  if (trimmed) params.set("search", trimmed.slice(0, 50));
  if (status && (ALL_INVOICE_STATUSES as readonly string[]).includes(status)) {
    params.set("status", status);
  }
  if (clientId && UUID_PATTERN.test(clientId)) {
    params.set("client_id", clientId);
  }
  return params.toString();
}

export interface ExpenseListQueryInput {
  page: number;
  pageSize: number;
  search?: string | null;
  category?: string | null;
  status?: ExpenseStatus | "" | null;
}

export function buildExpenseListParams({
  page,
  pageSize,
  search,
  category,
  status,
}: ExpenseListQueryInput): string {
  const safePage = Number.isFinite(page) && page >= 1 ? Math.floor(page) : 1;
  const safeSize =
    Number.isFinite(pageSize) && pageSize >= 1 ? Math.floor(pageSize) : 20;
  const params = new URLSearchParams({
    skip: String((safePage - 1) * safeSize),
    limit: String(safeSize),
  });
  const trimmedSearch = search?.trim();
  if (trimmedSearch) params.set("search", trimmedSearch.slice(0, 50));
  const trimmedCategory = category?.trim();
  if (trimmedCategory) params.set("category", trimmedCategory.slice(0, 50));
  if (status && (ALL_EXPENSE_STATUSES as readonly string[]).includes(status)) {
    params.set("status", status);
  }
  return params.toString();
}

export interface PaymentListQueryInput {
  page: number;
  pageSize: number;
  invoiceId?: string | null;
  method?: PaymentMethod | "" | null;
}

export function buildPaymentListParams({
  page,
  pageSize,
  invoiceId,
  method,
}: PaymentListQueryInput): string {
  const safePage = Number.isFinite(page) && page >= 1 ? Math.floor(page) : 1;
  const safeSize =
    Number.isFinite(pageSize) && pageSize >= 1 ? Math.floor(pageSize) : 20;
  const params = new URLSearchParams({
    skip: String((safePage - 1) * safeSize),
    limit: String(safeSize),
  });
  if (invoiceId && UUID_PATTERN.test(invoiceId)) {
    params.set("invoice_id", invoiceId);
  }
  if (method && (ALL_PAYMENT_METHODS as readonly string[]).includes(method)) {
    params.set("payment_method", method);
  }
  return params.toString();
}

export interface FinancePermissions {
  canModify: boolean;
  canVoidExpense: boolean;
  canIssueInvoice: boolean;
  canRecordPayment: boolean;
}

/**
 * Organization-scoped finance action permissions matching backend `require_roles`.
 * Fails closed whenever `roleReady` is false.
 */
export function getFinancePermissions(
  role: MemberRole | null | undefined,
  roleReady: boolean
): FinancePermissions {
  if (!roleReady) {
    return {
      canModify: false,
      canVoidExpense: false,
      canIssueInvoice: false,
      canRecordPayment: false,
    };
  }
  const canWrite = role === "owner" || role === "admin" || role === "manager";
  return {
    canModify: canWrite,
    canVoidExpense: canWrite,
    canIssueInvoice: canWrite,
    canRecordPayment: canWrite,
  };
}

/** Parse a non-negative money value (up to 2 decimal places) into exact BigInt cents. */
export function parseStrictCents(
  raw: string | number | null | undefined
): bigint | null {
  if (raw === null || raw === undefined) return null;
  const str = typeof raw === "number" ? String(raw) : raw.trim();
  if (!str) return null;
  const match = /^(\d+)(?:\.(\d{1,2}))?$/.exec(str);
  if (!match) return null;
  const intPart = match[1].replace(/^0+(?=\d)/, "");
  const fracRaw = match[2] ?? "";
  if (intPart.length + fracRaw.length > 12) return null;
  return BigInt(`${intPart}${fracRaw.padEnd(2, "0")}`);
}

export function formatCentsString(cents: bigint): string {
  const negative = cents < ZERO;
  const abs = negative ? -cents : cents;
  const intPart = abs / HUNDRED;
  const fracPart = abs % HUNDRED;
  return `${negative ? "-" : ""}${intPart.toString()}.${fracPart.toString().padStart(2, "0")}`;
}

export interface DerivedInvoiceBalance {
  remaining: string;
  rawDifference: string;
  isOverpaid: boolean;
  isSettled: boolean;
}

/**
 * Strictly derive remaining balance (`total_amount - amount_paid`) from exact decimals.
 * Returns null if either value is missing or invalid so callers never misreport corrupt data as 0.00.
 */
export function deriveInvoiceRemainingBalance(
  totalRaw: string | number | null | undefined,
  paidRaw: string | number | null | undefined
): DerivedInvoiceBalance | null {
  const total = parseStrictCents(totalRaw);
  const paid = parseStrictCents(paidRaw);
  if (total === null || paid === null) return null;
  const diff = total - paid;
  const isOverpaid = diff < ZERO;
  return {
    remaining: formatCentsString(isOverpaid ? ZERO : diff),
    rawDifference: formatCentsString(diff),
    isOverpaid,
    isSettled: diff <= ZERO,
  };
}

export interface CurrencyTotalEntry {
  currency: string;
  amount: string;
  count: number;
}

export interface PageCurrencySummary {
  entries: CurrencyTotalEntry[];
  singleCurrency: string | null;
  hasUnresolvedCurrency: boolean;
  unresolvedCount: number;
  invalidAmountCount: number;
}

/**
 * Aggregate amounts strictly within the currently loaded page, grouped by original ISO currency.
 * Never converts or combines different currencies.
 */
export function summarizePageAmountsByCurrency(
  rows: ReadonlyArray<{
    currency: string | null | undefined;
    amount: string | number | null | undefined;
  }>
): PageCurrencySummary {
  const buckets = new Map<string, { cents: bigint; count: number }>();
  let unresolvedCount = 0;
  let invalidAmountCount = 0;

  for (const row of rows) {
    const code = row.currency?.trim().toUpperCase() ?? "";
    if (!/^[A-Z]{3}$/.test(code)) {
      unresolvedCount += 1;
      continue;
    }
    const cents = parseStrictCents(row.amount);
    if (cents === null) {
      invalidAmountCount += 1;
      continue;
    }
    const existing = buckets.get(code);
    if (existing) {
      existing.cents += cents;
      existing.count += 1;
    } else {
      buckets.set(code, { cents, count: 1 });
    }
  }

  const entries = Array.from(buckets.entries())
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([currency, bucket]) => ({
      currency,
      amount: formatCentsString(bucket.cents),
      count: bucket.count,
    }));

  return {
    entries,
    singleCurrency:
      entries.length === 1 && unresolvedCount === 0
        ? entries[0].currency
        : null,
    hasUnresolvedCurrency: unresolvedCount > 0,
    unresolvedCount,
    invalidAmountCount,
  };
}

export function getInvoiceStatusLabel(status: InvoiceStatus): string {
  switch (status) {
    case "draft":
      return "Draft";
    case "sent":
      return "Sent";
    case "partially_paid":
      return "Partially Paid";
    case "paid":
      return "Paid";
    case "cancelled":
      return "Cancelled";
  }
}

export function getPaymentMethodLabel(method: PaymentMethod): string {
  switch (method) {
    case "cash":
      return "Cash";
    case "bank_transfer":
      return "Bank Transfer";
    case "card":
      return "Card";
    case "upi":
      return "UPI";
    case "other":
      return "Other";
  }
}

export function isInvoiceEditable(status: InvoiceStatus): boolean {
  return status === "draft";
}

export function isInvoicePayable(status: InvoiceStatus): boolean {
  return status === "sent" || status === "partially_paid";
}

export function getTotalPages(total: number, pageSize: number): number {
  if (!Number.isFinite(total) || total <= 0) return 1;
  if (!Number.isFinite(pageSize) || pageSize <= 0) return 1;
  return Math.max(1, Math.ceil(total / pageSize));
}

export interface AccessibleChartMetricInput {
  currency: string;
  invoiced_revenue: string | number;
  collected_revenue: string | number;
  total_expenses: string | number;
  outstanding_balance: string | number;
  net_cash_flow: string | number;
}

/**
 * Produce a concise plain-text summary for screen readers describing the active currency chart.
 */
export function buildFinancialChartAriaSummary(
  metric: AccessibleChartMetricInput,
  formatAmount: (value: string | number, currency: string) => string
): string {
  const code = metric.currency.trim().toUpperCase();
  return [
    `Financial summary chart in ${code} (no currency conversion).`,
    `Invoiced revenue ${formatAmount(metric.invoiced_revenue, code)}.`,
    `Collected revenue ${formatAmount(metric.collected_revenue, code)}.`,
    `Expenses ${formatAmount(metric.total_expenses, code)}.`,
    `Period invoice outstanding ${formatAmount(metric.outstanding_balance, code)}.`,
    `Net cash flow ${formatAmount(metric.net_cash_flow, code)}.`,
  ].join(" ");
}
