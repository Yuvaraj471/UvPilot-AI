import assert from "node:assert/strict";
import { describe, it } from "node:test";

import {
  EXECUTION_ACTION_REASON_MAX,
  canCancelExecution,
  canRetryExecution,
  formatAttemptCount,
  getManualRetryGuidance,
  isExecutionPotentiallyStale,
  validateOptionalActionReason,
} from "../execution-controls.ts";

describe("execution cancellation eligibility (public status only)", () => {
  it("allows attempting cancellation for pending and awaiting_approval statuses", () => {
    // Public API omits locked_at/locked_by; final lock check happens atomically on the backend.
    assert.equal(canCancelExecution({ status: "pending" }), true);
    assert.equal(canCancelExecution({ status: "awaiting_approval" }), true);
  });

  it("ignores any synthetic extra lock field rather than inferring lock ownership client-side", () => {
    assert.equal(
      canCancelExecution({
        status: "pending",
        locked_at: "2026-12-29T12:00:00Z",
      }),
      true
    );
  });

  it("rejects running, completed, failed, cancelled, and missing executions", () => {
    for (const status of ["running", "completed", "failed", "cancelled"]) {
      assert.equal(canCancelExecution({ status }), false);
    }
    assert.equal(canCancelExecution(null), false);
    assert.equal(canCancelExecution(undefined), false);
  });
});

describe("manual retry eligibility (public status only) & guidance", () => {
  it("allows attempting manual retry only for failed status", () => {
    // Public API omits locked_at/locked_by; final lock/org/workflow checks happen on the backend.
    assert.equal(canRetryExecution({ status: "failed" }), true);
    assert.equal(
      canRetryExecution({
        status: "failed",
        locked_at: "2026-12-29T12:00:00Z",
      }),
      true
    );
    for (const status of [
      "pending",
      "awaiting_approval",
      "running",
      "completed",
      "cancelled",
    ]) {
      assert.equal(canRetryExecution({ status }), false);
    }
    assert.equal(canRetryExecution(null), false);
  });

  it("returns distinct, accurate guidance for approval-required vs approval-free retries", () => {
    const approvalCopy = getManualRetryGuidance({ requires_approval: true });
    assert.match(approvalCopy, /Awaiting Approval/i);
    assert.match(approvalCopy, /will not execute until/i);

    const immediateCopy = getManualRetryGuidance({ requires_approval: false });
    assert.match(immediateCopy, /Pending/i);
    assert.doesNotMatch(immediateCopy, /Awaiting Approval/i);
  });

  it("validates optional action reasons against backend max length", () => {
    assert.deepEqual(validateOptionalActionReason(""), { ok: true, value: null });
    assert.deepEqual(validateOptionalActionReason("   "), { ok: true, value: null });
    assert.deepEqual(validateOptionalActionReason("  Paused safely.  "), {
      ok: true,
      value: "Paused safely.",
    });
    assert.deepEqual(
      validateOptionalActionReason("r".repeat(EXECUTION_ACTION_REASON_MAX)),
      { ok: true, value: "r".repeat(EXECUTION_ACTION_REASON_MAX) }
    );
    const overlong = validateOptionalActionReason(
      "r".repeat(EXECUTION_ACTION_REASON_MAX + 1)
    );
    assert.equal(overlong.ok, false);
    assert.match(overlong.error, /1000/);
  });
});

describe("stale-running indicator & attempt formatting", () => {
  const startedIso = "2026-12-29T12:00:00.000Z";
  const startedMs = Date.parse(startedIso);

  it("uses strict greater-than boundary against backend lease_timeout_seconds", () => {
    const lease = 180;
    assert.equal(
      isExecutionPotentiallyStale(
        { status: "running", started_at: startedIso },
        lease,
        startedMs + lease * 1000 - 1
      ),
      false
    );
    // Exact boundary is NOT stale (matches backend locked_at < cutoff).
    assert.equal(
      isExecutionPotentiallyStale(
        { status: "running", started_at: startedIso },
        lease,
        startedMs + lease * 1000
      ),
      false
    );
    assert.equal(
      isExecutionPotentiallyStale(
        { status: "running", started_at: startedIso },
        lease,
        startedMs + lease * 1000 + 1
      ),
      true
    );

    // Respects non-default backend-provided lease value (never hardcoded 180s).
    assert.equal(
      isExecutionPotentiallyStale(
        { status: "running", started_at: startedIso },
        60,
        startedMs + 61_000
      ),
      true
    );
  });

  it("returns false safely for non-running statuses and missing/invalid inputs", () => {
    assert.equal(
      isExecutionPotentiallyStale(
        { status: "pending", started_at: startedIso },
        180,
        startedMs + 999_999
      ),
      false
    );
    assert.equal(
      isExecutionPotentiallyStale(
        { status: "running", started_at: null },
        180,
        startedMs + 999_999
      ),
      false
    );
    assert.equal(
      isExecutionPotentiallyStale(
        { status: "running", started_at: "not-a-timestamp" },
        180,
        startedMs + 999_999
      ),
      false
    );
    assert.equal(
      isExecutionPotentiallyStale(
        { status: "running", started_at: startedIso },
        0,
        startedMs + 999_999
      ),
      false
    );
    assert.equal(
      isExecutionPotentiallyStale(
        { status: "running", started_at: startedIso },
        null,
        startedMs + 999_999
      ),
      false
    );
    assert.equal(
      isExecutionPotentiallyStale(
        { status: "running", started_at: startedIso },
        180,
        Number.NaN
      ),
      false
    );
  });

  it("formats attempt counts cleanly without invalid values", () => {
    assert.equal(formatAttemptCount(0, 3), "0 / 3");
    assert.equal(formatAttemptCount(2, 5), "2 / 5");
    assert.equal(formatAttemptCount(-1, 3), "0 / 3");
    assert.equal(formatAttemptCount(1, 0), "1");
  });
});
