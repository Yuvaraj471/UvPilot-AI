import "server-only";

import { NextRequest, NextResponse } from "next/server";

export const AUTH_BODY_LIMIT_BYTES = 16 * 1024; // 16 KB
export const GOOGLE_AUTH_BODY_LIMIT_BYTES = 32 * 1024; // 32 KB
export const PROXY_BODY_LIMIT_BYTES = 256 * 1024; // 256 KB

// Strict upper bound on tracked in-memory rate-limit buckets.
export const MAX_TRACKED_RATE_LIMIT_BUCKETS = 2000;
export const CAPACITY_RETRY_AFTER_SECONDS = 60;

export interface RateLimitRule {
  bucket: string;
  limit: number;
  windowMs: number;
}

export const RATE_LIMIT_RULES = {
  login: { bucket: "auth:login", limit: 10, windowMs: 5 * 60 * 1000 },
  register: { bucket: "auth:register", limit: 5, windowMs: 15 * 60 * 1000 },
  google: { bucket: "auth:google", limit: 10, windowMs: 5 * 60 * 1000 },
  verifyEmail: { bucket: "auth:verify-email", limit: 10, windowMs: 10 * 60 * 1000 },
  resendVerification: {
    bucket: "auth:resend-verification",
    limit: 5,
    windowMs: 15 * 60 * 1000,
  },
  forgotPassword: {
    bucket: "auth:forgot-password",
    limit: 5,
    windowMs: 15 * 60 * 1000,
  },
  resetPassword: {
    bucket: "auth:reset-password",
    limit: 10,
    windowMs: 15 * 60 * 1000,
  },
  changePassword: {
    bucket: "auth:change-password",
    limit: 5,
    windowMs: 15 * 60 * 1000,
  },
} as const satisfies Record<string, RateLimitRule>;

interface RateBucketEntry {
  timestamps: number[];
  windowMs: number;
}

/**
 * Per-process in-memory sliding-window store with strict active-bucket preservation.
 *
 * Security property:
 * - Active (non-expired) buckets are NEVER evicted to admit new client identifiers.
 * - Expired buckets are pruned first when capacity is reached.
 * - If capacity remains full with active buckets, new unseen client keys fail closed
 *   with 429 Too Many Requests so attackers cannot bypass limits by flooding unique IPs.
 *
 * Limitations:
 * - State resets on server restart.
 * - Counts are NOT shared across horizontally scaled Node.js instances.
 * - Use Redis or an edge gateway/WAF for multi-instance production deployments.
 */
const rateBuckets = new Map<string, RateBucketEntry>();

export function shouldTrustProxyHeaders(): boolean {
  return process.env.TRUST_PROXY_HEADERS?.trim().toLowerCase() === "true";
}

export function getTrustedClientIp(request: NextRequest): string | null {
  if (!shouldTrustProxyHeaders()) {
    return null;
  }

  const forwardedFor = request.headers.get("x-forwarded-for");
  if (forwardedFor) {
    const firstIp = forwardedFor.split(",")[0]?.trim();
    if (firstIp) return firstIp.slice(0, 64);
  }

  const realIp = request.headers.get("x-real-ip")?.trim();
  if (realIp) return realIp.slice(0, 64);

  return null;
}

function getClientKey(request: NextRequest): string {
  // Only trust forwarded IP headers when explicitly configured behind a trusted proxy.
  const trustedIp = getTrustedClientIp(request);
  if (trustedIp) {
    return trustedIp;
  }

  // Without a trusted proxy, fall back to a shared non-spoofable key so
  // client-controlled X-Forwarded-For headers cannot bypass rate limits.
  return "direct";
}

function pruneExpiredBuckets(now: number): void {
  for (const [key, entry] of rateBuckets.entries()) {
    const active = entry.timestamps.filter((ts) => now - ts < entry.windowMs);
    if (active.length === 0) {
      rateBuckets.delete(key);
    } else if (active.length !== entry.timestamps.length) {
      entry.timestamps = active;
    }
  }
}

