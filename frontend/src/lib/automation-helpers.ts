import {
  AUTOMATION_ACTIONS,
  BUSINESS_EVENT_TYPES,
  SCHEDULED_FREQUENCIES,
  WEEKDAYS,
  type AutomationActionName,
  type AutomationExecutionLogLevel,
  type AutomationExecutionStatus,
  type AutomationRiskLevel,
  type AutomationTriggerType,
  type BusinessEventType,
  type ScheduledFrequency,
  type Weekday,
} from "@/types/automations";

export interface AutomationActionPolicyMeta {
  value: AutomationActionName;
  label: string;
  description: string;
  riskLevel: AutomationRiskLevel;
  requiresApproval: boolean;
}

/**
 * Mirrors E:\UvPilot-AI\app\services\automation_policy_service.py::ACTION_POLICIES.
 * Always informational only: the backend enforces the authoritative policy at execution time.
 */
export const SUPPORTED_AUTOMATION_ACTIONS: Record<
  AutomationActionName,
  AutomationActionPolicyMeta
> = {
  read_business_data: {
    value: "read_business_data",
    label: "Read business data",
    description: "Low-risk read operation. New executions start in pending status.",
    riskLevel: "low",
    requiresApproval: false,
  },
  send_notification: {
    value: "send_notification",
    label: "Send notification",
    description:
      "High-risk outbound action requiring approval from another owner, admin, or manager. Live email delivery is opt-in via backend SMTP configuration.",
    riskLevel: "high",
    requiresApproval: true,
  },
  qualify_lead_ai: {
    value: "qualify_lead_ai",
    label: "Qualify lead (AI)",
    description:
      "Medium-risk advisory LangGraph action requiring approval from another owner, admin, or manager. Uses structured lead metadata only (status, source, company; notes excluded) and never modifies the lead.",
    riskLevel: "medium",
    requiresApproval: true,
  },
};

export const AUTOMATION_ACTION_LIST: AutomationActionPolicyMeta[] =
  AUTOMATION_ACTIONS.map((key) => SUPPORTED_AUTOMATION_ACTIONS[key]);

export const TRIGGER_TYPE_LABELS: Record<AutomationTriggerType, string> = {
  manual: "Manual",
  event: "Event",
  scheduled: "Scheduled",
};

export const EXECUTION_STATUS_LABELS: Record<AutomationExecutionStatus, string> = {
  awaiting_approval: "Awaiting Approval",
  pending: "Pending",
  running: "Running",
  completed: "Completed",
  failed: "Failed",
  cancelled: "Cancelled",
};

export const RISK_LEVEL_LABELS: Record<AutomationRiskLevel, string> = {
  low: "Low",
  medium: "Medium",
  high: "High",
  critical: "Critical",
};

export const LOG_LEVEL_LABELS: Record<AutomationExecutionLogLevel, string> = {
  debug: "Debug",
  info: "Info",
  warning: "Warning",
  error: "Error",
  critical: "Critical",
};

export const BUSINESS_EVENT_LABELS: Record<BusinessEventType, string> = {
  "lead.created": "Lead created",
  "client.created": "Customer created",
  "project.created": "Project created",
  "task.completed": "Task completed",
  "invoice.created": "Invoice created",
  "payment.received": "Payment received",
};

export const BUSINESS_EVENT_OPTIONS = BUSINESS_EVENT_TYPES.map((value) => ({
  value,
  label: BUSINESS_EVENT_LABELS[value],
}));

export const WEEKDAY_LABELS: Record<Weekday, string> = {
  monday: "Monday",
  tuesday: "Tuesday",
  wednesday: "Wednesday",
  thursday: "Thursday",
  friday: "Friday",
  saturday: "Saturday",
  sunday: "Sunday",
};

export const WEEKDAY_OPTIONS = WEEKDAYS.map((value) => ({
  value,
  label: WEEKDAY_LABELS[value],
}));

export const FREQUENCY_LABELS: Record<ScheduledFrequency, string> = {
  hourly: "Hourly",
  daily: "Daily",
  weekly: "Weekly",
};

