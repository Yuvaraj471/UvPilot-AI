"use client";

import { Badge } from "@/components/ui/badge";
import {
  EXECUTION_STATUS_LABELS,
  LOG_LEVEL_LABELS,
  RISK_LEVEL_LABELS,
  TRIGGER_TYPE_LABELS,
  getActionNameFromConfig,
  getActionPolicyMeta,
} from "@/lib/automation-helpers";
import type {
  AutomationExecutionLogLevel,
  AutomationExecutionStatus,
  AutomationRiskLevel,
  AutomationTriggerType,
} from "@/types/automations";

export function WorkflowActiveBadge({ isActive }: { isActive: boolean }) {
  return (
    <Badge
      variant={isActive ? "sage" : "default"}
      className="text-[11px] font-medium"
    >
      {isActive ? "Active" : "Inactive"}
    </Badge>
  );
}

export function TriggerTypeBadge({
  triggerType,
}: {
  triggerType: AutomationTriggerType;
}) {
  const variant =
    triggerType === "scheduled"
      ? "navySoft"
      : triggerType === "event"
        ? "orange"
        : "default";

  return (
    <Badge variant={variant} className="text-[11px] font-medium">
      {TRIGGER_TYPE_LABELS[triggerType]}
    </Badge>
  );
}

export function ExecutionStatusBadge({
  status,
}: {
  status: AutomationExecutionStatus;
}) {
  const variant =
    status === "completed"
      ? "sage"
      : status === "awaiting_approval"
        ? "orange"
        : status === "running"
          ? "navySoft"
          : status === "pending"
            ? "amber"
            : status === "failed"
              ? "crimson"
              : "default";

  return (
    <Badge variant={variant} className="text-[11px] font-medium">
      {EXECUTION_STATUS_LABELS[status]}
    </Badge>
  );
}

export function RiskLevelBadge({
  riskLevel,
}: {
  riskLevel: AutomationRiskLevel;
}) {
  const variant =
    riskLevel === "critical" || riskLevel === "high"
      ? "crimson"
      : riskLevel === "medium"
        ? "amber"
        : "sage";

  return (
    <Badge variant={variant} className="text-[11px] font-medium">
      {RISK_LEVEL_LABELS[riskLevel]} risk
    </Badge>
  );
}

export function LogLevelBadge({
  level,
}: {
  level: AutomationExecutionLogLevel;
}) {
  const variant =
    level === "critical" || level === "error"
      ? "crimson"
      : level === "warning"
        ? "amber"
        : level === "info"
          ? "navySoft"
          : "default";

  return (
    <Badge variant={variant} className="text-[11px] font-medium">
      {LOG_LEVEL_LABELS[level]}
    </Badge>
  );
}

export function ActionPolicySummary({
  workflowConfig,
  compact = false,
}: {
  workflowConfig: Record<string, unknown> | null | undefined;
  compact?: boolean;
}) {
  const policy = getActionPolicyMeta(workflowConfig);
  const rawAction = getActionNameFromConfig(workflowConfig);

  if (!policy) {
    return (
      <div className={compact ? "space-y-1" : "space-y-1.5"}>
        <div className="flex flex-wrap items-center gap-1.5">
          <Badge variant="amber" className="text-[11px] font-medium">
            Unsupported action
          </Badge>
        </div>
        <p className="text-xs text-ink-muted [overflow-wrap:anywhere]">
          {rawAction ? `Configured: ${rawAction}` : "No action configured"}
        </p>
      </div>
    );
  }

  return (
    <div className={compact ? "space-y-1" : "space-y-1.5"}>
      <div className="flex flex-wrap items-center gap-1.5">
        <span className="text-xs font-medium text-navy-900">{policy.label}</span>
        <RiskLevelBadge riskLevel={policy.riskLevel} />
      </div>
      <p className="text-[11px] text-ink-muted">
        {policy.requiresApproval
          ? "Approval required before running"
          : "No approval required"}
      </p>
    </div>
  );
}