export function enforceRateLimit(
  request: NextRequest,
  rule: RateLimitRule,
  options: { maxBuckets?: number; now?: number } = {}
): NextResponse | null {
  const now = options.now ?? Date.now();
  const maxBuckets = Math.max(1, options.maxBuckets ?? MAX_TRACKED_RATE_LIMIT_BUCKETS);
  const key = `${rule.bucket}:${getClientKey(request)}`;

  const existing = rateBuckets.get(key);
  if (existing) {
    const active = existing.timestamps.filter((ts) => now - ts < rule.windowMs);
    if (active.length >= rule.limit) {
      existing.timestamps = active;
      const oldest = active[0] ?? now;
      const retryAfterSeconds = Math.max(
        1,
        Math.ceil((rule.windowMs - (now - oldest)) / 1000)
      );
      return NextResponse.json(
        {
          detail: `Too many requests. Please wait ${retryAfterSeconds} seconds before trying again.`,
        },
        {
          status: 429,
          headers: { "Retry-After": String(retryAfterSeconds) },
        }
      );
    }

    active.push(now);
    existing.timestamps = active;
    return null;
  }

  // Only prune EXPIRED buckets — never evict active buckets.
  if (rateBuckets.size >= maxBuckets) {
    pruneExpiredBuckets(now);
  }

  if (rateBuckets.size >= maxBuckets) {
    return NextResponse.json(
      {
        detail:
          "Too many requests are currently being processed. Please try again shortly.",
      },
      {
        status: 429,
        headers: { "Retry-After": String(CAPACITY_RETRY_AFTER_SECONDS) },
      }
    );
  }

  rateBuckets.set(key, { timestamps: [now], windowMs: rule.windowMs });
  return null;
}

export function __getRateLimitBucketCount(): number {
  return rateBuckets.size;
}

export function __resetRateLimitBuckets(): void {
  rateBuckets.clear();
}

function parseHttpOrigin(raw: string): string | null {
  try {
    const parsed = new URL(raw);
    if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
      return null;
    }
    return parsed.origin.toLowerCase();
  } catch {
    return null;
  }
}

type ExpectedOriginResult =
  | { ok: true; origin: string }
  | { ok: false; response: NextResponse };

function resolveExpectedOrigin(request: NextRequest): ExpectedOriginResult {
  const isProd = process.env.NODE_ENV === "production";
  const configuredRaw = process.env.PUBLIC_APP_ORIGIN?.trim();

  if (configuredRaw) {
    const parsed = parseHttpOrigin(configuredRaw);
    if (!parsed) {
      return {
        ok: false,
        response: NextResponse.json(
          {
            detail:
              "Server origin configuration is invalid. Please contact the administrator.",
          },
          { status: 500 }
        ),
      };
    }
    return { ok: true, origin: parsed };
  }

  // Production MUST define a valid PUBLIC_APP_ORIGIN — never fall back to request headers.
  if (isProd) {
    return {
      ok: false,
      response: NextResponse.json(
        {
          detail:
            "Server origin configuration is missing. Please contact the administrator.",
        },
        { status: 500 }
      ),
    };
  }

  // Local development fallback only.
  if (shouldTrustProxyHeaders()) {
    const forwardedProto = request.headers
      .get("x-forwarded-proto")
      ?.split(",")[0]
      ?.trim()
      .toLowerCase();
    const forwardedHost = request.headers
      .get("x-forwarded-host")
      ?.split(",")[0]
      ?.trim()
      .toLowerCase();

    if (
      forwardedHost &&
      (forwardedProto === "http" || forwardedProto === "https")
    ) {
      const parsed = parseHttpOrigin(`${forwardedProto}://${forwardedHost}`);
      if (parsed) {
        return { ok: true, origin: parsed };
      }
    }
  }

  return { ok: true, origin: request.nextUrl.origin.toLowerCase() };
}

function extractOriginFromHeader(value: string): string | null {
  return parseHttpOrigin(value);
}

/**
 * Strict CSRF protection policy for cookie-based BFF routes (/api/auth/*, /api/backend/*):
 * - Production requires a valid PUBLIC_APP_ORIGIN; missing/invalid values fail closed with 500.
 * - All state-changing methods (POST, PUT, PATCH, DELETE) must supply a matching Origin or Referer.
 * - Missing both Origin and Referer is rejected with 403.
 * - Sec-Fetch-Site: cross-site is always rejected with 403.
 * - In development, forwarded host/proto headers are trusted ONLY when TRUST_PROXY_HEADERS="true".
 *
 * Non-browser policy:
 * - Cookie-based BFF routes are strictly browser-session endpoints.
 * - Supported non-browser clients (scripts, CI, mobile apps) must authenticate directly
 *   against the FastAPI backend (/api/v1/*) with Bearer JWT tokens.
 */
