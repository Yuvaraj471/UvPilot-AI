import { NextRequest, NextResponse } from "next/server";
import {
  enforceSameOrigin,
  PROXY_BODY_LIMIT_BYTES,
  readBoundedJson,
} from "@/lib/request-security";
import {
  backendUnavailableResponse,
  fetchFastApi,
  getActiveOrgIdCookie,
  getSessionToken,
  isValidUuid,
  relayBackendResponse,
} from "@/lib/server-backend";

const ALLOWED_ROOT_SEGMENTS = new Set([
  "organizations",
  "clients",
  "leads",
  "projects",
  "tasks",
  "invoices",
  "expenses",
  "payments",
  "automations",
  "analytics",
  "agents",
]);

const ALLOWED_AGENT_SLUGS = new Set([
  "lead",
  "project",
  "finance",
  "operations",
]);

function isSafeSegment(segment: string): boolean {
  return (
    segment.length > 0 &&
    segment.length <= 128 &&
    !segment.includes("..") &&
    !segment.includes("\\") &&
    !segment.includes("/") &&
    /^[a-zA-Z0-9._-]+$/.test(segment)
  );
}

async function handleProxy(
  request: NextRequest,
  context: { params: Promise<{ path: string[] }> }
) {
  const originError = enforceSameOrigin(request);
  if (originError) return originError;

  const { path } = await context.params;
  if (!path || path.length === 0) {
    return NextResponse.json({ detail: "API path is required." }, { status: 400 });
  }

  // Narrowly allow only GET /health/ready (intentionally unauthenticated, org-independent).
  if (path.length === 2 && path[0] === "health" && path[1] === "ready") {
    if (request.method !== "GET") {
      return NextResponse.json(
        { detail: "Method not allowed." },
        { status: 405, headers: { Allow: "GET" } }
      );
    }

    try {
      const backendRes = await fetchFastApi("/health/ready", { method: "GET" });
      return relayBackendResponse(backendRes);
    } catch {
      return backendUnavailableResponse();
    }
  }

  const token = await getSessionToken();
  if (!token) {
    return NextResponse.json(
      { detail: "Authentication required." },
      { status: 401 }
    );
  }

  if (!ALLOWED_ROOT_SEGMENTS.has(path[0]) || !path.every(isSafeSegment)) {
    return NextResponse.json({ detail: "Disallowed API route." }, { status: 403 });
  }

  if (path[0] === "agents") {
    if (path.length !== 2 || !ALLOWED_AGENT_SLUGS.has(path[1])) {
      return NextResponse.json({ detail: "Disallowed API route." }, { status: 403 });
    }
    if (request.method !== "POST") {
      return NextResponse.json(
        { detail: "Method not allowed." },
        { status: 405, headers: { Allow: "POST" } }
      );
    }
  }

  const search = request.nextUrl.search;
  const backendPath = `/${path.join("/")}${search}`;

  const headerOrgId = request.headers.get("X-Organization-ID");
  const cookieOrgId = await getActiveOrgIdCookie();
  const orgId = isValidUuid(headerOrgId) ? headerOrgId : cookieOrgId;

  let body: unknown = undefined;
  if (request.method !== "GET" && request.method !== "HEAD" && request.method !== "DELETE") {
    const bodyResult = await readBoundedJson(request, PROXY_BODY_LIMIT_BYTES, {
      allowEmpty: true,
    });
    if (!bodyResult.ok) return bodyResult.response;
    body = bodyResult.data;
  }

  try {
    const backendRes = await fetchFastApi(backendPath, {
      method: request.method,
      token,
      organizationId: orgId,
      body,
    });
    return relayBackendResponse(backendRes);
  } catch {
    return backendUnavailableResponse();
  }
}

export const GET = handleProxy;
export const POST = handleProxy;
export const PUT = handleProxy;
export const PATCH = handleProxy;
export const DELETE = handleProxy;
