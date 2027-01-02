export interface FinancialMetric {
  currency: "INR";
  collected_revenue: number;
  invoiced_revenue: number;
  outstanding_balance: number;
  total_expenses: number;
  net_cash_flow: number;
}

export interface MonthlyCashPoint {
  month: string;
  collected: number;
  invoiced: number;
  expenses: number;
}

export interface InvoiceItem {
  id: string;
  client: string;
  issueDate: string;
  dueDate: string;
  amount: number;
  paidAmount: number;
  status: "paid" | "overdue" | "sent" | "partial";
}

export interface LeadItem {
  id: string;
  name: string;
  company: string;
  city: string;
  status: "new" | "contacted" | "qualified" | "lost" | "converted";
  priority: "hot" | "warm" | "cold";
  value: number;
  source: string;
  updatedAt: string;
}

export interface ProjectItem {
  id: string;
  name: string;
  client: string;
  owner: string;
  status: "active" | "completed" | "overdue";
  progress: number;
  dueDate: string;
  openTasks: number;
  overdueTasks: number;
}

export interface AutomationWorkflowItem {
  id: string;
  name: string;
  action: "send_notification" | "read_business_data";
  trigger_type: "event" | "scheduled" | "manual";
  scheduleLabel: string;
  risk_level: "high" | "low";
  requires_approval: boolean;
  is_active: boolean;
  lastStatus:
    | "completed"
    | "awaiting_approval"
    | "running"
    | "pending"
    | "cancelled";
  lastRun: string;
  triggerEventId: string;
}

export interface AgentProfile {
  id: string;
  name: string;
  availability: "api_connected" | "backend_only";
  availabilityLabel: string;
  responsibility: string;
  dataUsed: string;
  helpsWith: string[];
  limitations: string;
  sampleNote: string;
}

export interface LeadGraphSample {
  id: "hot" | "warm" | "cold";
  label: string;
  channel: string;
  enquiry: string;
  priority: "hot" | "warm" | "cold";
  confidence: number;
  reasoning: string;
  recommendation: string;
  handlerLabel: string;
  nextAction: string;
}

export const SHOWCASE_ORG = {
  name: "Kaveri Home & Living",
  location: "Bengaluru, India",
  idShort: "org_7f3c…b914",
  period: "Q3 FY27 · Oct 1 – Dec 26",
  role: "owner",
};

export const TRUST_STRIPS = [
  {
    title: "Multi-tenant isolation",
    detail: "Every record stays scoped to its organization account.",
  },
  {
    title: "Role-based access",
    detail: "Distinct permissions for owner, admin, manager, and staff.",
  },
  {
    title: "Policy-gated approvals",
    detail: "Backend rules pause high-risk actions for peer review.",
  },
  {
    title: "Read-only AI guardrails",
    detail: "Agent prompts forbid altering records or transactions.",
  },
  {
    title: "Audited execution logs",
    detail: "Backend records approvals, rejections, and run steps.",
  },
];

export const BUSINESS_PROBLEMS = [
  {
    problem: "Enquiries buried in inboxes",
    solution:
      "Capture leads, update stages, and convert enquiries into customers in one workspace. Automated AI urgency scoring exists in the backend and is not yet connected to a CRM HTTP endpoint.",
    module: "CRM — Leads & Customers",
    availability: "live" as const,
    availabilityLabel: "Live in app",
  },
  {
    problem: "Late project handoffs",
    solution:
      "Track active projects, assigned owners, and overdue tasks together before delays affect delivery.",
    module: "Projects & Tasks",
    availability: "live" as const,
    availabilityLabel: "Live in app",
  },
  {
    problem: "Unclear cash-flow status",
    solution:
      "Review invoiced revenue, collected payments, expenses, and pending balances in one ledger (INR default for Indian organizations).",
    module: "Invoices, Expenses & Payments",
    availability: "live" as const,
    availabilityLabel: "Live in app",
  },
  {
    problem: "Uncontrolled automation risk",
    solution:
      "Automate routine read checks while holding external notifications behind server-side human approval rules.",
    module: "Automations & Approvals",
    availability: "live" as const,
    availabilityLabel: "Live in app",
  },
];

export const FINANCIAL_METRIC_INR: FinancialMetric = {
  currency: "INR",
  collected_revenue: 1248000,
  invoiced_revenue: 1465000,
  outstanding_balance: 217000,
  total_expenses: 712000,
  net_cash_flow: 536000,
};

