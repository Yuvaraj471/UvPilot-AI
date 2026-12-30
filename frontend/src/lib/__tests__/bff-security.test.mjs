import assert from "node:assert/strict";
import fs from "node:fs";
import { registerHooks } from "node:module";
import path from "node:path";
import { beforeEach, describe, it } from "node:test";
import { fileURLToPath, pathToFileURL } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const SRC_ROOT = path.resolve(__dirname, "../..");

// In-memory mock cookie jar for next/headers cookies().
const mockCookieStore = new Map();

// Expose cookie store hook on globalThis so data-URL shim can read it.
globalThis.__UVPILOT_TEST_COOKIES__ = mockCookieStore;

const SERVER_ONLY_URL = "data:text/javascript,export default {};";
const NEXT_HEADERS_URL =
  "data:text/javascript," +
  encodeURIComponent(`
    export async function cookies() {
      const store = globalThis.__UVPILOT_TEST_COOKIES__;
      return {
        get(name) {
          return store.has(name) ? { name, value: store.get(name) } : undefined;
        },
      };
    }
  `);

const NEXT_SERVER_URL =
  "data:text/javascript," +
  encodeURIComponent(`
    export class NextResponse extends Response {
      constructor(body, init = {}) {
        super(body, init);
        this._cookies = new Map();
        const self = this;
        this.cookies = {
          set(name, value, options = {}) {
            self._cookies.set(name, { name, value, ...options });
          },
          get(name) {
            return self._cookies.get(name);
          },
        };
      }
      static json(data, init = {}) {
        const headers = new Headers(init.headers);
        if (!headers.has("content-type")) {
          headers.set("content-type", "application/json");
        }
        return new NextResponse(JSON.stringify(data), { ...init, headers });
      }
    }
    export class NextRequest extends Request {
      constructor(input, init = {}) {
        super(input, init);
        this.nextUrl = new URL(typeof input === "string" ? input : input.url);
      }
    }
  `);

registerHooks({
  resolve(specifier, context, nextResolve) {
    if (specifier === "server-only") {
      return { url: SERVER_ONLY_URL, shortCircuit: true };
    }
    if (specifier === "next/headers") {
      return { url: NEXT_HEADERS_URL, shortCircuit: true };
    }
    if (specifier === "next/server") {
      return { url: NEXT_SERVER_URL, shortCircuit: true };
    }
    if (specifier.startsWith("@/")) {
      const mapped = path.join(SRC_ROOT, specifier.slice(2));
      const withExt = path.extname(mapped) ? mapped : `${mapped}.ts`;
      return { url: pathToFileURL(withExt).href, shortCircuit: true };
    }
    return nextResolve(specifier, context);
  },
});

const { NextRequest } = await import("next/server");
const {
  AUTH_BODY_LIMIT_BYTES,
  MAX_TRACKED_RATE_LIMIT_BUCKETS,
  PROXY_BODY_LIMIT_BYTES,
  __getRateLimitBucketCount,
  __resetRateLimitBuckets,
  enforceRateLimit,
  enforceSameOrigin,
  readBoundedJson,
} = await import("../request-security.ts");
const { GET: proxyGET, POST: proxyPOST, DELETE: proxyDELETE } = await import(
  "../../app/api/backend/[...path]/route.ts"
);
const { POST: loginPOST } = await import("../../app/api/auth/login/route.ts");
const { POST: logoutPOST } = await import("../../app/api/auth/logout/route.ts");
const { POST: forgotPasswordPOST } = await import(
  "../../app/api/auth/forgot-password/route.ts"
);
const { POST: resetPasswordPOST } = await import(
  "../../app/api/auth/reset-password/route.ts"
);
const {
  buildSignedClientIpHeaders,
  relayBackendResponse,
} = await import("../server-backend.ts");
const { WORKFLOW_INTELLIGENCE_STATUS } = await import("../ai-agents-catalog.ts");

const APP_ORIGIN = "http://127.0.0.1:3001";
const VALID_ORG_ID = "1ff77621-168f-44e8-b383-f6c806f29d4e";

function makeReq(url, { method = "GET", headers = {}, body } = {}) {
  return new NextRequest(url, {
    method,
    headers,
    body: body !== undefined ? body : undefined,
  });
}

beforeEach(() => {
  mockCookieStore.clear();
  __resetRateLimitBuckets();
  process.env.NODE_ENV = "test";
  process.env.PUBLIC_APP_ORIGIN = APP_ORIGIN;
  process.env.TRUST_PROXY_HEADERS = "false";
  process.env.API_BASE_URL = "http://127.0.0.1:8000";
  process.env.API_V1_PREFIX = "/api/v1";
});

