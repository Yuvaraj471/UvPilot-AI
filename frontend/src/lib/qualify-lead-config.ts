import type { LeadResponse } from "../types/crm";
import type { QualifyLeadAiActionConfig } from "../types/automations";

const UUID_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const ALLOWED_QUALIFY_LEAD_KEYS = new Set(["action", "lead_id"]);

export function isValidLeadUuid(raw: string): boolean {
  return UUID_PATTERN.test(raw.trim());
}

export interface ParsedQualifyLeadConfig {
  leadId: string;
  warning: string | null;
}

export type QualifyLeadValidationResult =
  | { ok: true; config: QualifyLeadAiActionConfig }
  | { ok: false; error: string };

/**
 * Parse an existing workflow_config into a safe leadId draft.
 */
export function parseQualifyLeadConfigFromWorkflow(
  workflowConfig: Record<string, unknown> | null | undefined
): ParsedQualifyLeadConfig {
  if (!workflowConfig || typeof workflowConfig !== "object") {
    return {
      leadId: "",
      warning:
        "This workflow's saved lead qualification configuration is incomplete. Select a lead before saving.",
    };
  }

  const issues: string[] = [];
  const unexpectedKeys = Object.keys(workflowConfig).filter(
    (key) => !ALLOWED_QUALIFY_LEAD_KEYS.has(key)
  );
  if (unexpectedKeys.length > 0) {
    issues.push(
      `unsupported field${unexpectedKeys.length === 1 ? "" : "s"} (${unexpectedKeys.join(", ")}) will be removed on save`
    );
  }

  const rawLeadId = workflowConfig.lead_id;
  if (typeof rawLeadId === "string" && isValidLeadUuid(rawLeadId)) {
    return {
      leadId: rawLeadId.trim(),
      warning:
        issues.length > 0
          ? `The saved lead qualification configuration needs attention: ${issues.join("; ")}.`
          : null,
    };
  }

  issues.push("selected lead ID is missing or invalid");
  return {
    leadId: "",
    warning: `The saved lead qualification configuration needs attention: ${issues.join("; ")}.`,
  };
}

/**
 * Strictly validate a lead selection and emit the exact backend-compatible
 * QualifyLeadAiActionConfig payload with no extra keys.
 */
export function validateAndBuildQualifyLeadConfig(
  leadId: string
): QualifyLeadValidationResult {
  const trimmed = leadId.trim();
  if (!trimmed) {
    return { ok: false, error: "Select a lead from this organization." };
  }
  if (!isValidLeadUuid(trimmed)) {
    return { ok: false, error: "Selected lead ID must be a valid UUID." };
  }
  return {
    ok: true,
    config: {
      action: "qualify_lead_ai",
      lead_id: trimmed,
    },
  };
}

/**
 * Checks whether a lead has at least one non-blank structured field
 * (`source` or `company`) required by the backend qualify_lead_ai executor
 * since free-text `lead.notes` is excluded.
 */
export function hasStructuredQualificationContext(
  lead: Pick<LeadResponse, "source" | "company"> | null | undefined
): boolean {
  if (!lead) return false;
  const hasSource =
    typeof lead.source === "string" && lead.source.trim().length > 0;
  const hasCompany =
    typeof lead.company === "string" && lead.company.trim().length > 0;
  return hasSource || hasCompany;
}

export function formatQualifyLeadOption(
  lead: Pick<LeadResponse, "name" | "company" | "source" | "status">
): string {
  const meta: string[] = [lead.status];
  if (lead.company?.trim()) {
    meta.push(lead.company.trim());
  } else if (lead.source?.trim()) {
    meta.push(`source: ${lead.source.trim()}`);
  } else {
    meta.push("no company/source");
  }
  return `${lead.name} (${meta.join(" · ")})`;
}
