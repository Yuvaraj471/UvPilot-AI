import { ApiError, backendApi } from "@/lib/api-client";
import type {
  AutomationExecutionCancel,
  AutomationExecutionResponse,
  AutomationExecutionRetry,
  AutomationExecutionSummaryResponse,
  ReadinessResponse,
} from "@/types/automations";

export function fetchExecutionSummary(
  organizationId: string,
  signal?: AbortSignal
): Promise<AutomationExecutionSummaryResponse> {
  return backendApi<AutomationExecutionSummaryResponse>(
    "/automations/executions/summary",
    { organizationId, signal }
  );
}

export interface ReadinessFetchResult {
  httpStatus: number;
  data: ReadinessResponse;
}

function isReadinessResponse(value: unknown): value is ReadinessResponse {
  if (!value || typeof value !== "object") return false;
  const candidate = value as Record<string, unknown>;
  if (
    candidate.status !== "ready" &&
    candidate.status !== "degraded" &&
    candidate.status !== "not_ready"
  ) {
    return false;
  }
  const checks = candidate.checks;
  if (!checks || typeof checks !== "object") return false;
  const c = checks as Record<string, unknown>;
  return (
    (c.database === "available" || c.database === "unavailable") &&
    (c.scheduler === "running" || c.scheduler === "stopped") &&
    (c.automation_runner === "starting" ||
      c.automation_runner === "healthy" ||
      c.automation_runner === "degraded" ||
      c.automation_runner === "stale" ||
      c.automation_runner === "stopped" ||
      c.automation_runner === "unknown")
  );
}

/**
 * Fetches GET /api/backend/health/ready while preserving structured JSON
 * payloads returned with HTTP 503 ("not_ready"). Never leaks backend internals.
 */
export async function fetchReadiness(
  signal?: AbortSignal
): Promise<ReadinessFetchResult> {
  let response: Response;
  try {
    response = await fetch("/api/backend/health/ready", {
      method: "GET",
      headers: { Accept: "application/json" },
      credentials: "same-origin",
      cache: "no-store",
      signal,
    });
  } catch (err) {
    if (err instanceof DOMException && err.name === "AbortError") {
      throw err;
    }
    throw new ApiError(0, "Unable to reach the readiness endpoint.");
  }

  let payload: unknown = null;
  const contentType = response.headers.get("content-type") ?? "";
  if (contentType.includes("application/json")) {
    try {
      payload = await response.json();
    } catch {
      payload = null;
    }
  }

  if ((response.status === 200 || response.status === 503) && isReadinessResponse(payload)) {
    return { httpStatus: response.status, data: payload };
  }

  throw new ApiError(
    response.status,
    response.status >= 500
      ? "Readiness check is temporarily unavailable."
      : "Unable to verify system readiness."
  );
}

export function cancelAutomationExecution(
  executionId: string,
  organizationId: string,
  reason?: string | null,
  signal?: AbortSignal
): Promise<AutomationExecutionResponse> {
  const payload: AutomationExecutionCancel =
    reason !== undefined && reason !== null ? { reason } : {};
  return backendApi<AutomationExecutionResponse>(
    `/automations/executions/${executionId}/cancel`,
    {
      method: "POST",
      organizationId,
      body: payload,
      signal,
    }
  );
}

export function retryAutomationExecution(
  executionId: string,
  organizationId: string,
  reason?: string | null,
  signal?: AbortSignal
): Promise<AutomationExecutionResponse> {
  const payload: AutomationExecutionRetry =
    reason !== undefined && reason !== null ? { reason } : {};
  return backendApi<AutomationExecutionResponse>(
    `/automations/executions/${executionId}/retry`,
    {
      method: "POST",
      organizationId,
      body: payload,
      signal,
    }
  );
}