describe("BFF origin & CSRF protection (enforceSameOrigin)", () => {
  it("allows safe read-only methods without Origin header", () => {
    for (const method of ["GET", "HEAD", "OPTIONS"]) {
      const req = makeReq(`${APP_ORIGIN}/api/backend/leads`, { method });
      assert.equal(enforceSameOrigin(req), null);
    }
  });

  it("allows valid same-origin state-changing requests", () => {
    const req = makeReq(`${APP_ORIGIN}/api/backend/leads`, {
      method: "POST",
      headers: { origin: APP_ORIGIN },
    });
    assert.equal(enforceSameOrigin(req), null);
  });

  it("rejects cross-origin, missing Origin/Referer, and cross-site Sec-Fetch-Site", () => {
    const cross = makeReq(`${APP_ORIGIN}/api/backend/leads`, {
      method: "POST",
      headers: { origin: "https://evil.example" },
    });
    assert.equal(enforceSameOrigin(cross).status, 403);

    const missing = makeReq(`${APP_ORIGIN}/api/backend/leads`, {
      method: "PATCH",
    });
    assert.equal(enforceSameOrigin(missing).status, 403);

    const crossSite = makeReq(`${APP_ORIGIN}/api/backend/leads`, {
      method: "DELETE",
      headers: { origin: APP_ORIGIN, "sec-fetch-site": "cross-site" },
    });
    assert.equal(enforceSameOrigin(crossSite).status, 403);
  });

  it("fails closed with 500 in production when PUBLIC_APP_ORIGIN is missing or invalid", () => {
    process.env.NODE_ENV = "production";
    delete process.env.PUBLIC_APP_ORIGIN;
    const reqMissing = makeReq(`${APP_ORIGIN}/api/backend/leads`, {
      method: "POST",
      headers: { origin: APP_ORIGIN },
    });
    assert.equal(enforceSameOrigin(reqMissing).status, 500);

    process.env.PUBLIC_APP_ORIGIN = "not-a-valid-url";
    const reqInvalid = makeReq(`${APP_ORIGIN}/api/backend/leads`, {
      method: "POST",
      headers: { origin: APP_ORIGIN },
    });
    assert.equal(enforceSameOrigin(reqInvalid).status, 500);
  });
});

describe("BFF bounded JSON body reader (readBoundedJson)", () => {
  it("rejects oversized, malformed, and missing required JSON bodies", async () => {
    const oversizedPayload = JSON.stringify({ pad: "x".repeat(AUTH_BODY_LIMIT_BYTES + 10) });
    const oversizedReq = makeReq(`${APP_ORIGIN}/api/auth/login`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: oversizedPayload,
    });
    const oversizedRes = await readBoundedJson(oversizedReq, AUTH_BODY_LIMIT_BYTES);
    assert.equal(oversizedRes.ok, false);
    assert.equal(oversizedRes.response.status, 413);

    const badJsonReq = makeReq(`${APP_ORIGIN}/api/backend/leads`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: "{bad json",
    });
    const badJsonRes = await readBoundedJson(badJsonReq, PROXY_BODY_LIMIT_BYTES);
    assert.equal(badJsonRes.ok, false);
    assert.equal(badJsonRes.response.status, 400);

    const emptyReq = makeReq(`${APP_ORIGIN}/api/auth/login`, {
      method: "POST",
    });
    const emptyRes = await readBoundedJson(emptyReq, AUTH_BODY_LIMIT_BYTES);
    assert.equal(emptyRes.ok, false);
    assert.equal(emptyRes.response.status, 400);
  });

  it("accepts valid bounded JSON payloads", async () => {
    const req = makeReq(`${APP_ORIGIN}/api/backend/leads`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ name: "Test Lead" }),
    });
    const res = await readBoundedJson(req, PROXY_BODY_LIMIT_BYTES);
    assert.equal(res.ok, true);
    assert.deepEqual(res.data, { name: "Test Lead" });
  });
});

