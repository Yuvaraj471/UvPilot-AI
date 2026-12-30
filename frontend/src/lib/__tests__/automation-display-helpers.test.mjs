import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { describe, it } from "node:test";
import { fileURLToPath } from "node:url";

import {
  canDecideApprovals,
  canManageAutomations,
  formatSafeJsonPreview,
  formatShortExecutionId,
} from "../automation-display-helpers.ts";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const SRC_ROOT = path.resolve(__dirname, "../..");

function readSrc(relPath) {
  return fs.readFileSync(path.join(SRC_ROOT, relPath), "utf8");
}

describe("formatSafeJsonPreview", () => {
  it("handles null, undefined, and empty containers cleanly", () => {
    assert.deepEqual(formatSafeJsonPreview(null), {
      text: "",
      truncated: false,
      isEmpty: true,
      error: false,
    });
    assert.equal(formatSafeJsonPreview(undefined).isEmpty, true);
    assert.equal(formatSafeJsonPreview({}).isEmpty, true);
    assert.equal(formatSafeJsonPreview([]).isEmpty, true);
  });

  it("pretty-prints objects and handles circular references safely", () => {
    const ok = formatSafeJsonPreview({ action: "read_business_data", ok: true });
    assert.equal(ok.isEmpty, false);
    assert.equal(ok.error, false);
    assert.equal(ok.truncated, false);
    assert.match(ok.text, /"action": "read_business_data"/);

    const circular = { name: "loop" };
    circular.self = circular;
    const res = formatSafeJsonPreview(circular);
    assert.equal(res.error, false);
    assert.match(res.text, /\[Circular\]/);
  });

  it("truncates oversized payloads with an explicit notice", () => {
    const res = formatSafeJsonPreview({ data: "x".repeat(500) }, 100);
    assert.equal(res.truncated, true);
    assert.match(res.text, /\[truncated for display\]/);
  });
});

describe("formatShortExecutionId & automation RBAC helpers", () => {
  it("shortens UUID execution identifiers safely", () => {
    assert.equal(
      formatShortExecutionId("11111111-2222-3333-4444-555555555555"),
      "11111111"
    );
    assert.equal(formatShortExecutionId("abc"), "abc");
    assert.equal(formatShortExecutionId(""), "—");
    assert.equal(formatShortExecutionId(null), "—");
  });

  it("restricts workflow management and approval decisions to manager+ roles", () => {
    for (const role of ["owner", "admin", "manager"]) {
      assert.equal(canManageAutomations(role), true);
      assert.equal(canDecideApprovals(role), true);
    }
    for (const role of ["staff", null, undefined]) {
      assert.equal(canManageAutomations(role), false);
      assert.equal(canDecideApprovals(role), false);
    }
  });
});

describe("Automation & Approvals UI contract checks", () => {
  it("uses shared PageHeader, TableSkeleton, and JsonViewer primitives", () => {
    const autoPage = readSrc("app/app/automations/page.tsx");
    const appPage = readSrc("app/app/approvals/page.tsx");
    const execDetail = readSrc(
      "app/app/automations/executions/[executionId]/page.tsx"
    );
    const wfDetail = readSrc("app/app/automations/[workflowId]/page.tsx");

    assert.match(autoPage, /PageHeader/);
    assert.match(appPage, /PageHeader/);
    assert.match(execDetail, /JsonViewer/);
    assert.match(wfDetail, /JsonViewer/);
    assert.match(execDetail, /Breadcrumbs/);
    assert.match(wfDetail, /Breadcrumbs/);
    assert.doesNotMatch(execDetail, /127\.0\.0\.1:8000/);
  });
});
