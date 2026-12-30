import { NextRequest, NextResponse } from "next/server";
import {
  enforceRateLimit,
  enforceSameOrigin,
  getTrustedClientIp,
  GOOGLE_AUTH_BODY_LIMIT_BYTES,
  RATE_LIMIT_RULES,
  readBoundedJson,
} from "@/lib/request-security";
import {
  attachSessionCookie,
  backendUnavailableResponse,
  fetchFastApi,
  relayBackendResponse,
} from "@/lib/server-backend";

export async function POST(request: NextRequest) {
  const originError = enforceSameOrigin(request);
  if (originError) return originError;

  const rateLimitError = enforceRateLimit(request, RATE_LIMIT_RULES.google);
  if (rateLimitError) return rateLimitError;

  const bodyResult = await readBoundedJson(request, GOOGLE_AUTH_BODY_LIMIT_BYTES);
  if (!bodyResult.ok) return bodyResult.response;

  try {
    const backendRes = await fetchFastApi("/auth/google", {
      method: "POST",
      body: bodyResult.data,
      trustedClientIp: getTrustedClientIp(request),
    });

    if (!backendRes.ok) {
      return relayBackendResponse(backendRes);
    }

    const data = (await backendRes.json()) as { access_token?: string };
    if (!data.access_token) {
      return NextResponse.json(
        { detail: "Authentication service did not return a valid session." },
        { status: 502 }
      );
    }

    const res = NextResponse.json({ authenticated: true }, { status: 200 });
    attachSessionCookie(res, data.access_token);
    return res;
  } catch {
    return backendUnavailableResponse();
  }
}
