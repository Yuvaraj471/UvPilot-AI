import type { MemberRole } from "../types/api";
import type { AutomationExecutionSummaryResponse } from "../types/automations";
import type {
  BusinessAnalyticsResponse,
  FinancialMetric,
} from "../types/dashboard";

export type QuickActionIconKey =
  | "leads"
  | "projects"
  | "finance"
  | "insights"
  | "automations"
  | "approvals";

export interface QuickActionItem {
  id: string;
  label: string;
  description: string;
  href: string;
  icon: QuickActionIconKey;
}

/**
 * Return navigation quick actions for verified existing workspace routes,
 * respecting active member role permissions.
 */
export function buildQuickActions(canManage: boolean): QuickActionItem[] {
  const actions: QuickActionItem[] = [
    {
      id: "crm",
      label: "Clients & Leads",
      description: "Add leads or manage clients",
      href: "/app/crm",
      icon: "leads",
    },
    {
      id: "projects",
      label: "Projects & Tasks",
      description: "Create projects or assign work",
      href: "/app/projects",
      icon: "projects",
    },
    {
      id: "finance",
      label: "Invoices & Finance",
      description: "Draft invoices or record payments",
      href: "/app/finance",
      icon: "finance",
    },
    {
      id: "insights",
      label: "AI Agents",
      description: "Run read-only business briefings",
      href: "/app/insights",
      icon: "insights",
    },
  ];

  if (canManage) {
    actions.push(
      {
        id: "automations",
        label: "Automations",
        description: "Configure workflows & schedules",
        href: "/app/automations",
        icon: "automations",
      },
      {
        id: "approvals",
        label: "Approvals",
        description: "Review pending executions",
        href: "/app/approvals",
        icon: "approvals",
      }
    );
  }

  return actions;
}

export type AttentionSeverity = "accent" | "amber" | "crimson";

export interface AttentionItem {
  id: string;
  label: string;
  value: string;
  detail: string;
  href: string;
  cta: string;
  severity: AttentionSeverity;
}

export interface BuildAttentionInput {
  analytics: BusinessAnalyticsResponse | null;
  selectedMetric: FinancialMetric | null;
  pendingApprovalsCount: number | null;
  executionSummary: AutomationExecutionSummaryResponse | null;
  canViewApprovals: boolean;
  parseAmount: (value: string | number | null | undefined) => number;
  formatAmount: (value: string | number | null | undefined, currency: string) => string;
}

/**
 * Derive actionable "Work Requiring Attention" items strictly from real,
 * successfully loaded API payloads. Missing/failed inputs (null) are skipped
 * rather than rendered as fake zeros.
 */
export function buildAttentionItems({
  analytics,
  selectedMetric,
  pendingApprovalsCount,
  executionSummary,
  canViewApprovals,
  parseAmount,
  formatAmount,
}: BuildAttentionInput): AttentionItem[] {
  const items: AttentionItem[] = [];

  if (
    canViewApprovals &&
    typeof pendingApprovalsCount === "number" &&
    pendingApprovalsCount > 0
  ) {
    items.push({
      id: "pending_approvals",
      label: "Pending Approvals",
      value: String(pendingApprovalsCount),
      detail:
        pendingApprovalsCount === 1
          ? "1 workflow execution awaits human review"
          : `${pendingApprovalsCount} workflow executions await human review`,
      href: "/app/approvals",
      cta: "Review queue",
      severity: "accent",
    });
  }

  if (analytics && analytics.tasks.overdue_tasks > 0) {
    const count = analytics.tasks.overdue_tasks;
    items.push({
      id: "overdue_tasks",
      label: "Overdue Tasks",
      value: String(count),
      detail:
        count === 1
          ? "1 task past its due date in this period"
          : `${count} tasks past their due date in this period`,
      href: "/app/projects",
      cta: "View tasks",
      severity: "amber",
    });
  }

  if (analytics && analytics.projects.overdue_projects > 0) {
    const count = analytics.projects.overdue_projects;
    items.push({
      id: "overdue_projects",
      label: "Overdue Projects",
      value: String(count),
      detail:
        count === 1
          ? "1 project past its due date in this period"
          : `${count} projects past their due date in this period`,
      href: "/app/projects",
      cta: "View projects",
      severity: "amber",
    });
  }

  if (selectedMetric) {
    const outstanding = parseAmount(selectedMetric.outstanding_balance);
    if (Number.isFinite(outstanding) && outstanding > 0) {
      items.push({
        id: "outstanding_invoices",
        label: "Outstanding Balance",
        value: formatAmount(
          selectedMetric.outstanding_balance,
          selectedMetric.currency
        ),
        detail: `Unpaid balance on ${selectedMetric.currency} invoices in this period`,
        href: "/app/finance",
        cta: "Open finance",
        severity: "accent",
      });
    }
  }

  if (canViewApprovals && executionSummary) {
    const needsRetry = executionSummary.failed_retry_eligible;
    if (needsRetry > 0) {
      items.push({
        id: "failed_executions",
        label: "Failed Executions",
        value: String(needsRetry),
        detail:
          needsRetry === 1
            ? "1 failed automation run is eligible for retry"
            : `${needsRetry} failed automation runs are eligible for retry`,
        href: "/app/automations",
        cta: "Inspect runs",
        severity: "crimson",
      });
    }
  }

  return items;
}

export function isManagerRole(
  role: MemberRole | null | undefined,
  loadingRole: boolean
): boolean {
  return !loadingRole && (role === "owner" || role === "admin" || role === "manager");
}
