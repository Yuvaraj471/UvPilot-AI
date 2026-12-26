import { NextRequest, NextResponse } from "next/server";
import { enforceSameOrigin } from "@/lib/request-security";
import { clearAuthCookies } from "@/lib/server-backend";

export async function POST(request: NextRequest) {
  const originError = enforceSameOrigin(request);
  if (originError) return originError;

  const res = NextResponse.json({
    authenticated: false,
    message: "You have been signed out from this browser.",
  });
  clearAuthCookies(res);
  return res;
}