describe("Backend proxy route (/api/backend/[...path])", () => {
  it("allows unauthenticated GET /health/ready and rejects POST /health/ready with 405", async () => {
    const origFetch = globalThis.fetch;
    globalThis.fetch = async (url) => {
      assert.equal(url, "http://127.0.0.1:8000/api/v1/health/ready");
      return new Response(JSON.stringify({ status: "ready" }), {
        status: 200,
        headers: { "content-type": "application/json" },
      });
    };
    try {
      const okRes = await proxyGET(makeReq(`${APP_ORIGIN}/api/backend/health/ready`), {
        params: Promise.resolve({ path: ["health", "ready"] }),
      });
      assert.equal(okRes.status, 200);

      const badMethodRes = await proxyPOST(
        makeReq(`${APP_ORIGIN}/api/backend/health/ready`, {
          method: "POST",
          headers: { origin: APP_ORIGIN },
        }),
        { params: Promise.resolve({ path: ["health", "ready"] }) }
      );
      assert.equal(badMethodRes.status, 405);
    } finally {
      globalThis.fetch = origFetch;
    }
  });

  it("returns 401 for unauthenticated protected routes and 403 for disallowed/traversal paths", async () => {
    const unauth = await proxyGET(makeReq(`${APP_ORIGIN}/api/backend/leads`), {
      params: Promise.resolve({ path: ["leads"] }),
    });
    assert.equal(unauth.status, 401);

    mockCookieStore.set("uvpilot_session", "fake-jwt-value");
    mockCookieStore.set("uvpilot_org_id", VALID_ORG_ID);

    const disallowed = await proxyGET(makeReq(`${APP_ORIGIN}/api/backend/auth/login`), {
      params: Promise.resolve({ path: ["auth", "login"] }),
    });
    assert.equal(disallowed.status, 403);

    const traversal = await proxyGET(makeReq(`${APP_ORIGIN}/api/backend/leads/../auth/me`), {
      params: Promise.resolve({ path: ["leads", "..", "auth", "me"] }),
    });
    assert.equal(traversal.status, 403);
  });

  it("forwards allowlisted path with query string, Bearer token, and org header; clears cookie on 401", async () => {
    mockCookieStore.set("uvpilot_session", "synthetic-session-token");
    mockCookieStore.set("uvpilot_org_id", VALID_ORG_ID);

    const origFetch = globalThis.fetch;
    const seenCalls = [];
    globalThis.fetch = async (url, init) => {
      seenCalls.push({ url, headers: new Headers(init.headers) });
      if (url.includes("force401")) {
        return new Response(JSON.stringify({ detail: "Expired" }), {
          status: 401,
          headers: { "content-type": "application/json" },
        });
      }
      return new Response(JSON.stringify({ items: [] }), {
        status: 200,
        headers: { "content-type": "application/json" },
      });
    };

    try {
      const okRes = await proxyGET(
        makeReq(`${APP_ORIGIN}/api/backend/automations/executions?status=pending&limit=10`),
        { params: Promise.resolve({ path: ["automations", "executions"] }) }
      );
      assert.equal(okRes.status, 200);
      assert.equal(
        seenCalls[0].url,
        "http://127.0.0.1:8000/api/v1/automations/executions?status=pending&limit=10"
      );
      assert.equal(seenCalls[0].headers.get("authorization"), "Bearer synthetic-session-token");
      assert.equal(seenCalls[0].headers.get("x-organization-id"), VALID_ORG_ID);
      assert.equal(okRes.headers.get("authorization"), null);

      const res401 = await proxyDELETE(
        makeReq(`${APP_ORIGIN}/api/backend/clients/force401`, {
          method: "DELETE",
          headers: { origin: APP_ORIGIN },
        }),
        { params: Promise.resolve({ path: ["clients", "force401"] }) }
      );
      assert.equal(res401.status, 401);
      assert.equal(res401.cookies.get("uvpilot_session")?.maxAge, 0);
      assert.equal(res401.cookies.get("uvpilot_org_id")?.maxAge, 0);
    } finally {
      globalThis.fetch = origFetch;
    }
  });

  it("returns generic 503 when backend is unreachable without exposing internal URL", async () => {
    mockCookieStore.set("uvpilot_session", "synthetic-session-token");
    const origFetch = globalThis.fetch;
    globalThis.fetch = async () => {
      throw new Error("ECONNREFUSED http://internal-secret-host:8000");
    };
    try {
      const res = await proxyGET(makeReq(`${APP_ORIGIN}/api/backend/leads`), {
        params: Promise.resolve({ path: ["leads"] }),
      });
      assert.equal(res.status, 503);
      const body = await res.json();
      assert.doesNotMatch(body.detail, /internal-secret-host|ECONNREFUSED/);
    } finally {
      globalThis.fetch = origFetch;
    }
  });

  it("relays valid backend X-Request-ID without trusting client-supplied IDs", async () => {
    mockCookieStore.set("uvpilot_session", "synthetic-session-token");
    mockCookieStore.set("uvpilot_org_id", VALID_ORG_ID);

    const backendRequestId = "550e8400-e29b-41d4-a716-446655440000";
    const clientRequestId = "spoofed-client-request-id";
    const origFetch = globalThis.fetch;
    const seenClientHeader = [];

    globalThis.fetch = async (url, init) => {
      seenClientHeader.push(new Headers(init.headers).get("x-request-id"));
      if (url.includes("no-content")) {
        return new Response(null, {
          status: 204,
          headers: { "x-request-id": backendRequestId },
        });
      }
      if (url.includes("bad-id")) {
        return new Response(JSON.stringify({ ok: true }), {
          status: 200,
          headers: {
            "content-type": "application/json",
            "x-request-id": "x".repeat(80),
          },
        });
      }
      if (url.includes("plain-text")) {
        return new Response("Upstream error", {
          status: 502,
          headers: {
            "content-type": "text/plain",
            "x-request-id": backendRequestId,
          },
        });
      }
      return new Response(JSON.stringify({ items: [] }), {
        status: 200,
        headers: {
          "content-type": "application/json",
          "x-request-id": backendRequestId,
          "x-internal-secret": "must-not-leak",
        },
      });
    };

    try {
      const jsonRes = await proxyGET(
        makeReq(`${APP_ORIGIN}/api/backend/leads`, {
          headers: { "x-request-id": clientRequestId },
        }),
        { params: Promise.resolve({ path: ["leads"] }) }
      );
      assert.equal(jsonRes.status, 200);
      assert.equal(jsonRes.headers.get("x-request-id"), backendRequestId);
      assert.equal(jsonRes.headers.get("x-internal-secret"), null);
      assert.equal(seenClientHeader[0], null);

      const noContentRes = await proxyDELETE(
        makeReq(`${APP_ORIGIN}/api/backend/leads/no-content`, {
          method: "DELETE",
          headers: { origin: APP_ORIGIN, "x-request-id": clientRequestId },
        }),
        { params: Promise.resolve({ path: ["leads", "no-content"] }) }
      );
      assert.equal(noContentRes.status, 204);
      assert.equal(noContentRes.headers.get("x-request-id"), backendRequestId);
      assert.equal(seenClientHeader[1], null);

      const textRes = await proxyGET(
        makeReq(`${APP_ORIGIN}/api/backend/leads/plain-text`, {
          headers: { "x-request-id": clientRequestId },
        }),
        { params: Promise.resolve({ path: ["leads", "plain-text"] }) }
      );
      assert.equal(textRes.status, 502);
      assert.equal(textRes.headers.get("x-request-id"), backendRequestId);
      assert.equal(seenClientHeader[2], null);

      const badIdRes = await proxyGET(makeReq(`${APP_ORIGIN}/api/backend/leads/bad-id`), {
        params: Promise.resolve({ path: ["leads", "bad-id"] }),
      });
      assert.equal(badIdRes.status, 200);
      assert.equal(badIdRes.headers.get("x-request-id"), null);
    } finally {
      globalThis.fetch = origFetch;
    }
  });
});