export const FREQUENCY_OPTIONS = SCHEDULED_FREQUENCIES.map((value) => ({
  value,
  label: FREQUENCY_LABELS[value],
}));

export const COMMON_TIMEZONES = [
  "Asia/Kolkata",
  "UTC",
  "Asia/Dubai",
  "Asia/Singapore",
  "Europe/London",
  "Europe/Berlin",
  "America/New_York",
  "America/Chicago",
  "America/Los_Angeles",
  "Australia/Sydney",
] as const;

export const CUSTOM_TIMEZONE_OPTION = "__custom__";

const TIME_24H_PATTERN = /^(?:[01]\d|2[0-3]):[0-5]\d$/;

export function isSupportedAction(value: unknown): value is AutomationActionName {
  return (
    typeof value === "string" &&
    (AUTOMATION_ACTIONS as readonly string[]).includes(value)
  );
}

export function getActionNameFromConfig(
  workflowConfig: Record<string, unknown> | null | undefined
): string | null {
  if (!workflowConfig || typeof workflowConfig !== "object") return null;
  const raw = workflowConfig.action;
  if (typeof raw !== "string") return null;
  const trimmed = raw.trim();
  return trimmed.length > 0 ? trimmed : null;
}

export function getActionPolicyMeta(
  workflowConfig: Record<string, unknown> | null | undefined
): AutomationActionPolicyMeta | null {
  const action = getActionNameFromConfig(workflowConfig);
  if (!action || !isSupportedAction(action)) return null;
  return SUPPORTED_AUTOMATION_ACTIONS[action];
}

export function isValidIanaTimezone(timezone: string): boolean {
  const value = timezone.trim();
  if (!value) return false;
  try {
    Intl.DateTimeFormat(undefined, { timeZone: value });
    return true;
  } catch {
    return false;
  }
}

export function isValidTime24h(value: string): boolean {
  return TIME_24H_PATTERN.test(value.trim());
}

export interface ScheduleDraft {
  frequency: ScheduledFrequency;
  timezone: string;
  minute: string; // string input for controlled <input>
  time: string; // HH:MM
  weekday: Weekday;
}

export interface ScheduleValidationResult {
  ok: true;
  config: Record<string, unknown>;
}

export interface ValidationFailure {
  ok: false;
  error: string;
  field?: "timezone" | "minute" | "time" | "weekday" | "event";
}

export function validateAndBuildScheduleConfig(
  draft: ScheduleDraft
): ScheduleValidationResult | ValidationFailure {
  const timezone = draft.timezone.trim();
  if (!timezone) {
    return {
      ok: false,
      field: "timezone",
      error: "Please choose or enter an IANA timezone (for example, Asia/Kolkata).",
    };
  }
  if (!isValidIanaTimezone(timezone)) {
    return {
      ok: false,
      field: "timezone",
      error: `"${timezone}" is not a recognized IANA timezone.`,
    };
  }

  if (draft.frequency === "hourly") {
    const rawMinute = draft.minute.trim();
    if (rawMinute === "") {
      return {
        ok: false,
        field: "minute",
        error: "Enter a minute between 0 and 59.",
      };
    }
    const parsed = Number(rawMinute);
    if (!Number.isInteger(parsed) || parsed < 0 || parsed > 59) {
      return {
        ok: false,
        field: "minute",
        error: "Minute must be a whole number between 0 and 59.",
      };
    }
    return {
      ok: true,
      config: {
        frequency: "hourly",
        timezone,
        minute: parsed,
      },
    };
  }

  const time = draft.time.trim();
  if (!isValidTime24h(time)) {
    return {
      ok: false,
      field: "time",
      error: "Enter a valid 24-hour time in HH:MM format.",
    };
  }

  if (draft.frequency === "daily") {
    return {
      ok: true,
      config: {
        frequency: "daily",
        timezone,
        time,
      },
    };
  }

  if (!(WEEKDAYS as readonly string[]).includes(draft.weekday)) {
    return {
      ok: false,
      field: "weekday",
      error: "Choose a valid day of the week.",
    };
  }

  return {
    ok: true,
    config: {
      frequency: "weekly",
      timezone,
      weekday: draft.weekday,
      time,
    },
  };
}

