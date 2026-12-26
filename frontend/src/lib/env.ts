/**
 * Centralized environment constants.
 * Never expose secrets or backend URLs unnecessarily to the browser.
 */

export const SESSION_COOKIE_NAME = "uvpilot_session";
export const ORG_COOKIE_NAME = "uvpilot_org_id";
// Matches backend ACCESS_TOKEN_EXPIRE_MINUTES=30
export const SESSION_MAX_AGE_SECONDS = 30 * 60;

export function getBackendApiBaseUrl(): string {
  const baseUrl = (process.env.API_BASE_URL ?? "http://127.0.0.1:8000").replace(
    /\/+$/,
    ""
  );
  const prefix = (process.env.API_V1_PREFIX ?? "/api/v1").replace(/\/+$/, "");
  const normalizedPrefix = prefix.startsWith("/") ? prefix : `/${prefix}`;
  return `${baseUrl}${normalizedPrefix}`;
}

export function getPublicGoogleClientId(): string | null {
  const value = process.env.NEXT_PUBLIC_GOOGLE_CLIENT_ID?.trim();
  return value && value.length > 0 ? value : null;
}

export function isProduction(): boolean {
  return process.env.NODE_ENV === "production";
}