export function enforceSameOrigin(request: NextRequest): NextResponse | null {
  const method = request.method.toUpperCase();
  if (method === "GET" || method === "HEAD" || method === "OPTIONS") {
    return null;
  }

  const fetchSite = request.headers.get("sec-fetch-site")?.toLowerCase();
  if (fetchSite === "cross-site") {
    return NextResponse.json(
      { detail: "Cross-site requests are not allowed." },
      { status: 403 }
    );
  }

  const expectedResult = resolveExpectedOrigin(request);
  if (!expectedResult.ok) {
    return expectedResult.response;
  }
  const expected = expectedResult.origin;

  const originHeader = request.headers.get("origin");
  if (originHeader) {
    const parsedOrigin = extractOriginFromHeader(originHeader);
    if (!parsedOrigin || parsedOrigin !== expected) {
      return NextResponse.json(
        { detail: "Invalid request origin." },
        { status: 403 }
      );
    }
    return null;
  }

  const refererHeader = request.headers.get("referer");
  if (refererHeader) {
    const parsedReferer = extractOriginFromHeader(refererHeader);
    if (!parsedReferer || parsedReferer !== expected) {
      return NextResponse.json(
        { detail: "Invalid request origin." },
        { status: 403 }
      );
    }
    return null;
  }

  return NextResponse.json(
    {
      detail:
        "Missing Origin or Referer header. Browser session endpoints require same-origin requests; non-browser clients should call the FastAPI API directly with a Bearer token.",
    },
    { status: 403 }
  );
}

export type BoundedJsonResult =
  | { ok: true; data: unknown }
  | { ok: false; response: NextResponse };

/**
 * Reads a JSON request body while strictly enforcing a maximum byte limit
 * (handles both Content-Length pre-check and streamed chunked bodies).
 */
export async function readBoundedJson(
  request: NextRequest,
  maxBytes: number,
  options: { allowEmpty?: boolean } = {}
): Promise<BoundedJsonResult> {
  const contentLengthHeader = request.headers.get("content-length");
  if (contentLengthHeader) {
    const declaredLength = Number.parseInt(contentLengthHeader, 10);
    if (Number.isFinite(declaredLength) && declaredLength > maxBytes) {
      return {
        ok: false,
        response: NextResponse.json(
          { detail: "Request body is too large." },
          { status: 413 }
        ),
      };
    }
  }

  const reader = request.body?.getReader();
  if (!reader) {
    if (options.allowEmpty) {
      return { ok: true, data: undefined };
    }
    return {
      ok: false,
      response: NextResponse.json(
        { detail: "Request body is required." },
        { status: 400 }
      ),
    };
  }

  const chunks: Uint8Array[] = [];
  let totalBytes = 0;

  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      if (value) {
        totalBytes += value.byteLength;
        if (totalBytes > maxBytes) {
          await reader.cancel();
          return {
            ok: false,
            response: NextResponse.json(
              { detail: "Request body is too large." },
              { status: 413 }
            ),
          };
        }
        chunks.push(value);
      }
    }
  } catch {
    return {
      ok: false,
      response: NextResponse.json(
        { detail: "Unable to read request body." },
        { status: 400 }
      ),
    };
  }

  if (totalBytes === 0) {
    if (options.allowEmpty) {
      return { ok: true, data: undefined };
    }
    return {
      ok: false,
      response: NextResponse.json(
        { detail: "Request body is required." },
        { status: 400 }
      ),
    };
  }

  const merged = new Uint8Array(totalBytes);
  let offset = 0;
  for (const chunk of chunks) {
    merged.set(chunk, offset);
    offset += chunk.byteLength;
  }

  const rawText = new TextDecoder("utf-8").decode(merged).trim();
  if (!rawText) {
    if (options.allowEmpty) {
      return { ok: true, data: undefined };
    }
    return {
      ok: false,
      response: NextResponse.json(
        { detail: "Request body is required." },
        { status: 400 }
      ),
    };
  }

  try {
    const parsed: unknown = JSON.parse(rawText);
    return { ok: true, data: parsed };
  } catch {
    return {
      ok: false,
      response: NextResponse.json(
        { detail: "Invalid JSON payload." },
        { status: 400 }
      ),
    };
  }
}
