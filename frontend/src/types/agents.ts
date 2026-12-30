/**
 * Exact TypeScript mirrors of FastAPI specialized AI agent Pydantic schemas.
 * Source of truth:
 * - E:\UvPilot-AI\app\schemas\agent.py
 * - E:\UvPilot-AI\app\schemas\ai.py
 * - E:\UvPilot-AI\app\api\v1\agents.py
 */

import type { AgentAnalysisResponse } from "./dashboard";

export type { AgentAnalysisResponse };

export type SpecializedAgentSlug = "lead" | "project" | "finance" | "operations";

export type LeadPriority = "hot" | "warm" | "cold";

export interface LeadClassificationResponse {
  priority: LeadPriority;
  reasoning: string;
  confidence: number;
}

export type LeadAgentRequest =
  | { lead_id: string; enquiry?: never }
  | { enquiry: string; lead_id?: never };

export interface ProjectAgentRequest {
  project_id?: string;
  start_date?: string;
  end_date?: string;
}

export interface FinanceAgentRequest {
  start_date: string;
  end_date: string;
}

export interface OperationsAgentRequest {
  start_date?: string;
  end_date?: string;
}

export interface LeadAgentResponse {
  agent: "lead";
  organization_id: string;
  lead_id: string | null;
  classification: LeadClassificationResponse;
}

export interface SpecializedAgentResponse {
  agent: "project" | "finance" | "operations";
  organization_id: string;
  scope: Record<string, unknown>;
  analysis: AgentAnalysisResponse;
}

/**
 * Exact mirror of FastAPI AIInsightsUsageResponse
 * (app/services/ai_usage_service.py).
 * Endpoint: GET /api/v1/analytics/insights/usage (owner/admin/manager only).
 */
export interface AIInsightsUsageResponse {
  organization_id: string;
  date: string; // UTC YYYY-MM-DD
  generations: number;
  cache_hits: number;
  cache_misses: number;
  quota_rejections: number;
  last_generated_at: string | null;
  last_cache_hit_at: string | null;
  daily_limit: number;
}
