import type { MemberRole } from "../types/api";

export const DEFAULT_MAX_JSON_PREVIEW_CHARS = 16_000;

export interface SafeJsonPreview {
  text: string;
  truncated: boolean;
  isEmpty: boolean;
  error: boolean;
}

/**
 * Safely serialize arbitrary JSON-like execution/config payloads for read-only display.
 * Prevents unbounded DOM expansion and handles null, undefined, or circular values safely.
 */
export function formatSafeJsonPreview(
  value: unknown,
  maxChars = DEFAULT_MAX_JSON_PREVIEW_CHARS
): SafeJsonPreview {
  if (value === null || value === undefined) {
    return { text: "", truncated: false, isEmpty: true, error: false };
  }

  let serialized: string;
  try {
    if (typeof value === "string") {
      serialized = value;
    } else {
      const seen = new WeakSet<object>();
      serialized = JSON.stringify(
        value,
        (_key, val: unknown) => {
          if (typeof val === "object" && val !== null) {
            if (seen.has(val)) return "[Circular]";
            seen.add(val);
          }
          return val;
        },
        2
      );
    }
  } catch {
    return {
      text: "Unable to format payload for display.",
      truncated: false,
      isEmpty: false,
      error: true,
    };
  }

  if (!serialized || serialized === "{}" || serialized === "[]") {
    return { text: serialized || "", truncated: false, isEmpty: true, error: false };
  }

  const safeLimit =
    Number.isFinite(maxChars) && maxChars >= 64
      ? Math.floor(maxChars)
      : DEFAULT_MAX_JSON_PREVIEW_CHARS;

  if (serialized.length > safeLimit) {
    return {
      text: `${serialized.slice(0, safeLimit)}\n… [truncated for display]`,
      truncated: true,
      isEmpty: false,
      error: false,
    };
  }

  return { text: serialized, truncated: false, isEmpty: false, error: false };
}

/**
 * Return a compact 8-character identifier suitable for tables and headers.
 */
export function formatShortExecutionId(id: string | null | undefined): string {
  if (!id || typeof id !== "string") return "—";
  const trimmed = id.trim();
  if (!trimmed) return "—";
  return trimmed.length > 8 ? trimmed.slice(0, 8) : trimmed;
}

/**
 * Matches backend require_roles("owner", "admin", "manager") for workflow management,
 * execution retries, cancellations, and approval decisions.
 */
export function canManageAutomations(role: MemberRole | null | undefined): boolean {
  return role === "owner" || role === "admin" || role === "manager";
}

export function canDecideApprovals(role: MemberRole | null | undefined): boolean {
  return canManageAutomations(role);
}