export function formatTriggerSummary(
  triggerType: AutomationTriggerType,
  triggerConfig: Record<string, unknown> | null | undefined
): string {
  const cfg = triggerConfig && typeof triggerConfig === "object" ? triggerConfig : {};

  if (triggerType === "manual") {
    return "Run manually when needed";
  }

  if (triggerType === "event") {
    const eventName = typeof cfg.event === "string" ? cfg.event : "";
    if (eventName && eventName in BUSINESS_EVENT_LABELS) {
      return `On ${BUSINESS_EVENT_LABELS[eventName as BusinessEventType]} (${eventName})`;
    }
    return eventName ? `On event: ${eventName}` : "Event trigger (unconfigured)";
  }

  const frequency = typeof cfg.frequency === "string" ? cfg.frequency : "";
  const timezone = typeof cfg.timezone === "string" ? cfg.timezone : "UTC";

  if (frequency === "hourly") {
    const minute =
      typeof cfg.minute === "number" && Number.isInteger(cfg.minute)
        ? String(cfg.minute).padStart(2, "0")
        : "00";
    return `Every hour at :${minute} (${timezone})`;
  }

  if (frequency === "daily") {
    const time = typeof cfg.time === "string" ? cfg.time : "--:--";
    return `Every day at ${time} (${timezone})`;
  }

  if (frequency === "weekly") {
    const weekday = typeof cfg.weekday === "string" ? cfg.weekday : "";
    const weekdayLabel =
      weekday in WEEKDAY_LABELS
        ? WEEKDAY_LABELS[weekday as Weekday]
        : weekday || "day";
    const time = typeof cfg.time === "string" ? cfg.time : "--:--";
    return `Every ${weekdayLabel} at ${time} (${timezone})`;
  }

  return "Scheduled trigger";
}

export function parseJsonObjectInput(
  raw: string
):
  | { ok: true; data: Record<string, unknown> }
  | { ok: false; error: string } {
  const trimmed = raw.trim();
  if (!trimmed) {
    return { ok: true, data: {} };
  }
  try {
    const parsed: unknown = JSON.parse(trimmed);
    if (parsed === null || typeof parsed !== "object" || Array.isArray(parsed)) {
      return {
        ok: false,
        error: 'Input data must be a JSON object (for example, { "source": "manual" }).',
      };
    }
    return { ok: true, data: parsed as Record<string, unknown> };
  } catch {
    return {
      ok: false,
      error: "Input data is not valid JSON. Check quotes, commas, and braces.",
    };
  }
}

export const REJECTION_REASON_MIN = 10;
export const REJECTION_REASON_MAX = 1000;

export function validateRejectionReason(
  raw: string
): { ok: true; value: string } | { ok: false; error: string } {
  const trimmed = raw.trim();
  if (trimmed.length < REJECTION_REASON_MIN) {
    return {
      ok: false,
      error: `Rejection reason must be at least ${REJECTION_REASON_MIN} characters.`,
    };
  }
  if (trimmed.length > REJECTION_REASON_MAX) {
    return {
      ok: false,
      error: `Rejection reason cannot exceed ${REJECTION_REASON_MAX} characters.`,
    };
  }
  return { ok: true, value: trimmed };
}

export function shortId(id: string | null | undefined): string {
  if (!id) return "—";
  return id.length <= 12 ? id : `${id.slice(0, 8)}...`;
}

export function formatAutomationTimestamp(iso: string | null | undefined): string {
  if (!iso) return "—";
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return "—";
  return new Intl.DateTimeFormat("en-IN", {
    day: "2-digit",
    month: "short",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
    hour12: true,
  }).format(date);
}

export function formatJsonPretty(value: unknown): string {
  try {
    return JSON.stringify(value ?? {}, null, 2);
  } catch {
    return "{}";
  }
}

export {
  EXECUTION_ACTION_REASON_MAX,
  canCancelExecution,
  canRetryExecution,
  formatAttemptCount,
  getManualRetryGuidance,
  isExecutionPotentiallyStale,
  validateOptionalActionReason,
  type ExecutionLifecycleCandidate,
  type ExecutionStaleCandidate,
} from "@/lib/execution-controls";
