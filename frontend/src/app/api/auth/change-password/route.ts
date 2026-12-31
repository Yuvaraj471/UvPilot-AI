import { NextRequest, NextResponse } from "next/server";
import {
  AUTH_BODY_LIMIT_BYTES,
  enforceRateLimit,
  enforceSameOrigin,
  getTrustedClientIp,
  RATE_LIMIT_RULES,
  readBoundedJson,
} from "@/lib/request-security";
import {
  backendUnavailableResponse,
  clearAuthCookies,
  fetchFastApi,
  getSessionToken,
  relayBackendResponse,
} from "@/lib/server-backend";

export async function POST(request: NextRequest) {
  const originError = enforceSameOrigin(request);
  if (originError) return originError;

  const rateLimitError = enforceRateLimit(
    request,
    RATE_LIMIT_RULES.changePassword
  );
  if (rateLimitError) return rateLimitError;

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

  const currentPassword =
    typeof rawBody?.current_password === "string"
      ? rawBody.current_password
      : "";
  const newPassword =
    typeof rawBody?.new_password === "string" ? rawBody.new_password : "";

  if (!currentPassword || currentPassword.length > 128) {
    return NextResponse.json(
      { detail: "Current password is required." },
      { status: 400 }
    );
  }

  if (
    newPassword.length < 8 ||
    newPassword.length > 128 ||
    newPassword.trim().length === 0
  ) {
    return NextResponse.json(
      {
        detail: "New password must be between 8 and 128 non-blank characters.",
      },
      { status: 400 }
    );
  }

  if (currentPassword === newPassword) {
    return NextResponse.json(
      { detail: "New password must be different from your current password." },
      { status: 400 }
    );
  }

  try {
    const backendRes = await fetchFastApi("/auth/change-password", {
      method: "POST",
      token,
      body: {
        current_password: currentPassword,
        new_password: newPassword,
      },
      trustedClientIp: getTrustedClientIp(request),
    });

    if (backendRes.status === 401) {
      const res = NextResponse.json(
        { detail: "Your session has expired. Please sign in again." },
        { status: 401 }
      );
      clearAuthCookies(res);
      return res;
    }

    if (!backendRes.ok) {
      return relayBackendResponse(backendRes);
    }

    const payload = await backendRes.json();
    const res = NextResponse.json(payload, { status: 200 });
    clearAuthCookies(res);
    return res;
  } catch {
    return backendUnavailableResponse();
  }
}
