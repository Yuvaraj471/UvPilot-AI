import { NextResponse } from "next/server";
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
