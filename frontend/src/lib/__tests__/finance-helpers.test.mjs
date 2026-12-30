import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { describe, it } from "node:test";
import { fileURLToPath } from "node:url";

import {
  buildExpenseListParams,
  buildFinancialChartAriaSummary,
  buildInvoiceListParams,
  buildPaymentListParams,
  deriveInvoiceRemainingBalance,
  formatCentsString,
  getFinancePermissions,
  getInvoiceStatusLabel,
  getPaymentMethodLabel,
  getTotalPages,
  isInvoiceEditable,
  isInvoicePayable,
  parseExpenseStatus,
  parseFinancePage,
  parseFinanceTab,
  parseFinanceUuid,
  parseInvoiceStatus,
  parsePaymentMethod,
  parseStrictCents,
  summarizePageAmountsByCurrency,
} from "../finance-helpers.ts";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const SRC_ROOT = path.resolve(__dirname, "../..");

function readSrc(relPath) {
  return fs.readFileSync(path.join(SRC_ROOT, relPath), "utf8");
}

describe("Finance URL param parsing", () => {
  it("parses valid tabs, statuses, methods, UUIDs, and page numbers safely", () => {
    assert.equal(parseFinanceTab("invoices"), "invoices");
    assert.equal(parseFinanceTab("expenses"), "expenses");
    assert.equal(parseFinanceTab("payments"), "payments");
    assert.equal(parseFinanceTab("unknown"), "invoices");
    assert.equal(parseFinanceTab(null), "invoices");

    assert.equal(parseInvoiceStatus("draft"), "draft");
    assert.equal(parseInvoiceStatus("partially_paid"), "partially_paid");
    assert.equal(parseInvoiceStatus("overdue"), "");
    assert.equal(parseInvoiceStatus("voided"), "");

    assert.equal(parseExpenseStatus("recorded"), "recorded");
    assert.equal(parseExpenseStatus("voided"), "voided");
    assert.equal(parseExpenseStatus("paid"), "");

    assert.equal(parsePaymentMethod("upi"), "upi");
    assert.equal(parsePaymentMethod("bank_transfer"), "bank_transfer");
    assert.equal(parsePaymentMethod("crypto"), "");

    const uuid = "aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee";
    assert.equal(parseFinanceUuid(uuid), uuid);
    assert.equal(parseFinanceUuid("not-a-uuid"), "");
    assert.equal(parseFinanceUuid(undefined), "");

    assert.equal(parseFinancePage("3"), 3);
    assert.equal(parseFinancePage("0"), 1);
    assert.equal(parseFinancePage("-5"), 1);
    assert.equal(parseFinancePage("abc"), 1);
  });
});

describe("Finance list query param builders", () => {
  it("builds exact invoice, expense, and payment query params matching FastAPI limits", () => {
    const uuid = "11111111-2222-3333-4444-555555555555";
    assert.equal(
      buildInvoiceListParams({
        page: 2,
        pageSize: 20,
        search: "  INV-2026  ",
        status: "sent",
        clientId: uuid,
      }),
      `skip=20&limit=20&search=INV-2026&status=sent&client_id=${uuid}`
    );
    const longInvoiceSearch = new URLSearchParams(
      buildInvoiceListParams({
        page: 0,
        pageSize: 20,
        search: "I".repeat(90),
        clientId: "invalid-id",
      })
    );
    assert.equal(longInvoiceSearch.get("skip"), "0");
    assert.equal(longInvoiceSearch.get("search")?.length, 50);
    assert.equal(longInvoiceSearch.get("client_id"), null);

    assert.equal(
      buildExpenseListParams({
        page: 1,
        pageSize: 20,
        search: "  travel ",
        category: " Operations ",
        status: "recorded",
      }),
      "skip=0&limit=20&search=travel&category=Operations&status=recorded"
    );

    assert.equal(
      buildPaymentListParams({
        page: 3,
        pageSize: 10,
        invoiceId: uuid,
        method: "bank_transfer",
      }),
      `skip=20&limit=10&invoice_id=${uuid}&payment_method=bank_transfer`
    );
    assert.equal(
      buildPaymentListParams({ page: 1, pageSize: 20, invoiceId: "bad" }),
      "skip=0&limit=20"
    );
  });
});