export const MONTHLY_CASH_SERIES: MonthlyCashPoint[] = [
  { month: "Jul", collected: 325000, invoiced: 380000, expenses: 215000 },
  { month: "Aug", collected: 368000, invoiced: 420000, expenses: 228000 },
  { month: "Sep", collected: 392000, invoiced: 445000, expenses: 232000 },
  { month: "Oct", collected: 418000, invoiced: 490000, expenses: 238000 },
  { month: "Nov", collected: 442000, invoiced: 515000, expenses: 241000 },
  { month: "Dec", collected: 388000, invoiced: 460000, expenses: 233000 },
];

export const INVOICES_DATA: InvoiceItem[] = [
  {
    id: "INV-2026-084",
    client: "Deccan Craft Retailers",
    issueDate: "10 Nov",
    dueDate: "10 Dec",
    amount: 125000,
    paidAmount: 0,
    status: "overdue",
  },
  {
    id: "INV-2026-089",
    client: "Malabar Linen House",
    issueDate: "18 Nov",
    dueDate: "18 Dec",
    amount: 92000,
    paidAmount: 0,
    status: "overdue",
  },
  {
    id: "INV-2026-092",
    client: "Indiranagar Design Studio",
    issueDate: "04 Dec",
    dueDate: "03 Jan",
    amount: 250000,
    paidAmount: 185000,
    status: "partial",
  },
  {
    id: "INV-2026-094",
    client: "Narmada Kitchens",
    issueDate: "09 Dec",
    dueDate: "08 Jan",
    amount: 165000,
    paidAmount: 165000,
    status: "paid",
  },
];

export const AI_OVERVIEW_INSIGHT = {
  summary:
    "Net INR cash flow stands at ₹5,36,000 for the period (₹12,48,000 collected vs. ₹7,12,000 expenses). Outstanding balances total ₹2,17,000, concentrated across two overdue wholesale accounts.",
  findings: [
    "Lead conversion reached 31.8% (14 converted out of 44 tracked enquiries), driven primarily by repeat retail restock requests.",
    "One store-fixture project currently holds 3 overdue tasks, while the remaining two active deliveries are progressing smoothly.",
    "External overdue payment reminders are held in awaiting_approval so a second manager can confirm prior wire receipts first.",
  ],
  recommendations: [
    "Follow up manually on INV-2026-084 (₹1,25,000) and INV-2026-089 (₹92,000), both past their Net-30 due dates.",
    "Review task workload on the Koramangala Store Fixture Rollout before the next supplier dispatch window.",
    "Confirm bank credits before a peer admin or manager approves the queued reminder notification workflow.",
  ],
  confidence: 0.91,
};

export const LEADS_DATA: LeadItem[] = [
  {
    id: "LD-409",
    name: "Ananya Deshmukh",
    company: "Deccan Craft Retailers",
    city: "Pune",
    status: "qualified",
    priority: "hot",
    value: 250000,
    source: "Wholesale Form",
    updatedAt: "18m ago",
  },
  {
    id: "LD-408",
    name: "Rohan Kulkarni",
    company: "Malabar Linen House",
    city: "Kochi",
    status: "converted",
    priority: "hot",
    value: 185000,
    source: "Inbound Email",
    updatedAt: "2h ago",
  },
  {
    id: "LD-407",
    name: "Meera Subramanian",
    company: "Saffron Table Co.",
    city: "Chennai",
    status: "contacted",
    priority: "warm",
    value: 125000,
    source: "Trade Referral",
    updatedAt: "5h ago",
  },
  {
    id: "LD-406",
    name: "Vikram Malhotra",
    company: "Aravalli Provisioners",
    city: "Jaipur",
    status: "new",
    priority: "warm",
    value: 78000,
    source: "Website Enquiry",
    updatedAt: "1d ago",
  },
  {
    id: "LD-405",
    name: "Neha Chatterjee",
    company: "Veda Living Blog",
    city: "Kolkata",
    status: "contacted",
    priority: "cold",
    value: 45000,
    source: "Catalog Request",
    updatedAt: "2d ago",
  },
];

export const PROJECTS_DATA: ProjectItem[] = [
  {
    id: "PRJ-118",
    name: "Koramangala Store Fixture Rollout",
    client: "Indiranagar Design Studio",
    owner: "S. Nair",
    status: "overdue",
    progress: 72,
    dueDate: "22 Dec",
    openTasks: 6,
    overdueTasks: 3,
  },
  {
    id: "PRJ-119",
    name: "Q4 Retail Display Refresh",
    client: "Narmada Kitchens",
    owner: "R. Joshi",
    status: "active",
    progress: 86,
    dueDate: "09 Jan",
    openTasks: 4,
    overdueTasks: 0,
  },
  {
    id: "PRJ-120",
    name: "Pune Wholesale Onboarding Pack",
    client: "Deccan Craft Retailers",
    owner: "M. Iyer",
    status: "active",
    progress: 64,
    dueDate: "18 Jan",
    openTasks: 7,
    overdueTasks: 2,
  },
  {
    id: "PRJ-114",
    name: "Festive Inventory Reconciliation",
    client: "Kaveri Home Internal",
    owner: "K. Rao",
    status: "completed",
    progress: 100,
    dueDate: "04 Dec",
    openTasks: 0,
    overdueTasks: 0,
  },
];

