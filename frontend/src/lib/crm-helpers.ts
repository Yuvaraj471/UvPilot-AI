import type { MemberRole } from "../types/api";
import type { LeadStatus } from "../types/crm";

export type CrmTab = "leads" | "clients";

const ALL_LEAD_STATUSES: readonly LeadStatus[] = [
  "new",
  "contacted",
  "qualified",
  "lost",
  "converted",
];

export function parseCrmTab(raw: string | null | undefined): CrmTab {
  return raw === "clients" ? "clients" : "leads";
}

export function parseLeadStatus(raw: string | null | undefined): LeadStatus | "" {
  if (raw && (ALL_LEAD_STATUSES as readonly string[]).includes(raw)) {
    return raw as LeadStatus;
  }
  return "";
}

export function parseCrmPage(raw: string | null | undefined): number {
  const n = Number.parseInt(raw ?? "1", 10);
  return Number.isFinite(n) && n >= 1 ? n : 1;
}

export interface CrmListQueryInput {
  page: number;
  pageSize: number;
  search?: string | null;
  status?: LeadStatus | "" | null;
}

/**
 * Build URLSearchParams matching the exact FastAPI /leads and /clients list contracts:
 * skip, limit, optional search, and optional status (leads only).
 */
export function buildCrmListParams({
  page,
  pageSize,
  search,
  status,
}: CrmListQueryInput): string {
  const safePage = Number.isFinite(page) && page >= 1 ? Math.floor(page) : 1;
  const safeSize = Number.isFinite(pageSize) && pageSize >= 1 ? Math.floor(pageSize) : 20;
  const params = new URLSearchParams({
    skip: String((safePage - 1) * safeSize),
    limit: String(safeSize),
  });

  const trimmed = search?.trim();
  if (trimmed) {
    params.set("search", trimmed.slice(0, 150));
  }

  if (status && (ALL_LEAD_STATUSES as readonly string[]).includes(status)) {
    params.set("status", status);
  }

  return params.toString();
}

export interface CrmPermissions {
  canModify: boolean;
  canDelete: boolean;
  canQualifyWithAi: boolean;
}

export function getCrmPermissions(role: MemberRole | null | undefined): CrmPermissions {
  const canModify = role === "owner" || role === "admin" || role === "manager";
  const canDelete = role === "owner" || role === "admin";
  return {
    canModify,
    canDelete,
    canQualifyWithAi: canModify,
  };
}

export interface LeadAiLink {
  id: string;
  label: string;
  description: string;
  href: string;
}

export function buildLeadQualificationLinks(canQualifyWithAi: boolean): LeadAiLink[] {
  if (!canQualifyWithAi) return [];
  return [
    {
      id: "lead_agent",
      label: "Open Lead Agent",
      description: "Run an on-demand advisory assessment using structured lead fields.",
      href: "/app/insights?tab=agents",
    },
    {
      id: "qualify_lead_ai",
      label: "Configure qualify_lead_ai",
      description: "Create an approval-gated LangGraph workflow for this organization.",
      href: "/app/automations",
    },
  ];
}
