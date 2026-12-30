/**
 * Static, source-verified capability catalog for UvPilot-AI's five AI agents
 * and related AI/event workflow foundations.
 *
 * Source of truth: E:\UvPilot-AI\app\api\v1\agents.py, app\api\v1\analytics.py,
 * app\services\ai_agent_service.py, app\services\automation_executors.py,
 * app\services\automation_policy_service.py, and app\services\event_trigger_service.py.
 * Contains NO mock business data and NO invented endpoints or capabilities.
 */

export type AiAgentSlug =
  | "insights"
  | "lead"
  | "project"
  | "finance"
  | "operations";

export type AiAgentAvailability = "live_api" | "backend_foundation";

export type AiAgentAccessMode = "read_only_analysis" | "classification_only";

export type AiAgentCategory =
  | "intelligence"
  | "crm"
  | "projects"
  | "finance"
  | "operations";

export interface AiAgentCatalogEntry {
  slug: AiAgentSlug;
  name: string;
  shortLabel: string;
  category: AiAgentCategory;
  availability: AiAgentAvailability;
  availabilityLabel: string;
  accessMode: AiAgentAccessMode;
  accessModeLabel: string;
  modelProvider: string;
  /** Exact HTTP endpoint when exposed, or null when backend-only. */
  httpEndpoint: string | null;
  /** Exact backend roles permitted when exposed over HTTP. */
  allowedRoles: readonly string[];
  backendModule: string;
  inputContract: string;
  outputSchema: string;
  dataAccess: string;
  approvalPolicy: string;
  businessPurpose: string;
  supportedCapabilities: readonly string[];
  limitations: readonly string[];
}

export type WorkflowReadinessStatus =
  | "approval_required_action"
  | "service_wired";

export interface WorkflowReadinessItem {
  id: string;
  name: string;
  status: WorkflowReadinessStatus;
  statusLabel: string;
  kindLabel: string;
  backendModule: string;
  summary: string;
  details: readonly string[];
  limitations: readonly string[];
}

