import type { FastApiErrorPayload } from "@/types/api";

export class ApiError extends Error {
  status: number;
  payload: FastApiErrorPayload | null;
  retryAfterSeconds: number | null;

  constructor(
    status: number,
    message: string,
    payload: FastApiErrorPayload | null = null,
    retryAfterSeconds: number | null = null
  ) {
    super(message);
    this.name = "ApiError";
    this.status = status;
    this.payload = payload;
    this.retryAfterSeconds = retryAfterSeconds;
  }
}

export function extractApiErrorMessage(
  payload: FastApiErrorPayload | null,
  fallback: string
): string {
  if (!payload || !payload.detail) return fallback;

  if (typeof payload.detail === "string") {
    return payload.detail;
  }

  if (Array.isArray(payload.detail) && payload.detail.length > 0) {
    const first = payload.detail[0];
    if (first?.msg) {
      const field =
        Array.isArray(first.loc) && first.loc.length > 0
          ? String(first.loc[first.loc.length - 1])
          : null;
      return field && field !== "body" ? `${field}: ${first.msg}` : first.msg;
    }
  }

  return fallback;
}

type UnauthorizedHandler = () => void;
let onUnauthorizedHandler: UnauthorizedHandler | null = null;

export function setOnUnauthorizedHandler(handler: UnauthorizedHandler | null): void {
  onUnauthorizedHandler = handler;
}

export interface ApiRequestOptions {
  method?: "GET" | "POST" | "PUT" | "PATCH" | "DELETE";
  body?: unknown;
  organizationId?: string | null;
  signal?: AbortSignal;
  skipUnauthorizedRedirect?: boolean;
}

export async function apiRequest<T>(
  url: string,
  options: ApiRequestOptions = {}
): Promise<T> {
  const headers = new Headers();
  headers.set("Accept", "application/json");

  if (options.organizationId) {
    headers.set("X-Organization-ID", options.organizationId);
  }

  let body: BodyInit | undefined;
  if (options.body !== undefined) {
    headers.set("Content-Type", "application/json");
    body = JSON.stringify(options.body);
  }

  let response: Response;
  try {
    response = await fetch(url, {
      method: options.method ?? "GET",
      headers,
      body,
      credentials: "same-origin",
      cache: "no-store",
      signal: options.signal,
    });
  } catch (err) {
    if (err instanceof DOMException && err.name === "AbortError") {
      throw err;
    }
    throw new ApiError(
      0,
      "Network error while contacting the server. Please check your connection."
    );
  }

  if (response.status === 204) {
    return undefined as T;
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

  if (!response.ok) {
    const errorPayload =
      payload && typeof payload === "object" ? (payload as FastApiErrorPayload) : null;
    const message = extractApiErrorMessage(
      errorPayload,
      response.status === 401
        ? "Your session has expired. Please sign in again."
        : response.status === 403
          ? "You do not have permission to perform this action."
          : response.status >= 500
            ? `The server encountered a temporary error (${response.status}). Please try again.`
            : `Request failed (${response.status}).`
    );

    if (response.status === 401 && !options.skipUnauthorizedRedirect && onUnauthorizedHandler) {
      onUnauthorizedHandler();
    }

    const rawRetryAfter = response.headers.get("retry-after")?.trim();
    const parsedRetryAfter =
      rawRetryAfter && /^\d{1,6}$/.test(rawRetryAfter)
        ? Number.parseInt(rawRetryAfter, 10)
        : null;

    throw new ApiError(response.status, message, errorPayload, parsedRetryAfter);
  }

  return payload as T;
}

/**
 * Convenience helper for authenticated backend routes via the same-origin Next.js BFF proxy.
 */
export function backendApi<T>(
  v1Path: string,
  options: ApiRequestOptions = {}
): Promise<T> {
  const normalized = v1Path.startsWith("/") ? v1Path : `/${v1Path}`;
  return apiRequest<T>(`/api/backend${normalized}`, options);
}
