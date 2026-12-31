import { NextRequest, NextResponse } from "next/server";
import {
  AUTH_BODY_LIMIT_BYTES,
  enforceSameOrigin,
  getTrustedClientIp,
  readBoundedJson,
} from "@/lib/request-security";
import {
  backendUnavailableResponse,
  clearAuthCookies,
  fetchFastApi,
  getActiveOrgIdCookie,
  getSessionToken,
  relayBackendResponse,
} from "@/lib/server-backend";

export async function GET() {
  const token = await getSessionToken();
  if (!token) {
    return NextResponse.json(
      { detail: "Authentication required." },
      { status: 401 }
    );
  }

  try {
    const backendRes = await fetchFastApi("/auth/me", {
      method: "GET",
      token,
    });

    if (!backendRes.ok) {
      if (backendRes.status === 401) {
        const res = NextResponse.json(
          { detail: "Your session has expired. Please sign in again." },
          { status: 401 }
        );
        clearAuthCookies(res);
        return res;
      }
      return relayBackendResponse(backendRes);
    }

    const user = await backendRes.json();
    const activeOrgId = await getActiveOrgIdCookie();
    return NextResponse.json({ user, active_org_id: activeOrgId }, { status: 200 });
  } catch {
    return backendUnavailableResponse();
  }
}

export async function PATCH(request: NextRequest) {
  const originError = enforceSameOrigin(request);
  if (originError) return originError;

  const token = await getSessionToken();
  if (!token) {
    return NextResponse.json(
      { detail: "Authentication required." },
      { status: 401 }
    );
  }

  const bodyResult = await readBoundedJson(request, AUTH_BODY_LIMIT_BYTES);
  if (!bodyResult.ok) return bodyResult.response;

  const rawBody =
    bodyResult.data && typeof bodyResult.data === "object"
      ? (bodyResult.data as Record<string, unknown>)
      : null;

  if (!rawBody || !("display_name" in rawBody)) {
    return NextResponse.json(
      { detail: "display_name is required." },
      { status: 400 }
    );
  }

  const rawDisplayName = rawBody.display_name;
  let displayName: string | null = null;
  if (rawDisplayName !== null) {
    if (typeof rawDisplayName !== "string") {
      return NextResponse.json(
        { detail: "Display name must be a string or null." },
        { status: 400 }
      );
    }
    const trimmed = rawDisplayName.trim();
    if (trimmed.length > 120) {
      return NextResponse.json(
        { detail: "Display name must be at most 120 characters." },
        { status: 400 }
      );
    }
    displayName = trimmed.length > 0 ? trimmed : null;
  }

  try {
    const backendRes = await fetchFastApi("/auth/me", {
      method: "PATCH",
      token,
      body: { display_name: displayName },
      trustedClientIp: getTrustedClientIp(request),
    });

    if (!backendRes.ok) {
      if (backendRes.status === 401) {
        const res = NextResponse.json(
          { detail: "Your session has expired. Please sign in again." },
          { status: 401 }
        );
        clearAuthCookies(res);
        return res;
      }
      return relayBackendResponse(backendRes);
    }

    const user = await backendRes.json();
    const activeOrgId = await getActiveOrgIdCookie();
    return NextResponse.json({ user, active_org_id: activeOrgId }, { status: 200 });
  } catch {
    return backendUnavailableResponse();
  }
}
