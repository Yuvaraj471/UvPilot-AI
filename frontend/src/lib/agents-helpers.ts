import type { MemberRole } from "../types/api";
import type {
  FinanceAgentRequest,
  LeadAgentRequest,
  OperationsAgentRequest,
  ProjectAgentRequest,
  SpecializedAgentSlug,
} from "../types/agents";

export const MAX_AGENT_DATE_RANGE_DAYS = 366;
export const MIN_LEAD_ENQUIRY_LENGTH = 10;
export const MAX_LEAD_ENQUIRY_LENGTH = 5000;

const UUID_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const ISO_DATE_PATTERN = /^(\d{4})-(\d{2})-(\d{2})$/;

/**
 * Mirrors app/api/v1/agents.py require_roles(...) declarations.
 * Informational only: the backend remains the authoritative enforcement point.
 */
export const SPECIALIZED_AGENT_ALLOWED_ROLES: Record<
  SpecializedAgentSlug,
  readonly MemberRole[]
> = {
  lead: ["owner", "admin", "manager"],
  project: ["owner", "admin", "manager", "staff"],
  finance: ["owner", "admin", "manager"],
  operations: ["owner", "admin", "manager"],
};

export function isSpecializedAgentSlug(
  value: string | null | undefined
): value is SpecializedAgentSlug {
  return (
    value === "lead" ||
    value === "project" ||
    value === "finance" ||
    value === "operations"
  );
}

export function canUseSpecializedAgent(
  slug: SpecializedAgentSlug,
  role: MemberRole | null | undefined
): boolean {
  if (!role) return false;
  return SPECIALIZED_AGENT_ALLOWED_ROLES[slug].includes(role);
}

export function isValidUuidString(value: string): boolean {
  return UUID_PATTERN.test(value.trim());
}

function parseIsoDateUtcMs(raw: string): number | null {
  const match = ISO_DATE_PATTERN.exec(raw.trim());
  if (!match) return null;
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  if (year < 1 || year > 9999 || month < 1 || month > 12 || day < 1 || day > 31) {
    return null;
  }
  const date = new Date(Date.UTC(year, month - 1, day));
  if (
    date.getUTCFullYear() !== year ||
    date.getUTCMonth() !== month - 1 ||
    date.getUTCDate() !== day
  ) {
    return null;
  }
  return date.getTime();
}

export type ValidationResult<T> =
  | { ok: true; payload: T }
  | { ok: false; error: string };

export function validateAgentDateRange(
  startDate: string,
  endDate: string,
  required: boolean
): ValidationResult<{ start_date?: string; end_date?: string }> {
  const start = startDate.trim();
  const end = endDate.trim();

  if (!start && !end) {
    if (required) {
      return { ok: false, error: "Select both a start date and an end date." };
    }
    return { ok: true, payload: {} };
  }

  if (!start || !end) {
    return {
      ok: false,
      error: "Both start date and end date must be provided together.",
    };
  }

  if (end === "9999-12-31") {
    return { ok: false, error: "End date is out of supported range." };
  }

  const startMs = parseIsoDateUtcMs(start);
  const endMs = parseIsoDateUtcMs(end);
  if (startMs === null || endMs === null) {
    return { ok: false, error: "Enter valid dates in YYYY-MM-DD format." };
  }

  if (startMs > endMs) {
    return { ok: false, error: "Start date cannot be after end date." };
  }

  const inclusiveDays = Math.round((endMs - startMs) / 86_400_000) + 1;
  if (inclusiveDays > MAX_AGENT_DATE_RANGE_DAYS) {
    return {
      ok: false,
      error: `Date range cannot exceed ${MAX_AGENT_DATE_RANGE_DAYS} days.`,
    };
  }

  return { ok: true, payload: { start_date: start, end_date: end } };
}

export function validateAndBuildLeadAgentRequest(input: {
  mode: "lead" | "enquiry";
  leadId: string;
  enquiry: string;
}): ValidationResult<LeadAgentRequest> {
  if (input.mode === "lead") {
    const trimmedLeadId = input.leadId.trim();
    if (!trimmedLeadId) {
      return { ok: false, error: "Select an organization lead to analyze." };
    }
    if (!isValidUuidString(trimmedLeadId)) {
      return { ok: false, error: "Selected lead ID is not a valid UUID." };
    }
    return { ok: true, payload: { lead_id: trimmedLeadId } };
  }

  const normalizedEnquiry = input.enquiry.trim();
  if (normalizedEnquiry.length < MIN_LEAD_ENQUIRY_LENGTH) {
    return {
      ok: false,
      error: `Enquiry text must contain at least ${MIN_LEAD_ENQUIRY_LENGTH} non-whitespace characters.`,
    };
  }
  if (normalizedEnquiry.length > MAX_LEAD_ENQUIRY_LENGTH) {
    return {
      ok: false,
      error: `Enquiry text cannot exceed ${MAX_LEAD_ENQUIRY_LENGTH} characters.`,
    };
  }
  return { ok: true, payload: { enquiry: normalizedEnquiry } };
}