describe("Auth cookie routes (/api/auth/login & /api/auth/logout)", () => {
  it("sets HttpOnly SameSite=lax cookie on login without exposing JWT in body", async () => {
    process.env.NODE_ENV = "production";
    const origFetch = globalThis.fetch;
    globalThis.fetch = async () =>
      new Response(JSON.stringify({ access_token: "synthetic-jwt-should-not-leak" }), {
        status: 200,
        headers: { "content-type": "application/json" },
      });

    try {
      const res = await loginPOST(
        makeReq(`${APP_ORIGIN}/api/auth/login`, {
          method: "POST",
          headers: { origin: APP_ORIGIN, "content-type": "application/json" },
          body: JSON.stringify({ email: "user@example.com", password: "synthetic-password" }),
        })
      );
      assert.equal(res.status, 200);
      const body = await res.json();
      assert.deepEqual(body, { authenticated: true });

      const cookie = res.cookies.get("uvpilot_session");
      assert.equal(cookie?.httpOnly, true);
      assert.equal(cookie?.sameSite, "lax");
      assert.equal(cookie?.secure, true);
      assert.equal(cookie?.path, "/");
    } finally {
      globalThis.fetch = origFetch;
    }
  });

  it("clears auth cookies on logout", async () => {
    const res = await logoutPOST(
      makeReq(`${APP_ORIGIN}/api/auth/logout`, {
        method: "POST",
        headers: { origin: APP_ORIGIN },
      })
    );
    assert.equal(res.status, 200);
    assert.equal(res.cookies.get("uvpilot_session")?.maxAge, 0);
    assert.equal(res.cookies.get("uvpilot_org_id")?.maxAge, 0);
  });
});

describe("In-memory rate limiter (process-local; NOT shared across replicas)", () => {
  it("enforces threshold with 429 + Retry-After and resets after window expiry", () => {
    const rule = { bucket: "test:login", limit: 2, windowMs: 1000 };
    const req = makeReq(`${APP_ORIGIN}/api/auth/login`, { method: "POST" });

    assert.equal(enforceRateLimit(req, rule, { now: 1000 }), null);
    assert.equal(enforceRateLimit(req, rule, { now: 1100 }), null);

    const blocked = enforceRateLimit(req, rule, { now: 1200 });
    assert.equal(blocked?.status, 429);
    assert.ok(Number(blocked?.headers.get("retry-after")) >= 1);

    // After window expiry, requests are accepted again.
    assert.equal(enforceRateLimit(req, rule, { now: 2100 }), null);
  });

  it("fails closed without evicting active buckets when bucket capacity is reached", () => {
    process.env.TRUST_PROXY_HEADERS = "true";
    const rule = { bucket: "test:cap", limit: 5, windowMs: 60_000 };
    const req1 = makeReq(`${APP_ORIGIN}/api/auth/login`, {
      method: "POST",
      headers: { "x-forwarded-for": "10.0.0.1" },
    });
    const req2 = makeReq(`${APP_ORIGIN}/api/auth/login`, {
      method: "POST",
      headers: { "x-forwarded-for": "10.0.0.2" },
    });

    assert.equal(enforceRateLimit(req1, rule, { maxBuckets: 1, now: 1000 }), null);
    assert.equal(__getRateLimitBucketCount(), 1);
    const rejected = enforceRateLimit(req2, rule, { maxBuckets: 1, now: 1500 });
    assert.equal(rejected?.status, 429);
    assert.ok(MAX_TRACKED_RATE_LIMIT_BUCKETS >= 1000);
  });
});

