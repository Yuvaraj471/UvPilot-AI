import Link from "next/link";
import { ArrowRight, CheckCircle2, Clock, ShieldAlert, Workflow } from "lucide-react";
import { EmptyBlock, ErrorBlock, ForbiddenBlock } from "@/components/app/state-blocks";
import { Badge } from "@/components/ui/badge";
import { formatDateTime } from "@/lib/date-ranges";
import type { AutomationExecutionResponse } from "@/types/dashboard";

interface AutomationsActivityCardProps {
  pendingApprovalsCount: number;
  activeWorkflowsCount: number;
  executions: AutomationExecutionResponse[];
  workflowNames: Record<string, string>;
  loading: boolean;
  error: string | null;
  errorStatus: number | null;
  onRetry: () => void;
}

const STATUS_BADGE: Record<
  AutomationExecutionResponse["status"],
  "orange" | "sage" | "crimson" | "navySoft" | "default"
> = {
  awaiting_approval: "orange",
  completed: "sage",
  failed: "crimson",
  running: "navySoft",
  pending: "default",
  cancelled: "default",
};

const STATUS_LABELS: Record<AutomationExecutionResponse["status"], string> = {
  awaiting_approval: "Awaiting approval",
  completed: "Completed",
  failed: "Failed",
  running: "Running",
  pending: "Pending",
  cancelled: "Cancelled",
};

export function AutomationsActivityCard({
  pendingApprovalsCount,
  activeWorkflowsCount,
  executions,
  workflowNames,
  loading,
  error,
  errorStatus,
  onRetry,
}: AutomationsActivityCardProps) {
  return (
    <section
      aria-labelledby="automations-activity-heading"
      className="flex h-full flex-col rounded-xl border border-ivory-200 bg-white p-5"
    >
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div>
          <h2
            id="automations-activity-heading"
            className="text-sm font-semibold text-navy-900"
          >
            Approvals & Automation Activity
          </h2>
          <p className="mt-0.5 text-xs text-ink-muted">
            Read-only summary of pending reviews and recent runs
          </p>
        </div>

        {!loading && !error && (
          <Badge variant="default" className="text-[11px]">
            <Workflow className="h-3 w-3" />
            {activeWorkflowsCount} active
          </Badge>
        )}
      </div>

      {loading && executions.length === 0 && !error ? (
        <div className="mt-4 space-y-2.5">
          <div className="h-14 animate-pulse rounded-lg bg-ivory-100" />
          <div className="h-14 animate-pulse rounded-lg bg-ivory-100" />
          <div className="h-14 animate-pulse rounded-lg bg-ivory-100" />
        </div>
      ) : error ? (
        <div className="mt-4">
          {errorStatus === 403 ? (
            <ForbiddenBlock message={error} />
          ) : (
            <ErrorBlock
              title="Could not load automation activity"
              message={error}
              onRetry={onRetry}
            />
          )}
        </div>
      ) : (
        <div className="mt-4 flex flex-1 flex-col gap-3.5">
          {/* Pending Approvals Highlight */}
          <div
            className={
              pendingApprovalsCount > 0
                ? "flex items-center justify-between gap-3 rounded-lg border border-accent-orange-border bg-accent-orange-soft/65 px-3.5 py-2.5"
                : "flex items-center justify-between gap-3 rounded-lg border border-ivory-200 bg-ivory-50/70 px-3.5 py-2.5"
            }
          >
            <div className="flex items-center gap-2.5 text-xs">
              {pendingApprovalsCount > 0 ? (
                <ShieldAlert className="h-4 w-4 shrink-0 text-accent-orange" />
              ) : (
                <CheckCircle2 className="h-4 w-4 shrink-0 text-status-sage" />
              )}
              <span className="font-medium text-navy-900">
                {pendingApprovalsCount > 0
                  ? `${pendingApprovalsCount} pending ${
                      pendingApprovalsCount === 1 ? "approval" : "approvals"
                    }`
                  : "No pending approvals"}
              </span>
            </div>
            {pendingApprovalsCount > 0 && (
              <Link
                href="/app/approvals"
                className="inline-flex items-center gap-1 rounded-full border border-accent-orange-border bg-white px-2.5 py-0.5 text-[10.5px] font-medium text-accent-orange transition-colors hover:bg-accent-orange-soft"
              >
                Review queue
                <ArrowRight className="h-3 w-3" />
              </Link>
            )}
          </div>

          {executions.length === 0 ? (
            <div className="flex-1">
              <EmptyBlock
                title="No automation runs yet"
                description="Recent workflow executions and approval requests will appear here."
              />
            </div>
          ) : (
            <ul className="divide-y divide-ivory-200/70 rounded-lg border border-ivory-200">
              {executions.map((exec) => {
                const name = workflowNames[exec.workflow_id] ?? "Workflow execution";
                return (
                  <li
                    key={exec.id}
                    className="flex flex-col justify-between gap-2 px-3.5 py-3 sm:flex-row sm:items-center"
                  >
                    <div className="min-w-0">
                      <p className="truncate text-xs font-semibold text-navy-900">
                        {name}
                      </p>
                      <p className="mt-0.5 flex flex-wrap items-center gap-2 text-[11px] text-ink-muted">
                        <span className="inline-flex items-center gap-1">
                          <Clock className="h-3 w-3" />
                          {formatDateTime(exec.created_at)}
                        </span>
                        <span className="capitalize">{exec.risk_level} risk</span>
                      </p>
                    </div>
                    <Badge
                      variant={STATUS_BADGE[exec.status]}
                      className="w-fit text-[10.5px]"
                    >
                      {STATUS_LABELS[exec.status]}
                    </Badge>
                  </li>
                );
              })}
            </ul>
          )}

          <div className="mt-auto flex flex-wrap items-center justify-between gap-2 text-[11px] text-ink-muted">
            <span>Covers automation execution approvals</span>
            <Link
              href="/app/approvals"
              className="inline-flex items-center gap-1 font-medium text-navy-900 hover:text-accent-orange"
            >
              Open approvals queue
              <ArrowRight className="h-3 w-3" />
            </Link>
          </div>
        </div>
      )}
    </section>
  );
}