export const AI_AGENTS_CATALOG: readonly AiAgentCatalogEntry[] = [
  {
    slug: "insights",
    name: "Insights Agent",
    shortLabel: "Insights",
    category: "intelligence",
    availability: "live_api",
    availabilityLabel: "Available — Live API",
    accessMode: "read_only_analysis",
    accessModeLabel: "Read-only analysis",
    modelProvider: "Google Gemini (structured output)",
    httpEndpoint: "GET /api/v1/analytics/insights",
    allowedRoles: ["owner", "admin", "manager", "staff"],
    backendModule: "app/agents/insights_agent.py",
    inputContract:
      "Serialized JSON of BusinessAnalyticsResponse (financial, leads, projects, tasks) for the selected start_date and end_date.",
    outputSchema: "AgentAnalysisResponse (summary, findings, recommendations, confidence)",
    dataAccess:
      "Indirect, read-only period aggregates via analytics_service.get_business_analytics. Does not query individual records.",
    approvalPolicy:
      "No approval workflow required because the agent is strictly read-only and cannot modify records.",
    businessPurpose:
      "Generates an on-demand plain-language executive briefing across financial, CRM lead, project, and task performance for a chosen date range.",
    supportedCapabilities: [
      "Exposed over HTTP at GET /api/v1/analytics/insights via the authenticated Insights tab.",
      "Summarizes period revenue, expenses, net cash flow, lead conversion, project status, and task completion.",
      "Protected by per-user rate limiting, Redis-backed organization AI quotas, and bounded analytics caching.",
      "Maps Gemini rate-limit/timeout/unavailability failures to safe HTTP 429/502/503/504 responses.",
    ],
    limitations: [
      "Does not see individual client, lead, invoice, project, task, or team-member records.",
      "Does not receive prior-period comparisons, historical trend series, or automation/approval logs.",
      "Results are advisory recommendations and are not persisted to run history.",
      "Requires Redis quota service availability; fails closed with HTTP 503 if Redis is unreachable.",
    ],
  },
  {
    slug: "lead",
    name: "Lead Agent",
    shortLabel: "Leads",
    category: "crm",
    availability: "live_api",
    availabilityLabel: "Available — Live API",
    accessMode: "classification_only",
    accessModeLabel: "Advisory classification",
    modelProvider: "Google Gemini (structured output)",
    httpEndpoint: "POST /api/v1/agents/lead",
    allowedRoles: ["owner", "admin", "manager"],
    backendModule: "app/agents/lead_agent.py",
    inputContract:
      "LeadAgentRequest: provide exactly one of org-owned lead_id (UUID) or enquiry text (10–5,000 chars).",
    outputSchema:
      "LeadAgentResponse (agent, organization_id, lead_id, classification: priority hot|warm|cold, reasoning, confidence)",
    dataAccess:
      "Organization-scoped read-only lookup when lead_id is provided. Never updates CRM lead records.",
    approvalPolicy:
      "On-demand API is read-only/advisory. Automated runs via qualify_lead_ai require human approval (medium risk).",
    businessPurpose:
      "Evaluates a CRM lead or customer enquiry for buying intent and urgency to recommend hot, warm, or cold priority.",
    supportedCapabilities: [
      "Available interactively via POST /api/v1/agents/lead for owner, admin, and manager roles.",
      "Also wired to the approval-required qualify_lead_ai automation action via LangGraph.",
      "Protected by per-user rate limiting and single-point Redis AI quota enforcement.",
      "Free-text enquiry responses are intentionally not cached.",
    ],
    limitations: [
      "Advisory only — never updates lead statuses, assigns owners, or sends follow-ups automatically.",
      "Interactive enquiry mode warns users to avoid submitting personal contact details.",
      "Automation action qualify_lead_ai excludes free-text lead.notes and requires source or company.",
      "Requires Redis quota service availability; fails closed with HTTP 503 when unavailable.",
    ],
  },
  {
    slug: "project",
    name: "Project Agent",
    shortLabel: "Projects",
    category: "projects",
    availability: "live_api",
    availabilityLabel: "Available — Live API",
    accessMode: "read_only_analysis",
    accessModeLabel: "Read-only advisory",
    modelProvider: "Google Gemini (structured output)",
    httpEndpoint: "POST /api/v1/agents/project",
    allowedRoles: ["owner", "admin", "manager", "staff"],
    backendModule: "app/agents/project_agent.py",
    inputContract:
      "ProjectAgentRequest: optional project_id (UUID) and optional paired start_date/end_date (max 366 days).",
    outputSchema:
      "SpecializedAgentResponse (agent, organization_id, scope, analysis: AgentAnalysisResponse)",
    dataAccess:
      "Organization-scoped, PII-free aggregated project and task metrics built by ai_agent_service.",
    approvalPolicy:
      "Read-only advisory analysis; no approval required because no records are modified.",
    businessPurpose:
      "Reviews project progress, overdue tasks, status distributions, delivery risks, and bottlenecks across your organization or one project.",
    supportedCapabilities: [
      "Available interactively via POST /api/v1/agents/project for all active workspace roles.",
      "Supports filtering to a single organization project and/or a bounded date range (up to 366 days).",
      "Returns structured summary, findings, recommendations, and model-reported confidence.",
      "Protected by per-user rate limiting and Redis-backed AI quotas.",
    ],
    limitations: [
      "Advisory only — never modifies project statuses, deadlines, or task assignments.",
      "Does not persist analysis outputs to run history.",
      "Requires Redis quota service availability; fails closed with HTTP 503 when unavailable.",
    ],
  },
  {
    slug: "finance",
    name: "Finance Agent",
    shortLabel: "Finance",
    category: "finance",
    availability: "live_api",
    availabilityLabel: "Available — Live API",
    accessMode: "read_only_analysis",
    accessModeLabel: "Read-only advisory",
    modelProvider: "Google Gemini (structured output)",
    httpEndpoint: "POST /api/v1/agents/finance",
    allowedRoles: ["owner", "admin", "manager"],
    backendModule: "app/agents/finance_agent.py",
    inputContract:
      "FinanceAgentRequest: required start_date and end_date (ISO YYYY-MM-DD, max 366 days).",
    outputSchema:
      "SpecializedAgentResponse (agent, organization_id, scope, analysis: AgentAnalysisResponse)",
    dataAccess:
      "Organization-scoped, multi-currency, PII-free financial aggregates built by ai_agent_service.",
    approvalPolicy:
      "Read-only advisory analysis; explicitly forbidden from creating invoices, recording payments, or altering records.",
    businessPurpose:
      "Analyzes multi-currency revenue, payment collection, outstanding balances, expense patterns, and financial risks for a chosen date range.",
    supportedCapabilities: [
      "Available interactively via POST /api/v1/agents/finance for owner, admin, and manager roles.",
      "Analyzes currencies separately without assuming cross-currency conversion rates.",
      "Returns structured summary, findings, recommendations, and model-reported confidence.",
      "Protected by per-user rate limiting and Redis-backed AI quotas.",
    ],
    limitations: [
      "Advisory only — never creates invoices, records payments, voids expenses, or moves funds.",
      "Restricted to owner, admin, and manager roles (staff receives HTTP 403).",
      "Does not persist analysis outputs to run history.",
      "Requires Redis quota service availability; fails closed with HTTP 503 when unavailable.",
    ],
  },
  {
    slug: "operations",
    name: "Operations Agent",
    shortLabel: "Operations",
    category: "operations",
    availability: "live_api",
    availabilityLabel: "Available — Live API",
    accessMode: "read_only_analysis",
    accessModeLabel: "Read-only advisory",
    modelProvider: "Google Gemini (structured output)",
    httpEndpoint: "POST /api/v1/agents/operations",
    allowedRoles: ["owner", "admin", "manager"],
    backendModule: "app/agents/operations_agent.py",
    inputContract:
      "OperationsAgentRequest: optional paired start_date/end_date (ISO YYYY-MM-DD, max 366 days).",
    outputSchema:
      "SpecializedAgentResponse (agent, organization_id, scope, analysis: AgentAnalysisResponse)",
    dataAccess:
      "Organization-scoped operational workload and automation execution summary aggregates built by ai_agent_service.",
    approvalPolicy:
      "Read-only advisory analysis; never reassigns tasks, modifies members, or triggers automations.",
    businessPurpose:
      "Reviews operational workload, task backlog, automation execution health, and workflow bottlenecks.",
    supportedCapabilities: [
      "Available interactively via POST /api/v1/agents/operations for owner, admin, and manager roles.",
      "Accepts an optional bounded date range (up to 366 days).",
      "Returns structured summary, findings, recommendations, and model-reported confidence.",
      "Protected by per-user rate limiting and Redis-backed AI quotas.",
    ],
    limitations: [
      "Advisory only — never modifies team records, task assignments, or workflow states.",
      "Restricted to owner, admin, and manager roles (staff receives HTTP 403).",
      "Does not persist analysis outputs to run history.",
      "Requires Redis quota service availability; fails closed with HTTP 503 when unavailable.",
    ],
  },
] as const;

