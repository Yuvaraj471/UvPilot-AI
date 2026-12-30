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
  fetchFastApi,
  relayBackendResponse,
} from "@/lib/server-backend";

export async function POST(request: NextRequest) {
  const originError = enforceSameOrigin(request);
  if (originError) return originError;

  const rateLimitError = enforceRateLimit(
    request,
    RATE_LIMIT_RULES.resetPassword
  );
  if (rateLimitError) return rateLimitError;

  const bodyResult = await readBoundedJson(request, AUTH_BODY_LIMIT_BYTES);
  if (!bodyResult.ok) return bodyResult.response;

  const rawBody =
    bodyResult.data && typeof bodyResult.data === "object"
      ? (bodyResult.data as Record<string, unknown>)
      : null;

  const token = typeof rawBody?.token === "string" ? rawBody.token.trim() : "";
  const newPassword =
    typeof rawBody?.new_password === "string" ? rawBody.new_password : "";

  if (!token || token.length > 256) {
    return NextResponse.json(
      { detail: "A valid password reset token is required." },
      { status: 400 }
    );
  }

  if (
    newPassword.length < 8 ||
    newPassword.length > 128 ||
    newPassword.trim().length === 0
  ) {
    return NextResponse.json(
      { detail: "Password must be between 8 and 128 non-blank characters." },
      { status: 400 }
    );
  }

  try {
    const backendRes = await fetchFastApi("/auth/reset-password", {
      method: "POST",
      body: { token, new_password: newPassword },
      trustedClientIp: getTrustedClientIp(request),
    });
    return relayBackendResponse(backendRes);
  } catch {
    return backendUnavailableResponse();
  }
}
