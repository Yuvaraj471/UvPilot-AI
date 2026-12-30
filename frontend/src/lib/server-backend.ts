import "server-only";

import { createHmac } from "node:crypto";
import { isIP } from "node:net";
import { cookies } from "next/headers";
import { NextResponse } from "next/server";
import {
  getBackendApiBaseUrl,
  isProduction,
  ORG_COOKIE_NAME,
  SESSION_COOKIE_NAME,
  SESSION_MAX_AGE_SECONDS,
} from "@/lib/env";

const UUID_REGEX =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const REQUEST_ID_HEADER = "x-request-id";
const SAFE_REQUEST_ID_REGEX = /^[A-Za-z0-9._-]{1,64}$/;

function attachBackendRequestId(res: NextResponse, backendRes: Response): void {
  const requestId = backendRes.headers.get(REQUEST_ID_HEADER)?.trim();
  if (requestId && SAFE_REQUEST_ID_REGEX.test(requestId)) {
    res.headers.set("X-Request-ID", requestId);
  }
}

function attachRetryAfter(res: NextResponse, backendRes: Response): void {
  if (backendRes.status !== 429) return;
  const raw = backendRes.headers.get("retry-after")?.trim();
  if (raw && /^\d{1,6}$/.test(raw)) {
    res.headers.set("Retry-After", raw);
  }
}

export function isValidUuid(value: string | null | undefined): value is string {
  return typeof value === "string" && UUID_REGEX.test(value);
}

export async function getSessionToken(): Promise<string | null> {
  const store = await cookies();
  return store.get(SESSION_COOKIE_NAME)?.value ?? null;
}

export async function getActiveOrgIdCookie(): Promise<string | null> {
  const store = await cookies();
  const value = store.get(ORG_COOKIE_NAME)?.value ?? null;
  return isValidUuid(value) ? value : null;
}

export function attachSessionCookie(res: NextResponse, accessToken: string): void {
  res.cookies.set(SESSION_COOKIE_NAME, accessToken, {
    httpOnly: true,
    sameSite: "lax",
    secure: isProduction(),
    path: "/",
    maxAge: SESSION_MAX_AGE_SECONDS,
  });
}

export function clearAuthCookies(res: NextResponse): void {
  res.cookies.set(SESSION_COOKIE_NAME, "", {
    httpOnly: true,
    sameSite: "lax",
    secure: isProduction(),
    path: "/",
    maxAge: 0,
  });
  res.cookies.set(ORG_COOKIE_NAME, "", {
    httpOnly: true,
    sameSite: "lax",
    secure: isProduction(),
    path: "/",
    maxAge: 0,
  });
}

export function attachActiveOrgCookie(res: NextResponse, orgId: string): void {
  res.cookies.set(ORG_COOKIE_NAME, orgId, {
    httpOnly: true,
    sameSite: "lax",
    secure: isProduction(),
    path: "/",
    maxAge: 60 * 60 * 24 * 30,
  });
}

export interface BackendFetchOptions {
  method?: string;
  body?: unknown;
  token?: string | null;
  organizationId?: string | null;
  trustedClientIp?: string | null;
  signal?: AbortSignal;
}

export function buildSignedClientIpHeaders(
  clientIp: string | null | undefined,
  nowEpochSeconds?: number
): Record<string, string> {
  const secret = process.env.INTERNAL_PROXY_SECRET?.trim();
  const normalizedIp = clientIp?.trim();
  if (!secret || !normalizedIp || normalizedIp.length > 64 || isIP(normalizedIp) === 0) {
    return {};
  }
  const ts = Math.floor(nowEpochSeconds ?? Date.now() / 1000);
  const sig = createHmac("sha256", secret)
    .update(`${ts}:${normalizedIp}`)
    .digest("hex");
  return {
    "X-UvPilot-Client-IP": normalizedIp,
    "X-UvPilot-Client-TS": String(ts),
    "X-UvPilot-Client-Sig": sig,
  };
}

export async function fetchFastApi(
  path: string,
  options: BackendFetchOptions = {}
): Promise<Response> {
  const base = getBackendApiBaseUrl();
  const normalizedPath = path.startsWith("/") ? path : `/${path}`;
  const url = `${base}${normalizedPath}`;

  const headers = new Headers();
  headers.set("Accept", "application/json");

  if (options.token) {
    headers.set("Authorization", `Bearer ${options.token}`);
  }

  if (options.organizationId && isValidUuid(options.organizationId)) {
    headers.set("X-Organization-ID", options.organizationId);
  }

  const signedClientHeaders = buildSignedClientIpHeaders(options.trustedClientIp);
  for (const [key, value] of Object.entries(signedClientHeaders)) {
    headers.set(key, value);
  }

  let body: BodyInit | undefined;
  if (options.body !== undefined) {
    headers.set("Content-Type", "application/json");
    body = JSON.stringify(options.body);
  }

  return fetch(url, {
    method: options.method ?? "GET",
    headers,
    body,
    cache: "no-store",
    signal: options.signal,
  });
}

export async function relayBackendResponse(backendRes: Response): Promise<NextResponse> {
  if (backendRes.status === 204) {
    const res = new NextResponse(null, { status: 204 });
    attachBackendRequestId(res, backendRes);
    return res;
  }

  const contentType = backendRes.headers.get("content-type") ?? "";
  if (contentType.includes("application/json")) {
    const data = await backendRes.json();
    const res = NextResponse.json(data, { status: backendRes.status });
    attachBackendRequestId(res, backendRes);
    attachRetryAfter(res, backendRes);
    if (backendRes.status === 401) {
      clearAuthCookies(res);
    }
    return res;
  }

  const text = await backendRes.text();
  const res = NextResponse.json(
    { detail: text || backendRes.statusText || "Request failed." },
    { status: backendRes.status }
  );
  attachBackendRequestId(res, backendRes);
  attachRetryAfter(res, backendRes);
  if (backendRes.status === 401) {
    clearAuthCookies(res);
  }
  return res;
}

export function backendUnavailableResponse(): NextResponse {
  return NextResponse.json(
    {
      detail:
        "Unable to reach the UvPilot-AI backend service. Confirm the FastAPI server is running and try again.",
    },
    { status: 503 }
  );
}
