import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { describe, it } from "node:test";
import { fileURLToPath } from "node:url";

import {
  canViewPendingApprovalBadge,
  formatBadgeCount,
  resolveAppRouteMeta,
  shouldRefreshApprovalBadge,
} from "../app-shell-helpers.ts";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const SRC_ROOT = path.resolve(__dirname, "../..");

function readSrc(relPath) {
  return fs.readFileSync(path.join(SRC_ROOT, relPath), "utf8");
}

describe("resolveAppRouteMeta", () => {
  it("maps core workspace routes to expected titles and breadcrumbs", () => {
    assert.deepEqual(resolveAppRouteMeta("/app"), {
      title: "Overview",
      breadcrumbs: [{ label: "Workspace" }, { label: "Overview" }],
    });

    assert.deepEqual(resolveAppRouteMeta("/app/crm/"), {
      title: "Clients & Leads",
      breadcrumbs: [
        { label: "Workspace", href: "/app" },
        { label: "Clients & Leads" },
      ],
    });

    assert.deepEqual(resolveAppRouteMeta("/app/approvals?tab=history"), {
      title: "Approvals",
      breadcrumbs: [
        { label: "Workspace", href: "/app" },
        { label: "Approvals" },
      ],
    });

    assert.deepEqual(resolveAppRouteMeta("/app/settings/team"), {
      title: "Team & Organization",
      breadcrumbs: [
        { label: "Workspace", href: "/app" },
        { label: "Team & Organization" },
      ],
    });
  });

  it("maps dynamic detail routes cleanly without leaking raw UUIDs", () => {
    const id = "11111111-2222-3333-4444-555555555555";
    assert.equal(resolveAppRouteMeta(`/app/crm/leads/${id}`).title, "Lead Detail");
    assert.equal(resolveAppRouteMeta(`/app/crm/clients/${id}`).title, "Client Detail");
    assert.equal(resolveAppRouteMeta(`/app/projects/${id}`).title, "Project Detail");
    assert.equal(
      resolveAppRouteMeta(`/app/finance/invoices/${id}`).title,
      "Invoice Detail"
    );
    assert.equal(
      resolveAppRouteMeta(`/app/automations/${id}`).title,
      "Workflow Detail"
    );
    assert.equal(
      resolveAppRouteMeta(`/app/automations/executions/${id}`).title,
      "Execution Detail"
    );
    assert.equal(resolveAppRouteMeta(`/app/unknown/${id}`).title, "Detail");
  });
});

describe("pending approval badge RBAC & formatting", () => {
  it("restricts approval badge visibility strictly to owner, admin, and manager", () => {
    assert.equal(canViewPendingApprovalBadge("owner"), true);
    assert.equal(canViewPendingApprovalBadge("admin"), true);
    assert.equal(canViewPendingApprovalBadge("manager"), true);
    assert.equal(canViewPendingApprovalBadge("staff"), false);
    assert.equal(canViewPendingApprovalBadge(null), false);
    assert.equal(canViewPendingApprovalBadge(undefined), false);
  });

  it("formats badge counts safely without fabricating values", () => {
    assert.equal(formatBadgeCount(0), null);
    assert.equal(formatBadgeCount(-3), null);
    assert.equal(formatBadgeCount(Number.NaN), null);
    assert.equal(formatBadgeCount(null), null);
    assert.equal(formatBadgeCount(undefined), null);
    assert.equal(formatBadgeCount(1), "1");
    assert.equal(formatBadgeCount(99), "99");
    assert.equal(formatBadgeCount(100), "99+");
    assert.equal(formatBadgeCount(4.9), "4");
  });

  it("throttles background refreshes using the cooldown interval", () => {
    assert.equal(shouldRefreshApprovalBadge(null, 10_000, 60_000), true);
    assert.equal(shouldRefreshApprovalBadge(10_000, 69_999, 60_000), false);
    assert.equal(shouldRefreshApprovalBadge(10_000, 70_000, 60_000), true);
  });
});

describe("app shell, toast, and error boundary contracts", () => {
  it("connects the root skip link to #main-content inside AppShell", () => {
    const layout = readSrc("app/layout.tsx");
    const shell = readSrc("components/app/app-shell.tsx");
    assert.match(layout, /href="#main-content"/);
    assert.match(shell, /<main[\s\S]*?id="main-content"/);
  });

  it("gates approval badge fetches through authenticated BFF helper and active role", () => {
    const shell = readSrc("components/app/app-shell.tsx");
    assert.match(shell, /canViewPendingApprovalBadge\(activeRole\)/);
    assert.match(shell, /fetchExecutionSummary\(orgId,\s*controller\.signal\)/);
    assert.doesNotMatch(shell, /127\.0\.0\.1:8000/);
    assert.doesNotMatch(shell, /localhost:8000/);
    assert.doesNotMatch(shell, /localStorage|sessionStorage/);
  });

  it("renders accessible live regions in ToastProvider", () => {
    const toast = readSrc("components/ui/toast.tsx");
    assert.match(toast, /aria-live=\{isUrgent \? "assertive" : "polite"\}/);
    assert.match(toast, /role=\{isUrgent \? "alert" : "status"\}/);
    assert.match(toast, /aria-label="Dismiss notification"/);
  });

  it("provides branded error, global-error, not-found, and loading boundaries without leaking internals", () => {
    const stripComments = (src) =>
      src.replace(/\/\*[\s\S]*?\*\//g, "").replace(/\/\/.*$/gm, "");

    const notFound = readSrc("app/not-found.tsx");
    const appError = readSrc("app/error.tsx");
    const globalError = readSrc("app/global-error.tsx");
    const appLoading = readSrc("app/app/loading.tsx");

    assert.match(notFound, /404/);
    assert.match(appError, /reset\(\)/);
    assert.doesNotMatch(stripComments(appError), /error\.message|error\.stack/);
    assert.match(globalError, /<html[\s\S]*<body/);
    assert.match(globalError, /reset\(\)/);
    assert.doesNotMatch(stripComments(globalError), /error\.message|error\.stack/);
    assert.match(appLoading, /DashboardSkeleton/);
  });
});
