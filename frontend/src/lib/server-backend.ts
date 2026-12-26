import "server-only";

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
  signal?: AbortSignal;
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
    return new NextResponse(null, { status: 204 });
  }

  const contentType = backendRes.headers.get("content-type") ?? "";
  if (contentType.includes("application/json")) {
    const data = await backendRes.json();
    const res = NextResponse.json(data, { status: backendRes.status });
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