export function validateAndBuildProjectAgentRequest(input: {
  projectId: string;
  useDateRange: boolean;
  startDate: string;
  endDate: string;
}): ValidationResult<ProjectAgentRequest> {
  const payload: ProjectAgentRequest = {};

  const trimmedProjectId = input.projectId.trim();
  if (trimmedProjectId) {
    if (!isValidUuidString(trimmedProjectId)) {
      return { ok: false, error: "Selected project ID is not a valid UUID." };
    }
    payload.project_id = trimmedProjectId;
  }

  if (input.useDateRange) {
    const rangeResult = validateAgentDateRange(
      input.startDate,
      input.endDate,
      true
    );
    if (!rangeResult.ok) return rangeResult;
    payload.start_date = rangeResult.payload.start_date;
    payload.end_date = rangeResult.payload.end_date;
  }

  return { ok: true, payload };
}

export function validateAndBuildFinanceAgentRequest(input: {
  startDate: string;
  endDate: string;
}): ValidationResult<FinanceAgentRequest> {
  const rangeResult = validateAgentDateRange(
    input.startDate,
    input.endDate,
    true
  );
  if (!rangeResult.ok) return rangeResult;
  return {
    ok: true,
    payload: {
      start_date: rangeResult.payload.start_date!,
      end_date: rangeResult.payload.end_date!,
    },
  };
}

export function validateAndBuildOperationsAgentRequest(input: {
  useDateRange: boolean;
  startDate: string;
  endDate: string;
}): ValidationResult<OperationsAgentRequest> {
  if (!input.useDateRange) {
    return { ok: true, payload: {} };
  }
  const rangeResult = validateAgentDateRange(
    input.startDate,
    input.endDate,
    true
  );
  if (!rangeResult.ok) return rangeResult;
  return {
    ok: true,
    payload: {
      start_date: rangeResult.payload.start_date,
      end_date: rangeResult.payload.end_date,
    },
  };
}

export type AgentErrorKind =
  | "quota_exceeded"
  | "quota_unavailable"
  | "provider_unavailable"
  | "provider_error"
  | "forbidden"
  | "unauthorized"
  | "not_found"
  | "validation"
  | "network"
  | "unknown";

export interface ClassifiedAgentError {
  kind: AgentErrorKind;
  title: string;
  message: string;
  retryAfterSeconds: number | null;
}

export function classifyAgentApiError(input: {
  status: number | null;
  message: string;
  retryAfterSeconds?: number | null;
}): ClassifiedAgentError {
  const retryAfter =
    typeof input.retryAfterSeconds === "number" &&
    Number.isFinite(input.retryAfterSeconds) &&
    input.retryAfterSeconds > 0
      ? Math.round(input.retryAfterSeconds)
      : null;

  const fallbackMsg = input.message.trim() || "Unable to complete AI analysis.";

  switch (input.status) {
    case 401:
      return {
        kind: "unauthorized",
        title: "Session expired",
        message: "Your session has expired. Please sign in again.",
        retryAfterSeconds: null,
      };
    case 403:
      return {
        kind: "forbidden",
        title: "Access restricted",
        message:
          fallbackMsg ||
          "Your workspace role does not have permission to run this AI agent.",
        retryAfterSeconds: null,
      };
    case 404:
      return {
        kind: "not_found",
        title: "Record not found",
        message:
          fallbackMsg ||
          "The selected record was not found in the active organization.",
        retryAfterSeconds: null,
      };
    case 422:
      return {
        kind: "validation",
        title: "Invalid analysis request",
        message: fallbackMsg,
        retryAfterSeconds: null,
      };
    case 429: {
      const waitNote =
        retryAfter !== null && !/wait\s+\d+/i.test(fallbackMsg)
          ? ` Wait approximately ${retryAfter} seconds before retrying.`
          : "";
      return {
        kind: "quota_exceeded",
        title: "AI quota or rate limit reached",
        message: `${fallbackMsg}${waitNote}`,
        retryAfterSeconds: retryAfter,
      };
    }
    case 503:
      if (/quota\s+service|redis/i.test(fallbackMsg)) {
        return {
          kind: "quota_unavailable",
          title: "AI quota service unavailable",
          message:
            "AI quota enforcement is temporarily unavailable (fail-closed protection active). No AI request was sent. Please try again shortly.",
          retryAfterSeconds: null,
        };
      }
      return {
        kind: "provider_unavailable",
        title: "AI service temporarily unavailable",
        message: fallbackMsg,
        retryAfterSeconds: null,
      };
    case 502:
    case 504:
      return {
        kind: "provider_error",
        title: "AI provider error",
        message: fallbackMsg,
        retryAfterSeconds: null,
      };
    case 0:
      return {
        kind: "network",
        title: "Network error",
        message: fallbackMsg,
        retryAfterSeconds: null,
      };
    default:
      return {
        kind: "unknown",
        title: "Could not run AI agent",
        message: fallbackMsg,
        retryAfterSeconds: null,
      };
  }
}
