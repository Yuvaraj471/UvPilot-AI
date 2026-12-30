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

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export async function POST(request: NextRequest) {
  const originError = enforceSameOrigin(request);
  if (originError) return originError;

  const rateLimitError = enforceRateLimit(
    request,
    RATE_LIMIT_RULES.forgotPassword
  );
  if (rateLimitError) return rateLimitError;

  const bodyResult = await readBoundedJson(request, AUTH_BODY_LIMIT_BYTES);
  if (!bodyResult.ok) return bodyResult.response;

  const rawBody =
    bodyResult.data && typeof bodyResult.data === "object"
      ? (bodyResult.data as Record<string, unknown>)
      : null;
  const email =
    typeof rawBody?.email === "string" ? rawBody.email.trim().toLowerCase() : "";

  if (!email || email.length > 254 || !EMAIL_PATTERN.test(email)) {
    return NextResponse.json(
      { detail: "Please enter a valid email address." },
      { status: 400 }
    );
  }

  try {
    const backendRes = await fetchFastApi("/auth/forgot-password", {
      method: "POST",
      body: { email },
      trustedClientIp: getTrustedClientIp(request),
    });
    return relayBackendResponse(backendRes);
  } catch {
    return backendUnavailableResponse();
  }
}
