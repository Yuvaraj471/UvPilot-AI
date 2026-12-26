import { NextRequest, NextResponse } from "next/server";
import {
  AUTH_BODY_LIMIT_BYTES,
  enforceSameOrigin,
  readBoundedJson,
} from "@/lib/request-security";
import {
  attachActiveOrgCookie,
  backendUnavailableResponse,
  fetchFastApi,
  getSessionToken,
  isValidUuid,
} from "@/lib/server-backend";

export async function POST(request: NextRequest) {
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

  const body =
    bodyResult.data && typeof bodyResult.data === "object"
      ? (bodyResult.data as { organization_id?: unknown })
      : {};

  const orgId = typeof body.organization_id === "string" ? body.organization_id : null;
  if (!isValidUuid(orgId)) {
    return NextResponse.json(
      { detail: "A valid organization ID is required." },
      { status: 422 }
    );
  }

  // Verify the authenticated user is an active member before persisting the cookie
  try {
    const verifyRes = await fetchFastApi(`/organizations/${orgId}`, {
      method: "GET",
      token,
      organizationId: orgId,
    });

    if (!verifyRes.ok) {
      return NextResponse.json(
        { detail: "You do not have access to this organization." },
        { status: verifyRes.status }
      );
    }

    const org = await verifyRes.json();
    const res = NextResponse.json({ organization: org }, { status: 200 });
    attachActiveOrgCookie(res, orgId);
    return res;
  } catch {
    return backendUnavailableResponse();
  }
}