describe("Finance RBAC and lifecycle helpers", () => {
  it("fails closed when roleReady is false and matches backend write roles", () => {
    for (const role of ["owner", "admin", "manager"]) {
      assert.deepEqual(getFinancePermissions(role, true), {
        canModify: true,
        canVoidExpense: true,
        canIssueInvoice: true,
        canRecordPayment: true,
      });
    }
    assert.deepEqual(getFinancePermissions("staff", true), {
      canModify: false,
      canVoidExpense: false,
      canIssueInvoice: false,
      canRecordPayment: false,
    });
    assert.deepEqual(getFinancePermissions("owner", false), {
      canModify: false,
      canVoidExpense: false,
      canIssueInvoice: false,
      canRecordPayment: false,
    });

    assert.equal(isInvoiceEditable("draft"), true);
    assert.equal(isInvoiceEditable("sent"), false);
    assert.equal(isInvoicePayable("sent"), true);
    assert.equal(isInvoicePayable("partially_paid"), true);
    assert.equal(isInvoicePayable("draft"), false);
    assert.equal(isInvoicePayable("paid"), false);
    assert.equal(isInvoicePayable("cancelled"), false);

    assert.equal(getInvoiceStatusLabel("partially_paid"), "Partially Paid");
    assert.equal(getPaymentMethodLabel("upi"), "UPI");
    assert.equal(getTotalPages(0, 20), 1);
    assert.equal(getTotalPages(41, 20), 3);
  });
});

describe("Exact decimal parsing and invoice balance derivation", () => {
  it("parses exact cents without float drift and rejects invalid inputs", () => {
    assert.equal(parseStrictCents("1250.50"), BigInt(125050));
    assert.equal(parseStrictCents("0.1"), BigInt(10));
    assert.equal(parseStrictCents("99"), BigInt(9900));
    assert.equal(parseStrictCents("10.123"), null);
    assert.equal(parseStrictCents("-5.00"), null);
    assert.equal(parseStrictCents("abc"), null);
    assert.equal(parseStrictCents(""), null);
    assert.equal(parseStrictCents(null), null);
    assert.equal(formatCentsString(BigInt(12505)), "125.05");
    assert.equal(formatCentsString(BigInt(-50)), "-0.50");
  });

  it("derives remaining balance strictly and flags overpaid or invalid values", () => {
    assert.deepEqual(deriveInvoiceRemainingBalance("1000.00", "250.10"), {
      remaining: "749.90",
      rawDifference: "749.90",
      isOverpaid: false,
      isSettled: false,
    });
    assert.deepEqual(deriveInvoiceRemainingBalance("500.00", "500.00"), {
      remaining: "0.00",
      rawDifference: "0.00",
      isOverpaid: false,
      isSettled: true,
    });
    assert.deepEqual(deriveInvoiceRemainingBalance("500.00", "525.00"), {
      remaining: "0.00",
      rawDifference: "-25.00",
      isOverpaid: true,
      isSettled: true,
    });
    assert.equal(deriveInvoiceRemainingBalance("bad", "10.00"), null);
    assert.equal(deriveInvoiceRemainingBalance("100.00", null), null);
  });
});

describe("Multi-currency current-page summary", () => {
  it("groups amounts per ISO currency without converting or mixing currencies", () => {
    const single = summarizePageAmountsByCurrency([
      { currency: "inr", amount: "1000.10" },
      { currency: "INR", amount: "200.20" },
    ]);
    assert.equal(single.singleCurrency, "INR");
    assert.deepEqual(single.entries, [
      { currency: "INR", amount: "1200.30", count: 2 },
    ]);
    assert.equal(single.hasUnresolvedCurrency, false);

    const mixed = summarizePageAmountsByCurrency([
      { currency: "INR", amount: "1000.00" },
      { currency: "USD", amount: "50.00" },
      { currency: null, amount: "25.00" },
      { currency: "USD", amount: "invalid" },
    ]);
    assert.equal(mixed.singleCurrency, null);
    assert.equal(mixed.hasUnresolvedCurrency, true);
    assert.equal(mixed.unresolvedCount, 1);
    assert.equal(mixed.invalidAmountCount, 1);
    assert.deepEqual(mixed.entries, [
      { currency: "INR", amount: "1000.00", count: 1 },
      { currency: "USD", amount: "50.00", count: 1 },
    ]);
  });
});

describe("Analytics accessibility and contract checks", () => {
  it("builds a readable screen-reader summary for the financial chart", () => {
    const summary = buildFinancialChartAriaSummary(
      {
        currency: "inr",
        invoiced_revenue: "100000.00",
        collected_revenue: "75000.00",
        total_expenses: "25000.00",
        outstanding_balance: "25000.00",
        net_cash_flow: "50000.00",
      },
      (v, c) => `${c} ${v}`
    );
    assert.match(summary, /INR/);
    assert.match(summary, /no currency conversion/i);
    assert.match(summary, /Invoiced revenue INR 100000\.00/);
    assert.match(summary, /Net cash flow INR 50000\.00/);
  });

  it("preserves honest backend capability disclosures and AiUsageCard integration", () => {
    const detailPage = readSrc(
      "app/app/finance/invoices/[invoiceId]/page.tsx"
    );
    assert.match(detailPage, /PDF export, email delivery/i);
    assert.match(detailPage, /without sending an email/i);
    assert.doesNotMatch(detailPage, /Download PDF|Export PDF/i);

    const insightsWorkspace = readSrc(
      "components/insights/insights-workspace.tsx"
    );
    assert.match(insightsWorkspace, /AiUsageCard/);
    assert.match(insightsWorkspace, /Backend-reported analytics/i);
  });
});
