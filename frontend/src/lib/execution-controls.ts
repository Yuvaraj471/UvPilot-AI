import type { AutomationExecutionStatus } from "../types/automations";

export const EXECUTION_ACTION_REASON_MAX = 1000;

export interface ExecutionLifecycleCandidate {
  status: AutomationExecutionStatus;
}

export interface ExecutionStaleCandidate {
  status: AutomationExecutionStatus;
  started_at: string | null;
}

/**
 * Assesses publicly knowable cancellation eligibility from execution status only.
 * The public API intentionally omits internal lock metadata (`locked_at`, `locked_by`),
 * so the frontend cannot prove an execution is unlocked. The backend performs the
 * authoritative atomic check and returns 409 Conflict if locked or state changed.
 */
export function canCancelExecution(
  execution: ExecutionLifecycleCandidate | null | undefined
): boolean {
  if (!execution) return false;
  return (
    execution.status === "pending" || execution.status === "awaiting_approval"
  );
}

/**
 * Assesses publicly knowable manual retry eligibility from execution status only.
 * The public API intentionally omits internal lock metadata (`locked_at`, `locked_by`),
 * and the frontend cannot guarantee active org/workflow/snapshot validity. The backend
 * performs the authoritative atomic check and returns 409 Conflict if locked or ineligible.
 */
export function canRetryExecution(
  execution: ExecutionLifecycleCandidate | null | undefined
): boolean {
  if (!execution) return false;
  return execution.status === "failed";
}

/**
 * Returns clear user-facing copy explaining what happens on manual retry.
 * Never implies an approval-required execution runs immediately.
 */
export function getManualRetryGuidance(execution: {
  requires_approval: boolean;
}): string {
  if (execution.requires_approval) {
    return "This execution requires approval. Retrying will reset attempts and return it to Awaiting Approval—it will not execute until another owner, admin, or manager approves it.";
  }
  return "Retrying will reset attempts and return this execution to Pending so the automation runner can claim it on the next cycle.";
}

/**
 * Client-side stale indicator heuristic for a running execution.
 * Because AutomationExecutionResponse intentionally omits internal `locked_at`,
 * this helper compares `started_at` against the backend-provided
 * `lease_timeout_seconds` using strict `>` matching backend recovery semantics.
 * For authoritative stale counts, prefer `AutomationExecutionSummaryResponse.stale_running`.
 */
export function isExecutionPotentiallyStale(
  execution: ExecutionStaleCandidate | null | undefined,
  leaseTimeoutSeconds: number | null | undefined,
  nowMs: number = Date.now()
): boolean {
  if (!execution || execution.status !== "running") return false;
  if (
    typeof leaseTimeoutSeconds !== "number" ||
    !Number.isFinite(leaseTimeoutSeconds) ||
    leaseTimeoutSeconds <= 0
  ) {
    return false;
  }
  if (typeof nowMs !== "number" || !Number.isFinite(nowMs)) return false;
  if (!execution.started_at) return false;

  const startedMs = Date.parse(execution.started_at);
  if (!Number.isFinite(startedMs)) return false;

  return nowMs - startedMs > leaseTimeoutSeconds * 1000;
}

export function validateOptionalActionReason(
  raw: string
): { ok: true; value: string | null } | { ok: false; error: string } {
  const trimmed = raw.trim();
  if (!trimmed) {
    return { ok: true, value: null };
  }
  if (trimmed.length > EXECUTION_ACTION_REASON_MAX) {
    return {
      ok: false,
      error: `Reason cannot exceed ${EXECUTION_ACTION_REASON_MAX} characters.`,
    };
  }
  return { ok: true, value: trimmed };
}

export function formatAttemptCount(
  attemptCount: number,
  maxAttempts: number
): string {
  const safeAttempts =
    Number.isFinite(attemptCount) && attemptCount >= 0
      ? Math.trunc(attemptCount)
      : 0;
  const safeMax =
    Number.isFinite(maxAttempts) && maxAttempts >= 1
      ? Math.trunc(maxAttempts)
      : 0;
  return safeMax > 0 ? `${safeAttempts} / ${safeMax}` : `${safeAttempts}`;
}
