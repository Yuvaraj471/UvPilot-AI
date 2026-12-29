/**
 * Static, source-verified capability catalog for UvPilot-AI's five AI agents
 * and related AI/event workflow foundations.
 *
 * Source of truth: Phase 1 read-only audit of E:\UvPilot-AI\app\*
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
  | "standalone_graph"
  | "unwired_dispatcher";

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
      "No approval workflow required because the agent cannot modify records or execute operations.",
    businessPurpose:
      "Generates an on-demand plain-language executive briefing across financial, CRM lead, project, and task performance for a chosen date range.",
    supportedCapabilities: [
      "Exposed over HTTP at GET /api/v1/analytics/insights and already used inside the authenticated dashboard.",
      "Summarizes period revenue, expenses, net cash flow, lead conversion, project status, and task completion.",
      "Returns structured findings, practical recommendations, and a confidence score between 0.0 and 1.0.",
      "Treats supplied business metrics strictly as data and never writes to the database.",
    ],
    limitations: [
      "Does not see individual client, lead, invoice, project, task, or team-member records.",
      "Does not receive prior-period comparisons, historical trend series, or automation/approval logs.",
      "Results are generated on demand and are not persisted to run history.",
      "Upstream Gemini/network failures are not yet mapped to dedicated 502/503 responses and surface as HTTP 500.",
      "No date-range length cap or request rate limit is enforced on the endpoint yet.",
    ],
  },
  {
    slug: "lead",
    name: "Lead Agent",
    shortLabel: "Leads",
    category: "crm",
    availability: "backend_foundation",
    availabilityLabel: "Backend foundation",
    accessMode: "classification_only",
    accessModeLabel: "Classification only",
    modelProvider: "Google Gemini (structured output)",
    httpEndpoint: null,
    allowedRoles: [],
    backendModule: "app/agents/lead_agent.py",
    inputContract:
      "Raw enquiry string passed to run_lead_agent(enquiry). LeadClassificationRequest (10–5,000 chars) exists in app/schemas/ai.py but is not mounted on a router.",
    outputSchema: "LeadClassificationResponse (priority: hot | warm | cold, reasoning, confidence)",
    dataAccess: "None. Accepts raw enquiry text only and does not query CRM leads or clients.",
    approvalPolicy:
      "Classification only with no write actions. No approval policy is attached.",
    businessPurpose:
      "Evaluates customer enquiry text for buying intent and urgency to classify leads as hot, warm, or cold.",
    supportedCapabilities: [
      "Thin Python wrapper delegating to classify_lead_enquiry in app/services/ai_service.py.",
      "Produces structured priority (hot, warm, or cold), reasoning, and confidence score via Gemini.",
      "Prompt instructs the model to ignore instructions embedded inside enquiry text.",
    ],
    limitations: [
      "Not exposed through any HTTP endpoint and not integrated with live CRM lead workflows.",
      "Does not persist lead scores, update lead statuses, or trigger follow-up actions.",
      "No dedicated tool calling or customer-history lookup is implemented.",
      "Cannot be invoked from the authenticated web application today.",
    ],
  },
  {
    slug: "project",
    name: "Project Agent",
    shortLabel: "Projects",
    category: "projects",
    availability: "backend_foundation",
    availabilityLabel: "Backend foundation",
    accessMode: "read_only_analysis",
    accessModeLabel: "Read-only analysis",
    modelProvider: "Google Gemini (structured output)",
    httpEndpoint: null,
    allowedRoles: [],
    backendModule: "app/agents/project_agent.py",
    inputContract: "Caller-supplied context string passed to run_project_agent(context).",
    outputSchema: "AgentAnalysisResponse (summary, findings, recommendations, confidence)",
    dataAccess: "None. No database context-builder service exists for this agent.",
    approvalPolicy:
      "Read-only analysis only; prompt prohibits inventing data and performs no mutations.",
    businessPurpose:
      "Reviews project progress, delayed or overdue tasks, upcoming deadlines, delivery risks, and bottlenecks.",
    supportedCapabilities: [
      "Uses the shared LangChain structured-output runner in app/agents/base.py.",
      "Returns structured summary, findings, recommendations, and confidence score when called from Python.",
    ],
    limitations: [
      "Not exposed through any HTTP endpoint.",
      "No backend service currently gathers live project or task records to feed this agent.",
      "No tool-calling layer or run-history persistence exists.",
      "Cannot be invoked from the authenticated web application today.",
    ],
  },
  {
    slug: "finance",
    name: "Finance Agent",
    shortLabel: "Finance",
    category: "finance",
    availability: "backend_foundation",
    availabilityLabel: "Backend foundation",
    accessMode: "read_only_analysis",
    accessModeLabel: "Read-only analysis",
    modelProvider: "Google Gemini (structured output)",
    httpEndpoint: null,
    allowedRoles: [],
    backendModule: "app/agents/finance_agent.py",
    inputContract: "Caller-supplied context string passed to run_finance_agent(context).",
    outputSchema: "AgentAnalysisResponse (summary, findings, recommendations, confidence)",
    dataAccess: "None. No database context-builder service exists for this agent.",
    approvalPolicy:
      "Read-only analysis only; prompt explicitly forbids executing transactions or modifying financial records.",
    businessPurpose:
      "Reviews revenue and payment status, overdue invoices, expense patterns, budget utilization, and financial risks.",
    supportedCapabilities: [
      "Uses the shared LangChain structured-output runner in app/agents/base.py.",
      "Returns structured summary, findings, recommendations, and confidence score when called from Python.",
      "Instructs the model never to assume missing figures or currencies.",
    ],
    limitations: [
      "Not exposed through any HTTP endpoint.",
      "No backend service currently gathers live invoice, payment, or expense records to feed this agent.",
      "Does not create invoices, record payments, void expenses, or execute transactions.",
      "Cannot be invoked from the authenticated web application today.",
    ],
  },
  {
    slug: "operations",
    name: "Operations Agent",
    shortLabel: "Operations",
    category: "operations",
    availability: "backend_foundation",
    availabilityLabel: "Backend foundation",
    accessMode: "read_only_analysis",
    accessModeLabel: "Read-only analysis",
    modelProvider: "Google Gemini (structured output)",
    httpEndpoint: null,
    allowedRoles: [],
    backendModule: "app/agents/operations_agent.py",
    inputContract: "Caller-supplied context string passed to run_operations_agent(context).",
    outputSchema: "AgentAnalysisResponse (summary, findings, recommendations, confidence)",
    dataAccess: "None. No database context-builder service exists for this agent.",
    approvalPolicy:
      "Read-only analysis only; prompt forbids modifying employee records or executing business operations.",
    businessPurpose:
      "Analyzes team workload, task distribution, pending or delayed activities, bottlenecks, and workflow efficiency.",
    supportedCapabilities: [
      "Uses the shared LangChain structured-output runner in app/agents/base.py.",
      "Returns structured summary, findings, recommendations, and confidence score when called from Python.",
      "Instructs the model not to make unsupported judgments about employee performance.",
    ],
    limitations: [
      "Not exposed through any HTTP endpoint.",
      "No backend service currently aggregates team workload or assignment data for this agent.",
      "Does not reassign tasks, modify member records, or trigger automations.",
      "Cannot be invoked from the authenticated web application today.",
    ],
  },
] as const;

export const WORKFLOW_INTELLIGENCE_STATUS: readonly WorkflowReadinessItem[] = [
  {
    id: "lead-qualification-graph",
    name: "Lead Qualification Graph (LangGraph)",
    status: "standalone_graph",
    statusLabel: "Standalone backend graph",
    kindLabel: "AI classification workflow",
    backendModule: "app/graph/lead_qualification_graph.py",
    summary:
      "Compiles a LangGraph state machine that classifies an enquiry with Gemini and routes deterministically to a static follow-up recommendation.",
    details: [
      "Flow: START → classify_lead (Gemini) → route_by_priority → handle_hot_lead / handle_warm_lead / handle_cold_lead → END.",
      "Handlers return hard-coded recommendation text for hot, warm, and cold leads without mutating database records.",
    ],
    limitations: [
      "Not exposed over HTTP and not invoked anywhere inside the running FastAPI application.",
      "Does not update CRM lead statuses, send notifications, or create automation executions.",
    ],
  },
  {
    id: "business-event-dispatch",
    name: "Business Event Automation Triggers",
    status: "unwired_dispatcher",
    statusLabel: "Dispatcher not yet wired",
    kindLabel: "Operational automation",
    backendModule: "app/services/event_trigger_service.py",
    summary:
      "Event schemas and an idempotent dispatcher exist to queue automation executions for active event-based workflows, separate from the read-only AI agents.",
    details: [
      "Defined event types: lead.created, client.created, project.created, task.completed, invoice.created, payment.received.",
      "Action policies cover send_notification (high risk, human approval required) and read_business_data (low risk, no approval required).",
      "Only scheduled workflows are dispatched automatically every 60 seconds via APScheduler; queued runs await a background execution runner.",
    ],
    limitations: [
      "dispatch_business_event is not currently called by CRM, Projects/Tasks, or Finance services.",
      "Approval decisions move high-risk runs to pending status without executing workflow actions yet.",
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
