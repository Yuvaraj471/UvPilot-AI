/**
 * Exact TypeScript mirrors of FastAPI Finance Pydantic schemas.
 * Source of truth:
 *   - E:\UvPilot-AI\app\schemas\invoice.py
 *   - E:\UvPilot-AI\app\schemas\expense.py
 *   - E:\UvPilot-AI\app\schemas\payment.py
 */

export type InvoiceStatus =
  | "draft"
  | "sent"
  | "partially_paid"
  | "paid"
  | "cancelled";

export type ExpenseStatus = "recorded" | "voided";

export type PaymentMethod =
  | "cash"
  | "bank_transfer"
  | "card"
  | "upi"
  | "other";

export const INVOICE_STATUSES: readonly InvoiceStatus[] = [
  "draft",
  "sent",
  "partially_paid",
  "paid",
  "cancelled",
];

export const EXPENSE_STATUSES: readonly ExpenseStatus[] = [
  "recorded",
  "voided",
];

export const PAYMENT_METHODS: readonly PaymentMethod[] = [
  "cash",
  "bank_transfer",
  "card",
  "upi",
  "other",
];

export const COMMON_CURRENCIES: readonly string[] = [
  "INR",
  "USD",
  "EUR",
  "GBP",
  "AED",
  "SGD",
];

/** Decimal serialized by FastAPI/Pydantic v2 as string (or number). */
export type DecimalString = string;

export interface InvoiceItemCreate {
  description: string;
  quantity: DecimalString; // > 0, up to 3 decimal places
  unit_price: DecimalString; // >= 0, up to 2 decimal places
}

export interface InvoiceItemResponse {
  id: string;
  invoice_id: string;
  description: string;
  quantity: DecimalString;
  unit_price: DecimalString;
  line_total: DecimalString;
}

export interface InvoiceCreate {
  client_id: string;
  issue_date: string; // YYYY-MM-DD
  due_date: string; // YYYY-MM-DD
  tax_amount: DecimalString; // >= 0, up to 2 decimal places
  currency: string; // 3 chars, uppercased
  notes?: string | null;
  items: InvoiceItemCreate[];
}

export interface InvoiceUpdate {
  client_id?: string;
  issue_date?: string;
  due_date?: string;
  tax_amount?: DecimalString;
  currency?: string;
  notes?: string | null;
  items?: InvoiceItemCreate[];
}

export interface InvoiceResponse {
  id: string;
  organization_id: string;
  client_id: string;
  invoice_number: string;
  issue_date: string;
  due_date: string;
  subtotal: DecimalString;
  tax_amount: DecimalString;
  total_amount: DecimalString;
  amount_paid: DecimalString;
  currency: string;
  status: InvoiceStatus;
  notes: string | null;
  created_by: string;
  created_at: string;
  updated_at: string;
  items: InvoiceItemResponse[];
}

export interface InvoiceListResponse {
  items: InvoiceResponse[];
  total: number;
  skip: number;
  limit: number;
}

export interface ExpenseCreate {
  title: string;
  description?: string | null;
  category: string;
  amount: DecimalString; // > 0, up to 2 decimal places
  currency: string; // 3 chars, uppercased
  expense_date: string; // YYYY-MM-DD
  project_id?: string | null;
}

export interface ExpenseUpdate {
  title?: string;
  description?: string | null;
  category?: string;
  amount?: DecimalString;
  currency?: string;
  expense_date?: string;
  project_id?: string | null; // Explicit null unlinks project
}

export interface ExpenseResponse {
  id: string;
  organization_id: string;
  project_id: string | null;
  title: string;
  description: string | null;
  category: string;
  amount: DecimalString;
  currency: string;
  expense_date: string;
  status: ExpenseStatus;
  created_by: string;
  created_at: string;
  updated_at: string;
}

export interface ExpenseListResponse {
  items: ExpenseResponse[];
  total: number;
  skip: number;
  limit: number;
}

export interface PaymentCreate {
  invoice_id: string;
  amount: DecimalString; // > 0, up to 2 decimal places
  payment_date: string; // YYYY-MM-DD
  payment_method: PaymentMethod;
  transaction_reference?: string | null;
  notes?: string | null;
}

export interface PaymentResponse {
  id: string;
  invoice_id: string;
  amount: DecimalString;
  payment_date: string;
  payment_method: PaymentMethod;
  transaction_reference: string | null;
  notes: string | null;
  created_by: string;
  created_at: string;
}

export interface PaymentListResponse {
  items: PaymentResponse[];
  total: number;
  skip: number;
  limit: number;
}
