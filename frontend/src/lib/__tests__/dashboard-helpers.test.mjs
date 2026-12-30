import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { describe, it } from "node:test";
import { fileURLToPath } from "node:url";

import { canViewPendingApprovalBadge } from "../app-shell-helpers.ts";
import {
  buildAttentionItems,
  buildQuickActions,
  isManagerRole,
} from "../dashboard-helpers.ts";
import {
  VALID_PRESETS,
  buildDateRangeSearchParams,
  getDateRangeForPreset,
  parseDateRangeFromSearchParams,
} from "../date-ranges.ts";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const SRC_ROOT = path.resolve(__dirname, "../..");

const parseAmount = (v) => {
  const n = Number.parseFloat(String(v ?? "0"));
  return Number.isFinite(n) ? n : 0;
};
const formatAmount = (v, currency) =>
  `${currency} ${parseAmount(v).toLocaleString("en-US")}`;

const sampleAnalytics = {
  organization_id: "org-1",
  start_date: "2026-12-01",
  end_date: "2026-12-30",
  financial: [
    {
      currency: "INR",
      collected_revenue: "12000.00",
      total_expenses: "4000.00",
      net_cash_flow: "8000.00",
      outstanding_balance: "3500.00",
    },
  ],
  leads: { total_leads: 10, converted_leads: 3, conversion_rate: 30 },
  projects: {
    total_projects: 4,
    active_projects: 2,
    completed_projects: 1,
    overdue_projects: 1,
  },
  tasks: {
    total_tasks: 8,
    completed_tasks: 3,
    pending_tasks: 5,
    overdue_tasks: 2,
  },
};

const sampleSummary = {
  total: 10,
  pending: 1,
  running: 0,
  awaiting_approval: 2,
  completed: 5,
  failed: 2,
  cancelled: 0,
  scheduled_retries: 0,
  retry_due: 0,
  failed_retry_eligible: 1,
  exhausted_attempts: 1,
  stale_running: 0,
  oldest_pending_at: null,
  oldest_running_at: null,
  lease_timeout_seconds: 180,
  generated_at: "2026-12-30T08:00:00Z",
};

describe("buildQuickActions RBAC & destinations", () => {
  it("shows automations and approvals quick actions only for manager+ roles", () => {
    for (const role of ["owner", "admin", "manager"]) {
      assert.equal(isManagerRole(role, false), true);
      assert.equal(canViewPendingApprovalBadge(role), true);
      const ids = buildQuickActions(isManagerRole(role, false)).map((a) => a.id);
      assert.ok(ids.includes("automations"), `missing automations for ${role}`);
      assert.ok(ids.includes("approvals"), `missing approvals for ${role}`);
    }

    assert.equal(isManagerRole("staff", false), false);
    assert.deepEqual(
      buildQuickActions(isManagerRole("staff", false)).map((a) => a.id),
      ["crm", "projects", "finance", "insights"]
    );

    assert.equal(isManagerRole("owner", true), false);
    assert.deepEqual(
      buildQuickActions(isManagerRole("owner", true)).map((a) => a.id),
      ["crm", "projects", "finance", "insights"]
    );
  });

  it("links every quick action to an existing /app route", () => {
    const valid = new Set([
      "/app/crm",
      "/app/projects",
      "/app/finance",
      "/app/insights",
      "/app/automations",
      "/app/approvals",
    ]);
    for (const action of buildQuickActions(true)) {
      assert.ok(valid.has(action.href), `unexpected href: ${action.href}`);
    }
  });
});