describe("Signed BFF client identity headers", () => {
  it("signs valid IPs when INTERNAL_PROXY_SECRET is set and omits when missing or invalid", () => {
    delete process.env.INTERNAL_PROXY_SECRET;
    assert.deepEqual(buildSignedClientIpHeaders("203.0.113.10", 1700000000), {});

    process.env.INTERNAL_PROXY_SECRET = "synthetic-proxy-secret";
    const headers = buildSignedClientIpHeaders("203.0.113.10", 1700000000);
    assert.equal(headers["X-UvPilot-Client-IP"], "203.0.113.10");
    assert.equal(headers["X-UvPilot-Client-TS"], "1700000000");
    assert.match(headers["X-UvPilot-Client-Sig"], /^[0-9a-f]{64}$/);
    assert.deepEqual(buildSignedClientIpHeaders("not-an-ip", 1700000000), {});
    assert.ok(typeof relayBackendResponse === "function");
  });
});

describe("Account recovery BFF routes (/api/auth/forgot-password & /api/auth/reset-password)", () => {
  it("forgot-password validates email, CSRF, body bounds, rate limits, and relays generic response without leaking email", async () => {
    const origFetch = globalThis.fetch;
    const origWarn = console.warn;
    const origError = console.error;
    const origLog = console.log;
    const logged = [];
    console.warn = (...args) => logged.push(args.join(" "));
    console.error = (...args) => logged.push(args.join(" "));
    console.log = (...args) => logged.push(args.join(" "));

    const submittedEmail = "recover-me@example.com";
    let seenBody = null;
    globalThis.fetch = async (url, init) => {
      assert.equal(url, "http://127.0.0.1:8000/api/v1/auth/forgot-password");
      seenBody = JSON.parse(init.body);
      return new Response(
        JSON.stringify({
          message:
            "If an eligible account exists, a password reset email will be sent shortly.",
        }),
        { status: 200, headers: { "content-type": "application/json" } }
      );
    };

    try {
      // CSRF / Origin rejection
      const cross = await forgotPasswordPOST(
        makeReq(`${APP_ORIGIN}/api/auth/forgot-password`, {
          method: "POST",
          headers: { origin: "https://evil.example", "content-type": "application/json" },
          body: JSON.stringify({ email: submittedEmail }),
        })
      );
      assert.equal(cross.status, 403);

      // Missing & invalid email
      const missing = await forgotPasswordPOST(
        makeReq(`${APP_ORIGIN}/api/auth/forgot-password`, {
          method: "POST",
          headers: { origin: APP_ORIGIN, "content-type": "application/json" },
          body: JSON.stringify({}),
        })
      );
      assert.equal(missing.status, 400);

      const invalid = await forgotPasswordPOST(
        makeReq(`${APP_ORIGIN}/api/auth/forgot-password`, {
          method: "POST",
          headers: { origin: APP_ORIGIN, "content-type": "application/json" },
          body: JSON.stringify({ email: "not-an-email" }),
        })
      );
      assert.equal(invalid.status, 400);

      // Oversized body
      const oversized = await forgotPasswordPOST(
        makeReq(`${APP_ORIGIN}/api/auth/forgot-password`, {
          method: "POST",
          headers: { origin: APP_ORIGIN, "content-type": "application/json" },
          body: JSON.stringify({ email: submittedEmail, pad: "x".repeat(AUTH_BODY_LIMIT_BYTES + 10) }),
        })
      );
      assert.equal(oversized.status, 413);

      // Valid request: normalizes email and relays generic response.
      __resetRateLimitBuckets();
      const okRes = await forgotPasswordPOST(
        makeReq(`${APP_ORIGIN}/api/auth/forgot-password`, {
          method: "POST",
          headers: { origin: APP_ORIGIN, "content-type": "application/json" },
          body: JSON.stringify({ email: `  ${submittedEmail.toUpperCase()}  ` }),
        })
      );
      assert.equal(okRes.status, 200);
      assert.deepEqual(seenBody, { email: submittedEmail });

      // Calls 2..5 allowed; 6th call hits BFF rate limit (5 / 15m).
      for (let i = 0; i < 4; i += 1) {
        const r = await forgotPasswordPOST(
          makeReq(`${APP_ORIGIN}/api/auth/forgot-password`, {
            method: "POST",
            headers: { origin: APP_ORIGIN, "content-type": "application/json" },
            body: JSON.stringify({ email: submittedEmail }),
          })
        );
        assert.equal(r.status, 200);
      }
      const limited = await forgotPasswordPOST(
        makeReq(`${APP_ORIGIN}/api/auth/forgot-password`, {
          method: "POST",
          headers: { origin: APP_ORIGIN, "content-type": "application/json" },
          body: JSON.stringify({ email: submittedEmail }),
        })
      );
      assert.equal(limited.status, 429);

      // Backend unavailable returns generic 503
      __resetRateLimitBuckets();
      globalThis.fetch = async () => {
        throw new Error(`ECONNREFUSED ${submittedEmail}`);
      };
      const down = await forgotPasswordPOST(
        makeReq(`${APP_ORIGIN}/api/auth/forgot-password`, {
          method: "POST",
          headers: { origin: APP_ORIGIN, "content-type": "application/json" },
          body: JSON.stringify({ email: submittedEmail }),
        })
      );
      assert.equal(down.status, 503);
      assert.doesNotMatch(JSON.stringify(await down.json()), /recover-me|ECONNREFUSED/);
      assert.doesNotMatch(logged.join(" "), /recover-me@example\.com/i);
    } finally {
      globalThis.fetch = origFetch;
      console.warn = origWarn;
      console.error = origError;
      console.log = origLog;
    }
  });

  it("reset-password validates token/password, sends token in body only, handles expiry, rate limits, and never leaks token", async () => {
    const origFetch = globalThis.fetch;
    const origWarn = console.warn;
    const origError = console.error;
    const origLog = console.log;
    const logged = [];
    console.warn = (...args) => logged.push(args.join(" "));
    console.error = (...args) => logged.push(args.join(" "));
    console.log = (...args) => logged.push(args.join(" "));

    const resetToken = "synthetic-reset-token-secret-xyz";
    let seenUrl = "";
    let seenBody = null;
    globalThis.fetch = async (url, init) => {
      seenUrl = url;
      seenBody = JSON.parse(init.body);
      if (seenBody.token === "expired-tok") {
        return new Response(
          JSON.stringify({ detail: "Invalid or expired password reset token." }),
          { status: 400, headers: { "content-type": "application/json" } }
        );
      }
      return new Response(
        JSON.stringify({
          message: "Password reset successfully. Please sign in with your new password.",
        }),
        { status: 200, headers: { "content-type": "application/json" } }
      );
    };

    try {
      // Cross-origin CSRF rejection
      const cross = await resetPasswordPOST(
        makeReq(`${APP_ORIGIN}/api/auth/reset-password`, {
          method: "POST",
          headers: { origin: "https://evil.example", "content-type": "application/json" },
          body: JSON.stringify({ token: resetToken, new_password: "ValidPassword123!" }),
        })
      );
      assert.equal(cross.status, 403);

      // Missing token
      const noTok = await resetPasswordPOST(
        makeReq(`${APP_ORIGIN}/api/auth/reset-password`, {
          method: "POST",
          headers: { origin: APP_ORIGIN, "content-type": "application/json" },
          body: JSON.stringify({ new_password: "ValidPassword123!" }),
        })
      );
      assert.equal(noTok.status, 400);

      // Missing password, short password, whitespace password
      for (const badPw of [undefined, "short", "        ", "x".repeat(129)]) {
        const res = await resetPasswordPOST(
          makeReq(`${APP_ORIGIN}/api/auth/reset-password`, {
            method: "POST",
            headers: { origin: APP_ORIGIN, "content-type": "application/json" },
            body: JSON.stringify({ token: resetToken, new_password: badPw }),
          })
        );
        assert.equal(res.status, 400);
      }

      // Oversized body
      const oversized = await resetPasswordPOST(
        makeReq(`${APP_ORIGIN}/api/auth/reset-password`, {
          method: "POST",
          headers: { origin: APP_ORIGIN, "content-type": "application/json" },
          body: JSON.stringify({
            token: resetToken,
            new_password: "ValidPassword123!",
            pad: "x".repeat(AUTH_BODY_LIMIT_BYTES + 10),
          }),
        })
      );
      assert.equal(oversized.status, 413);

      // Valid request: token in JSON body, NOT query string; no session cookie set.
      const okRes = await resetPasswordPOST(
        makeReq(`${APP_ORIGIN}/api/auth/reset-password`, {
          method: "POST",
          headers: { origin: APP_ORIGIN, "content-type": "application/json" },
          body: JSON.stringify({ token: resetToken, new_password: "ValidPassword123!" }),
        })
      );
      assert.equal(okRes.status, 200);
      assert.equal(seenUrl, "http://127.0.0.1:8000/api/v1/auth/reset-password");
      assert.doesNotMatch(seenUrl, /token=/);
      assert.equal(seenBody.token, resetToken);
      assert.equal(okRes.cookies.get("uvpilot_session"), undefined);

      // Expired/invalid token relayed safely as 400
      const expRes = await resetPasswordPOST(
        makeReq(`${APP_ORIGIN}/api/auth/reset-password`, {
          method: "POST",
          headers: { origin: APP_ORIGIN, "content-type": "application/json" },
          body: JSON.stringify({ token: "expired-tok", new_password: "ValidPassword123!" }),
        })
      );
      assert.equal(expRes.status, 400);

      // Exhaust rate limit (10 / 15m; 8 calls already recorded in bucket after CSRF)
      __resetRateLimitBuckets();
      for (let i = 0; i < 10; i += 1) {
        const r = await resetPasswordPOST(
          makeReq(`${APP_ORIGIN}/api/auth/reset-password`, {
            method: "POST",
            headers: { origin: APP_ORIGIN, "content-type": "application/json" },
            body: JSON.stringify({ token: resetToken, new_password: "ValidPassword123!" }),
          })
        );
        assert.equal(r.status, 200);
      }
      const blocked = await resetPasswordPOST(
        makeReq(`${APP_ORIGIN}/api/auth/reset-password`, {
          method: "POST",
          headers: { origin: APP_ORIGIN, "content-type": "application/json" },
          body: JSON.stringify({ token: resetToken, new_password: "ValidPassword123!" }),
        })
      );
      assert.equal(blocked.status, 429);

      // Backend unavailable returns generic 503
      __resetRateLimitBuckets();
      globalThis.fetch = async () => {
        throw new Error(`ECONNREFUSED ${resetToken}`);
      };
      const down = await resetPasswordPOST(
        makeReq(`${APP_ORIGIN}/api/auth/reset-password`, {
          method: "POST",
          headers: { origin: APP_ORIGIN, "content-type": "application/json" },
          body: JSON.stringify({ token: resetToken, new_password: "ValidPassword123!" }),
        })
      );
      assert.equal(down.status, 503);
      assert.doesNotMatch(JSON.stringify(await down.json()), /synthetic-reset-token|ECONNREFUSED/);
      assert.doesNotMatch(logged.join(" "), /synthetic-reset-token/);
    } finally {
      globalThis.fetch = origFetch;
      console.warn = origWarn;
      console.error = origError;
      console.log = origLog;
    }
  });

  it("reset-password page does not persist tokens in browser storage or log to console", () => {
    const resetPagePath = path.join(SRC_ROOT, "app/(auth)/reset-password/page.tsx");
    const source = fs.readFileSync(resetPagePath, "utf8");
    assert.doesNotMatch(source, /localStorage|sessionStorage|document\.cookie|console\./);
    assert.match(source, /history\.replaceState/);
  });
});