export const AUTOMATIONS_DATA: AutomationWorkflowItem[] = [
  {
    id: "WF-01",
    name: "Overdue Invoice Reminder Notification",
    action: "send_notification",
    trigger_type: "scheduled",
    scheduleLabel: "Daily · 09:00 UTC check",
    risk_level: "high",
    requires_approval: true,
    is_active: true,
    lastStatus: "awaiting_approval",
    lastRun: "14m ago",
    triggerEventId: "evt_sched_inv_20261226",
  },
  {
    id: "WF-02",
    name: "Weekly Operations Summary Read",
    action: "read_business_data",
    trigger_type: "scheduled",
    scheduleLabel: "Every Monday · 07:30 UTC",
    risk_level: "low",
    requires_approval: false,
    is_active: true,
    lastStatus: "completed",
    lastRun: "3d ago",
    triggerEventId: "evt_sched_ops_w52",
  },
  {
    id: "WF-03",
    name: "Customer Follow-Up Alert",
    action: "send_notification",
    trigger_type: "event",
    scheduleLabel: "Sample event-triggered alert",
    risk_level: "high",
    requires_approval: true,
    is_active: true,
    lastStatus: "completed",
    lastRun: "2h ago",
    triggerEventId: "evt_lead_ld408_sample",
  },
  {
    id: "WF-04",
    name: "On-Demand Ledger Review",
    action: "read_business_data",
    trigger_type: "manual",
    scheduleLabel: "Started by manager or admin",
    risk_level: "low",
    requires_approval: false,
    is_active: false,
    lastStatus: "pending",
    lastRun: "5d ago",
    triggerEventId: "evt_manual_fin_881a",
  },
];

export const LEAD_GRAPH_SAMPLES: LeadGraphSample[] = [
  {
    id: "hot",
    label: "Bulk Store Order",
    channel: "Wholesale Form",
    enquiry:
      "We operate 3 homeware stores in Pune and need ₹2,50,000 worth of ceramic dinner sets before January 20. Please share bulk pricing and dispatch timelines.",
    priority: "hot",
    confidence: 0.94,
    reasoning:
      "Clear multi-store order intent, concrete ₹2,50,000 budget, and a firm delivery deadline within 30 days.",
    recommendation:
      "Assign to a manager for same-day follow-up with wholesale pricing and transport schedule.",
    handlerLabel: "Priority Follow-Up",
    nextAction: "Route to high-priority queue with suggested reply steps.",
  },
  {
    id: "warm",
    label: "Seasonal Assortment",
    channel: "Inbound Email",
    enquiry:
      "Hello — we are reviewing suppliers for our summer tabletop collection in Chennai and would like your catalog and minimum order quantities.",
    priority: "warm",
    confidence: 0.86,
    reasoning:
      "Strong retail fit with an upcoming buying cycle, though unit quantities and purchase date are not confirmed yet.",
    recommendation:
      "Share the catalog with MOQ details and schedule a follow-up call next week.",
    handlerLabel: "Guided Nurture",
    nextAction: "Place in warm follow-up path with catalog reminder.",
  },
  {
    id: "cold",
    label: "General Info Request",
    channel: "Website Contact",
    enquiry:
      "I am writing a blog post about Indian home decor stores and wanted to know if you share product photos or store stories.",
    priority: "cold",
    confidence: 0.92,
    reasoning:
      "Editorial enquiry without buying authority, store order intent, or wholesale requirement.",
    recommendation:
      "Keep sales capacity focused on buyers and reply politely with standard brand assets.",
    handlerLabel: "Low-Touch Response",
    nextAction: "Log enquiry and keep out of urgent sales queues.",
  },
];