describe("buildAttentionItems data correctness & RBAC", () => {
  it("surfaces real actionable items for owner/admin/manager", () => {
    const items = buildAttentionItems({
      analytics: sampleAnalytics,
      selectedMetric: sampleAnalytics.financial[0],
      pendingApprovalsCount: 2,
      executionSummary: sampleSummary,
      canViewApprovals: true,
      parseAmount,
      formatAmount,
    });

    assert.deepEqual(
      items.map((i) => i.id),
      [
        "pending_approvals",
        "overdue_tasks",
        "overdue_projects",
        "outstanding_invoices",
        "failed_executions",
      ]
    );
    assert.equal(items[0].href, "/app/approvals");
    assert.equal(items[3].href, "/app/finance");
    assert.equal(items[3].value, "INR 3,500");
  });

  it("hides pending approvals and failed execution alerts from staff and while loadingRole", () => {
    const staffItems = buildAttentionItems({
      analytics: sampleAnalytics,
      selectedMetric: sampleAnalytics.financial[0],
      pendingApprovalsCount: 2,
      executionSummary: sampleSummary,
      canViewApprovals: false,
      parseAmount,
      formatAmount,
    });
    assert.deepEqual(
      staffItems.map((i) => i.id),
      ["overdue_tasks", "overdue_projects", "outstanding_invoices"]
    );
  });

  it("skips missing/failed inputs cleanly instead of fabricating zeros", () => {
    const partial = buildAttentionItems({
      analytics: null,
      selectedMetric: null,
      pendingApprovalsCount: null,
      executionSummary: null,
      canViewApprovals: true,
      parseAmount,
      formatAmount,
    });
    assert.deepEqual(partial, []);
  });

  it("returns empty array when loaded counts are genuinely zero", () => {
    const zeroAnalytics = {
      ...sampleAnalytics,
      projects: { ...sampleAnalytics.projects, overdue_projects: 0 },
      tasks: { ...sampleAnalytics.tasks, overdue_tasks: 0 },
      financial: [{ ...sampleAnalytics.financial[0], outstanding_balance: "0.00" }],
    };
    const zeroSummary = {
      ...sampleSummary,
      awaiting_approval: 0,
      failed_retry_eligible: 0,
    };

    const items = buildAttentionItems({
      analytics: zeroAnalytics,
      selectedMetric: zeroAnalytics.financial[0],
      pendingApprovalsCount: 0,
      executionSummary: zeroSummary,
      canViewApprovals: true,
      parseAmount,
      formatAmount,
    });
    assert.deepEqual(items, []);
  });
});

describe("Date range presets & URL synchronization", () => {
  it("keeps all four presets with exact calculated ranges including Indian FY", () => {
    assert.deepEqual(
      [...VALID_PRESETS],
      ["this_month", "last_30_days", "last_90_days", "current_fy"]
    );

    const dec = new Date(2026, 11, 30);
    assert.deepEqual(getDateRangeForPreset("this_month", dec), {
      startDate: "2026-12-01",
      endDate: "2026-12-30",
    });
    assert.deepEqual(getDateRangeForPreset("last_30_days", dec), {
      startDate: "2026-12-01",
      endDate: "2026-12-30",
    });
    assert.deepEqual(getDateRangeForPreset("last_90_days", dec), {
      startDate: "2026-10-02",
      endDate: "2026-12-30",
    });
    assert.deepEqual(getDateRangeForPreset("current_fy", dec), {
      startDate: "2026-04-01",
      endDate: "2026-12-30",
    });

    const feb = new Date(2026, 1, 15);
    assert.deepEqual(getDateRangeForPreset("current_fy", feb), {
      startDate: "2025-04-01",
      endDate: "2026-02-15",
    });
  });

  it("round-trips preset and custom ranges in URL params while preserving unrelated params", () => {
    const dec = new Date(2026, 11, 30);
    const current = new URLSearchParams("tab=insights&start_date=2026-01-01&end_date=2026-01-31");

    const presetQuery = buildDateRangeSearchParams(current, {
      preset: "current_fy",
      range: getDateRangeForPreset("current_fy", dec),
    });
    const parsedPreset = parseDateRangeFromSearchParams(
      new URLSearchParams(presetQuery),
      dec
    );
    assert.equal(parsedPreset.preset, "current_fy");
    assert.equal(parsedPreset.range.startDate, "2026-04-01");
    assert.equal(new URLSearchParams(presetQuery).get("tab"), "insights");
    assert.equal(new URLSearchParams(presetQuery).get("start_date"), null);

    const customQuery = buildDateRangeSearchParams(new URLSearchParams(presetQuery), {
      preset: "custom",
      range: { startDate: "2026-07-01", endDate: "2026-07-15" },
    });
    const parsedCustom = parseDateRangeFromSearchParams(
      new URLSearchParams(customQuery),
      dec
    );
    assert.equal(parsedCustom.preset, "custom");
    assert.deepEqual(parsedCustom.range, {
      startDate: "2026-07-01",
      endDate: "2026-07-15",
    });
    assert.equal(new URLSearchParams(customQuery).get("preset"), null);

    // Invalid/reversed range falls back safely to last_30_days
    const fallback = parseDateRangeFromSearchParams(
      new URLSearchParams("start_date=2026-12-31&end_date=2026-01-01"),
      dec
    );
    assert.equal(fallback.preset, "last_30_days");
  });

  it("renders mobile date presets in a non-clipping 2-column grid with >=44px touch targets", () => {
    const toolbar = fs.readFileSync(
      path.join(SRC_ROOT, "components/dashboard/date-range-toolbar.tsx"),
      "utf8"
    );
    assert.match(toolbar, /grid grid-cols-2 gap-1\.5 sm:flex sm:flex-wrap sm:items-center/);
    assert.match(toolbar, /min-h-\[44px\]/);
    assert.doesNotMatch(toolbar, /no-scrollbar/);
  });
});