export const WORKFLOW_INTELLIGENCE_STATUS: readonly WorkflowReadinessItem[] = [
  {
    id: "lead-qualification-graph",
    name: "Lead Qualification Graph (qualify_lead_ai)",
    status: "approval_required_action",
    statusLabel: "Approval-required action",
    kindLabel: "Controlled LangGraph workflow",
    backendModule: "app/graph/lead_qualification_graph.py",
    summary:
      "Registered in the automation runner as qualify_lead_ai (medium risk, approval required). Classifies an organization lead with Gemini and stores an advisory recommendation without modifying the lead.",
    details: [
      "Flow: Human approval → Runner claim → Structured context load (status, source, company) → Single-point AI quota check → LangGraph classification → Advisory output persisted to execution logs.",
      "Free-text lead.notes, name, email, phone, and user IDs are excluded from Gemini input; leads lacking both source and company fail safely with insufficient_lead_context.",
    ],
    limitations: [
      "Never modifies CRM leads, sends notifications, or triggers follow-up workflows automatically.",
      "Exhausted AI quotas fail permanently (ai_quota_exceeded) to avoid retry storms within the same quota window; admins can retry manually after the window resets.",
    ],
  },
  {
    id: "business-event-dispatch",
    name: "Business Event Automation Triggers",
    status: "service_wired",
    statusLabel: "Service-wired (6 events)",
    kindLabel: "Operational automation",
    backendModule: "app/services/event_trigger_service.py",
    summary:
      "All six supported business event types are dispatched transactionally inside their owning backend services to queue matching active automation workflows.",
    details: [
      "Wired event types: lead.created, client.created (direct creation and lead conversion), project.created, task.completed (transition-only), invoice.created, and payment.received.",
      "Database event-execution creation is transactionally coupled to the owning business operation (commit=False) and deduplicated per (organization_id, workflow_id, trigger_event_id).",
      "Supported actions: read_business_data (low risk, no approval), qualify_lead_ai (medium risk, human approval required, advisory only), and send_notification (high risk, human approval required, opt-in SMTP).",
    ],
    limitations: [
      "Event execution guarantees atomic DB queueing, not exactly-once external side effects (SMTP delivery remains opt-in and at-least-once).",
      "All AI recommendations remain advisory only and require human review before taking business actions.",
    ],
  },
] as const;

export const AI_AGENT_CATALOG_SUMMARY = {
  totalAgents: AI_AGENTS_CATALOG.length,
  liveApiCount: AI_AGENTS_CATALOG.filter((a) => a.availability === "live_api")
    .length,
  backendFoundationCount: AI_AGENTS_CATALOG.filter(
    (a) => a.availability === "backend_foundation"
  ).length,
  writeEnabledCount: 0,
} as const;

const VALID_AGENT_SLUGS = new Set<AiAgentSlug>(
  AI_AGENTS_CATALOG.map((agent) => agent.slug)
);

export function parseAgentSlug(raw: string | null): AiAgentSlug | null {
  if (!raw) return null;
  const normalized = raw.trim().toLowerCase() as AiAgentSlug;
  return VALID_AGENT_SLUGS.has(normalized) ? normalized : null;
}

export function getAgentBySlug(
  slug: AiAgentSlug
): AiAgentCatalogEntry | undefined {
  return AI_AGENTS_CATALOG.find((agent) => agent.slug === slug);
}
