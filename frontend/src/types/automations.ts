/**
 * Exact TypeScript mirrors of FastAPI automation Pydantic schemas.
 * Source of truth:
 * - E:\UvPilot-AI\app\schemas\automation_workflow.py
 * - E:\UvPilot-AI\app\schemas\automation_execution.py
 * - E:\UvPilot-AI\app\schemas\automation_trigger.py
 * - E:\UvPilot-AI\app\schemas\business_event.py
 * - E:\UvPilot-AI\app\services\automation_policy_service.py
 */

export const AUTOMATION_TRIGGER_TYPES = [
  "manual",
  "event",
  "scheduled",
] as const;
export type AutomationTriggerType = (typeof AUTOMATION_TRIGGER_TYPES)[number];

export const BUSINESS_EVENT_TYPES = [
  "lead.created",
  "client.created",
  "project.created",
  "task.completed",
  "invoice.created",
  "payment.received",
] as const;
export type BusinessEventType = (typeof BUSINESS_EVENT_TYPES)[number];

export const SCHEDULED_FREQUENCIES = [
  "hourly",
  "daily",
  "weekly",
] as const;
export type ScheduledFrequency = (typeof SCHEDULED_FREQUENCIES)[number];

export const WEEKDAYS = [
  "monday",
  "tuesday",
  "wednesday",
  "thursday",
  "friday",
  "saturday",
  "sunday",
] as const;
export type Weekday = (typeof WEEKDAYS)[number];

export const AUTOMATION_ACTIONS = [
  "read_business_data",
  "send_notification",
  "qualify_lead_ai",
] as const;
export type AutomationActionName = (typeof AUTOMATION_ACTIONS)[number];

export interface QualifyLeadAiActionConfig {
  action: "qualify_lead_ai";
  lead_id: string;
}

export const NOTIFICATION_RECIPIENT_TYPES = [
  "organization",
  "member",
] as const;
export type NotificationRecipientType =
  (typeof NOTIFICATION_RECIPIENT_TYPES)[number];

export interface OrganizationNotificationActionConfig {
  action: "send_notification";
  recipient_type: "organization";
  subject: string;
  message: string;
}

export interface MemberNotificationActionConfig {
  action: "send_notification";
  recipient_type: "member";
  member_id: string;
  subject: string;
  message: string;
}

export type SendNotificationActionConfig =
  | OrganizationNotificationActionConfig
  | MemberNotificationActionConfig;

export const AUTOMATION_EXECUTION_STATUSES = [
  "awaiting_approval",
  "pending",
  "running",
  "completed",
  "failed",
  "cancelled",
] as const;
export type AutomationExecutionStatus =
  (typeof AUTOMATION_EXECUTION_STATUSES)[number];

export const AUTOMATION_RISK_LEVELS = [
  "low",
  "medium",
  "high",
  "critical",
] as const;
export type AutomationRiskLevel = (typeof AUTOMATION_RISK_LEVELS)[number];

export const AUTOMATION_LOG_LEVELS = [
  "debug",
  "info",
  "warning",
  "error",
  "critical",
] as const;
export type AutomationExecutionLogLevel = (typeof AUTOMATION_LOG_LEVELS)[number];

export interface EventTriggerConfig {
  event: BusinessEventType;
}

export interface ScheduledTriggerConfig {
  frequency: ScheduledFrequency;
  timezone: string;
  minute?: number;
  time?: string;
  weekday?: Weekday;
}

export interface AutomationWorkflowCreate {
  name: string;
  description?: string | null;
  trigger_type: AutomationTriggerType;
  trigger_config: Record<string, unknown>;
  workflow_config: Record<string, unknown>;
}

export interface AutomationWorkflowUpdate {
  name?: string;
  description?: string | null;
  trigger_type?: AutomationTriggerType;
  trigger_config?: Record<string, unknown>;
  workflow_config?: Record<string, unknown>;
}

export interface AutomationWorkflowResponse {
  id: string;
  organization_id: string;
  name: string;
  description: string | null;
  trigger_type: AutomationTriggerType;
  trigger_config: Record<string, unknown>;
  workflow_config: Record<string, unknown>;
  is_active: boolean;
  created_by: string;
  created_at: string;
  updated_at: string;
}

export interface AutomationWorkflowListResponse {
  items: AutomationWorkflowResponse[];
  total: number;
  skip: number;
  limit: number;
}

export interface AutomationExecutionCreate {
  workflow_id: string;
  trigger_event_id?: string | null;
  input_data: Record<string, unknown>;
}

export interface AutomationExecutionResponse {
  id: string;
  organization_id: string;
  workflow_id: string;
  requested_by: string | null;
  status: AutomationExecutionStatus;
  risk_level: AutomationRiskLevel;
  trigger_event_id: string | null;
  input_data: Record<string, unknown>;
  output_data: Record<string, unknown> | null;
  error_message: string | null;
  requires_approval: boolean;
  approved_by: string | null;
  approved_at: string | null;
  attempt_count: number;
  max_attempts: number;
  next_retry_at: string | null;
  started_at: string | null;
  completed_at: string | null;
  created_at: string;
  updated_at: string;
}

export interface AutomationExecutionListResponse {
  items: AutomationExecutionResponse[];
  total: number;
  skip: number;
  limit: number;
}

export interface AutomationExecutionLogResponse {
  id: string;
  organization_id: string;
  execution_id: string;
  step_name: string;
  log_level: AutomationExecutionLogLevel;
  message: string;
  details: Record<string, unknown>;
  created_at: string;
}

export interface AutomationExecutionLogListResponse {
  items: AutomationExecutionLogResponse[];
  total: number;
  skip: number;
  limit: number;
}

export interface AutomationExecutionReject {
  reason: string;
}

export interface AutomationExecutionCancel {
  reason?: string | null;
}

export interface AutomationExecutionRetry {
  reason?: string | null;
}

export interface AutomationExecutionSummaryResponse {
  total: number;
  pending: number;
  running: number;
  awaiting_approval: number;
  completed: number;
  failed: number;
  cancelled: number;
  scheduled_retries: number;
  retry_due: number;
  failed_retry_eligible: number;
  exhausted_attempts: number;
  stale_running: number;
  oldest_pending_at: string | null;
  oldest_running_at: string | null;
  lease_timeout_seconds: number;
  generated_at: string;
}

export type ReadinessStatus = "ready" | "degraded" | "not_ready";
export type DatabaseReadiness = "available" | "unavailable";
export type SchedulerReadiness = "running" | "stopped";
export type AutomationRunnerReadiness =
  | "starting"
  | "healthy"
  | "degraded"
  | "stale"
  | "stopped"
  | "unknown";

export interface ReadinessChecks {
  database: DatabaseReadiness;
  scheduler: SchedulerReadiness;
  automation_runner: AutomationRunnerReadiness;
}

export interface ReadinessResponse {
  status: ReadinessStatus;
  application: string;
  checks: ReadinessChecks;
}