export const SPECIALIZED_AGENTS: AgentProfile[] = [
  {
    id: "lead",
    name: "Lead Agent",
    availability: "api_connected",
    availabilityLabel: "API connected",
    responsibility:
      "Classifies customer enquiries as hot, warm, or cold using structured lead context.",
    dataUsed: "Structured status, source, and company fields (free-text notes excluded).",
    helpsWith: [
      "Prioritizing time-sensitive buyer requests",
      "Explaining why an enquiry fits a priority level",
      "Suggesting practical next follow-up steps",
    ],
    limitations:
      "Read-only advisor for owner, admin, and manager roles. Never sends replies, edits leads, or quotes pricing.",
    sampleNote: "Flags urgent ₹2,50,000 multi-store order for same-day manager follow-up.",
  },
  {
    id: "project",
    name: "Project Agent",
    availability: "api_connected",
    availabilityLabel: "API connected",
    responsibility:
      "Reviews project progress, deadlines, and overdue tasks to surface delivery risks.",
    dataUsed: "Project progress, due dates, task statuses, and priorities.",
    helpsWith: [
      "Spotting delayed milestones early",
      "Highlighting overdue task clusters",
      "Recommending practical delivery adjustments",
    ],
    limitations:
      "Read-only advisor across all roles. Does not reassign staff, edit tasks, or change schedules.",
    sampleNote: "Highlights 3 overdue fixture tasks holding up the Koramangala rollout.",
  },
  {
    id: "finance",
    name: "Finance Agent",
    availability: "api_connected",
    availabilityLabel: "API connected",
    responsibility:
      "Analyzes revenue, payment status, overdue invoices, and expenses by currency.",
    dataUsed: "Date-bounded financial totals, invoices, expenses, and payments.",
    helpsWith: [
      "Surfacing overdue receivables and cash-flow risk",
      "Reviewing spending patterns across expense categories",
      "Highlighting practical cost-control checks",
    ],
    limitations:
      "Read-only advisor for owner, admin, and manager roles. Never converts currencies or executes transactions.",
    sampleNote: "Notes ₹2,17,000 outstanding across two overdue wholesale invoices.",
  },
  {
    id: "operations",
    name: "Operations Agent",
    availability: "api_connected",
    availabilityLabel: "API connected",
    responsibility:
      "Evaluates team workload, pending activities, and bottlenecks across daily operations.",
    dataUsed: "Task distribution, delayed queues, and workflow execution backlog.",
    helpsWith: [
      "Identifying uneven task distribution",
      "Flagging stalled operational queues",
      "Suggesting practical workflow improvements",
    ],
    limitations:
      "Read-only advisor for owner, admin, and manager roles. Does not alter employee records or trigger jobs.",
    sampleNote: "Flags concentrated fulfillment tasks ahead of weekly dispatch cutoffs.",
  },
  {
    id: "insights",
    name: "Insights Agent",
    availability: "api_connected",
    availabilityLabel: "Featured · Live API",
    responsibility:
      "Synthesizes calculated analytics across finance, leads, projects, and tasks into clear briefings.",
    dataUsed: "Aggregate analytics totals for your selected date range.",
    helpsWith: [
      "Summarizing overall business performance in plain language",
      "Connecting revenue, expense, and conversion trends",
      "Returning structured findings with a confidence score",
    ],
    limitations:
      "On-demand executive briefing via GET /api/v1/analytics/insights. Read-only and never modifies records.",
    sampleNote: "Connects ₹5,36,000 net cash flow with receivable follow-up priorities.",
  },
];

export const ROLE_PERMISSIONS = [
  {
    capability: "Read analytics, CRM, projects, tasks & finance",
    owner: true,
    admin: true,
    manager: true,
    staff: true,
  },
  {
    capability: "Create & update clients, leads, projects & invoices",
    owner: true,
    admin: true,
    manager: true,
    staff: false,
  },
  {
    capability: "Create automation workflows & request executions",
    owner: true,
    admin: true,
    manager: true,
    staff: false,
  },
  {
    capability: "Approve or reject another user's high-risk execution",
    owner: true,
    admin: true,
    manager: true,
    staff: false,
  },
  {
    capability: "Delete CRM and project records",
    owner: true,
    admin: true,
    manager: false,
    staff: false,
  },
  {
    capability: "Invite organization members",
    owner: true,
    admin: true,
    manager: false,
    staff: false,
  },
  {
    capability: "Invite or manage other administrators",
    owner: true,
    admin: false,
    manager: false,
    staff: false,
  },
  {
    capability: "Deactivate organization",
    owner: true,
    admin: false,
    manager: false,
    staff: false,
  },
];

export const WHO_ITS_FOR = [
  {
    title: "Small Retail Businesses",
    description:
      "Manage store orders, wholesale enquiries, supplier bills, and project tasks without juggling disconnected spreadsheets.",
  },
  {
    title: "Wholesale & Distribution Teams",
    description:
      "Track high-value buyer enquiries, Net-30 invoice collections in INR, and overdue receivables in one shared workspace.",
  },
  {
    title: "Growing Service Operators",
    description:
      "Coordinate client projects, assign tasks across roles, and keep external notifications behind manager approval.",
  },
];
