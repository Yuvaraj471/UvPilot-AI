/**
 * Exact TypeScript mirrors of FastAPI Pydantic schemas used by Module 2.
 * Source of truth: E:\UvPilot-AI\app\schemas\*
 * Note: Pydantic v2 serializes Decimal fields as JSON strings.
 */

export type DecimalLike = string | number;

export interface FinancialMetric {
  currency: string;
  collected_revenue: DecimalLike;
  invoiced_revenue: DecimalLike;
  outstanding_balance: DecimalLike;
  total_expenses: DecimalLike;
  net_cash_flow: DecimalLike;
}

export interface LeadAnalyticsResponse {
  total_leads: number;
  converted_leads: number;
  conversion_rate: number;
}

export interface ProjectAnalyticsResponse {
  total_projects: number;
  active_projects: number;
  completed_projects: number;
  overdue_projects: number;
}

export interface TaskAnalyticsResponse {
  total_tasks: number;
  completed_tasks: number;
  pending_tasks: number;
  overdue_tasks: number;
}

export interface BusinessAnalyticsResponse {
  organization_id: string;
  start_date: string;
  end_date: string;
  financial: FinancialMetric[];
  leads: LeadAnalyticsResponse;
  projects: ProjectAnalyticsResponse;
  tasks: TaskAnalyticsResponse;
}

export interface AgentAnalysisResponse {
  summary: string;
  findings: string[];
  recommendations: string[];
  confidence: number;
}

export interface BusinessInsightsResponse {
  analytics: BusinessAnalyticsResponse;
  insights: AgentAnalysisResponse;
}

export type AutomationTriggerType = "event" | "scheduled" | "manual";

export interface AutomationWorkflowResponse {
  id: string;
  organization_id: string;
  name: string;
  description: string | null;
  trigger_type: AutomationTriggerType;
  is_active: boolean;
  created_at: string;
  updated_at: string;
}

export interface AutomationWorkflowListResponse {
  items: AutomationWorkflowResponse[];
  total: number;
  skip: number;
  limit: number;
}

export type AutomationExecutionStatus =
  | "pending"
  | "running"
  | "completed"
  | "failed"
  | "cancelled"
  | "awaiting_approval";

export type RiskLevel = "low" | "medium" | "high" | "critical";

export interface AutomationExecutionResponse {
  id: string;
  organization_id: string;
  workflow_id: string;
  requested_by: string | null;
  status: AutomationExecutionStatus;
  risk_level: RiskLevel;
  trigger_event_id: string | null;
  error_message: string | null;
  requires_approval: boolean;
  approved_by: string | null;
  approved_at: string | null;
  started_at: string | null;
  completed_at: string | null;
  created_at: string;
}

export interface AutomationExecutionListResponse {
  items: AutomationExecutionResponse[];
  total: number;
  skip: number;
  limit: number;
}

export type LeadStatus = "new" | "contacted" | "qualified" | "lost" | "converted";

export interface DashboardLeadItem {
  id: string;
  organization_id: string;
  name: string;
  email: string | null;
  company: string | null;
  source: string | null;
  status: LeadStatus;
  created_at: string;
  updated_at: string;
}

export interface DashboardLeadListResponse {
  items: DashboardLeadItem[];
  total: number;
  skip: number;
  limit: number;
}

export type ProjectStatus =
  | "planning"
  | "active"
  | "on_hold"
  | "completed"
  | "cancelled";

export type ProjectPriority = "low" | "medium" | "high" | "urgent";

export interface DashboardProjectItem {
  id: string;
  organization_id: string;
  name: string;
  status: ProjectStatus;
  priority: ProjectPriority;
  start_date: string | null;
  due_date: string | null;
  created_at: string;
  updated_at: string;
}

export interface DashboardProjectListResponse {
  items: DashboardProjectItem[];
  total: number;
  skip: number;
  limit: number;
}
