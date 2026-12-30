import { NextRequest } from "next/server";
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
    RATE_LIMIT_RULES.resendVerification
  );
  if (rateLimitError) return rateLimitError;

  const bodyResult = await readBoundedJson(request, AUTH_BODY_LIMIT_BYTES);
  if (!bodyResult.ok) return bodyResult.response;

  try {
    const backendRes = await fetchFastApi("/auth/resend-verification", {
      method: "POST",
      body: bodyResult.data,
      trustedClientIp: getTrustedClientIp(request),
    });
    return relayBackendResponse(backendRes);
  } catch {
    return backendUnavailableResponse();
  }
}