describe("Specialized AI agent BFF proxy routes (/api/backend/agents/*)", () => {
  it("enforces auth, CSRF, POST-only, strict slug allowlist, org header, and Retry-After relay", async () => {
    // Unauthenticated rejected with 401
    const unauth = await proxyPOST(
      makeReq(`${APP_ORIGIN}/api/backend/agents/lead`, {
        method: "POST",
        headers: { origin: APP_ORIGIN, "content-type": "application/json" },
        body: JSON.stringify({ enquiry: "Need bulk enterprise licensing." }),
      }),
      { params: Promise.resolve({ path: ["agents", "lead"] }) }
    );
    assert.equal(unauth.status, 401);

    mockCookieStore.set("uvpilot_session", "synthetic-session-token");
    mockCookieStore.set("uvpilot_org_id", VALID_ORG_ID);

    // Cross-origin CSRF rejected with 403
    const cross = await proxyPOST(
      makeReq(`${APP_ORIGIN}/api/backend/agents/lead`, {
        method: "POST",
        headers: { origin: "https://evil.example", "content-type": "application/json" },
        body: JSON.stringify({ enquiry: "Need bulk enterprise licensing." }),
      }),
      { params: Promise.resolve({ path: ["agents", "lead"] }) }
    );
    assert.equal(cross.status, 403);

    // Non-POST method rejected with 405
    const getRes = await proxyGET(
      makeReq(`${APP_ORIGIN}/api/backend/agents/lead`),
      { params: Promise.resolve({ path: ["agents", "lead"] }) }
    );
    assert.equal(getRes.status, 405);
    assert.equal(getRes.headers.get("allow"), "POST");

    // Unknown slug or nested path rejected with 403
    const unknownSlug = await proxyPOST(
      makeReq(`${APP_ORIGIN}/api/backend/agents/insights`, {
        method: "POST",
        headers: { origin: APP_ORIGIN, "content-type": "application/json" },
        body: JSON.stringify({}),
      }),
      { params: Promise.resolve({ path: ["agents", "insights"] }) }
    );
    assert.equal(unknownSlug.status, 403);

    const nested = await proxyPOST(
      makeReq(`${APP_ORIGIN}/api/backend/agents/lead/extra`, {
        method: "POST",
        headers: { origin: APP_ORIGIN, "content-type": "application/json" },
        body: JSON.stringify({}),
      }),
      { params: Promise.resolve({ path: ["agents", "lead", "extra"] }) }
    );
    assert.equal(nested.status, 403);

    // Oversized body rejected with 413
    const oversized = await proxyPOST(
      makeReq(`${APP_ORIGIN}/api/backend/agents/lead`, {
        method: "POST",
        headers: { origin: APP_ORIGIN, "content-type": "application/json" },
        body: JSON.stringify({ enquiry: "x".repeat(PROXY_BODY_LIMIT_BYTES + 10) }),
      }),
      { params: Promise.resolve({ path: ["agents", "lead"] }) }
    );
    assert.equal(oversized.status, 413);

    // Forwards valid POST requests with Bearer + org header, and relays 429 Retry-After & 503 safely
    const origFetch = globalThis.fetch;
    const seen = [];
    globalThis.fetch = async (url, init) => {
      seen.push({ url, method: init.method, headers: new Headers(init.headers) });
      if (url.endsWith("/agents/finance")) {
        return new Response(
          JSON.stringify({ detail: "AI insights quota exceeded (org_daily)." }),
          {
            status: 429,
            headers: { "content-type": "application/json", "retry-after": "120" },
          }
        );
      }
      if (url.endsWith("/agents/operations")) {
        return new Response(
          JSON.stringify({
            detail: "AI quota service is temporarily unavailable.",
          }),
          { status: 503, headers: { "content-type": "application/json" } }
        );
      }
      return new Response(
        JSON.stringify({ agent: "lead", organization_id: VALID_ORG_ID }),
        {
          status: 200,
          headers: {
            "content-type": "application/json",
            "x-request-id": "req-agent-123",
          },
        }
      );
    };

    try {
      const okRes = await proxyPOST(
        makeReq(`${APP_ORIGIN}/api/backend/agents/lead`, {
          method: "POST",
          headers: { origin: APP_ORIGIN, "content-type": "application/json" },
          body: JSON.stringify({ enquiry: "Urgent bulk enquiry for 50 seats." }),
        }),
        { params: Promise.resolve({ path: ["agents", "lead"] }) }
      );
      assert.equal(okRes.status, 200);
      assert.equal(okRes.headers.get("x-request-id"), "req-agent-123");
      assert.equal(seen[0].url, "http://127.0.0.1:8000/api/v1/agents/lead");
      assert.equal(seen[0].method, "POST");
      assert.equal(seen[0].headers.get("authorization"), "Bearer synthetic-session-token");
      assert.equal(seen[0].headers.get("x-organization-id"), VALID_ORG_ID);

      const quotaRes = await proxyPOST(
        makeReq(`${APP_ORIGIN}/api/backend/agents/finance`, {
          method: "POST",
          headers: { origin: APP_ORIGIN, "content-type": "application/json" },
          body: JSON.stringify({ start_date: "2026-01-01", end_date: "2026-01-31" }),
        }),
        { params: Promise.resolve({ path: ["agents", "finance"] }) }
      );
      assert.equal(quotaRes.status, 429);
      assert.equal(quotaRes.headers.get("retry-after"), "120");

      const downRes = await proxyPOST(
        makeReq(`${APP_ORIGIN}/api/backend/agents/operations`, {
          method: "POST",
          headers: { origin: APP_ORIGIN, "content-type": "application/json" },
          body: JSON.stringify({}),
        }),
        { params: Promise.resolve({ path: ["agents", "operations"] }) }
      );
      assert.equal(downRes.status, 503);
    } finally {
      globalThis.fetch = origFetch;
    }
  });

  it("agent UI and API modules never use browser storage or direct FastAPI calls", () => {
    for (const rel of [
      "components/insights/agent-runner-sheet.tsx",
      "lib/agents-api.ts",
      "lib/agents-helpers.ts",
      "lib/qualify-lead-config.ts",
    ]) {
      const source = fs.readFileSync(path.join(SRC_ROOT, rel), "utf8");
      assert.doesNotMatch(source, /localStorage|sessionStorage|document\.cookie|console\./);
      assert.doesNotMatch(source, /127\.0\.0\.1:8000|localhost:8000|https?:\/\/|\/api\/v1\/agents(?!\.py)/);
    }
  });
});

describe("AI catalog workflow readiness status", () => {
  it("marks business-event-dispatch as service_wired without claiming unwired", () => {
    const eventItem = WORKFLOW_INTELLIGENCE_STATUS.find(
      (item) => item.id === "business-event-dispatch"
    );
    assert.ok(eventItem);
    assert.equal(eventItem.status, "service_wired");
    assert.match(eventItem.summary, /six supported business event types/i);
    assert.doesNotMatch(eventItem.limitations.join(" "), /not currently called/i);
  });
});
