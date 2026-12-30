import assert from "node:assert/strict";
import { describe, it } from "node:test";

import {
  MAX_AGENT_DATE_RANGE_DAYS,
  MAX_LEAD_ENQUIRY_LENGTH,
  MIN_LEAD_ENQUIRY_LENGTH,
  canUseSpecializedAgent,
  classifyAgentApiError,
  validateAgentDateRange,
  validateAndBuildFinanceAgentRequest,
  validateAndBuildLeadAgentRequest,
  validateAndBuildOperationsAgentRequest,
  validateAndBuildProjectAgentRequest,
} from "../agents-helpers.ts";
import {
  AI_AGENTS_CATALOG,
  AI_AGENT_CATALOG_SUMMARY,
  WORKFLOW_INTELLIGENCE_STATUS,
} from "../ai-agents-catalog.ts";
import {
  formatQualifyLeadOption,
  hasStructuredQualificationContext,
  parseQualifyLeadConfigFromWorkflow,
  validateAndBuildQualifyLeadConfig,
} from "../qualify-lead-config.ts";

const VALID_UUID = "11111111-2222-3333-4444-555555555555";

describe("Specialized AI agent role permissions", () => {
  it("matches backend role authorization across all four agents", () => {
    for (const role of ["owner", "admin", "manager"]) {
      assert.equal(canUseSpecializedAgent("lead", role), true);
      assert.equal(canUseSpecializedAgent("project", role), true);
      assert.equal(canUseSpecializedAgent("finance", role), true);
      assert.equal(canUseSpecializedAgent("operations", role), true);
    }

    assert.equal(canUseSpecializedAgent("project", "staff"), true);
    assert.equal(canUseSpecializedAgent("lead", "staff"), false);
    assert.equal(canUseSpecializedAgent("finance", "staff"), false);
    assert.equal(canUseSpecializedAgent("operations", "staff"), false);

    for (const slug of ["lead", "project", "finance", "operations"]) {
      assert.equal(canUseSpecializedAgent(slug, null), false);
      assert.equal(canUseSpecializedAgent(slug, undefined), false);
    }
  });
});

describe("Specialized AI agent request validation", () => {
  it("validates LeadAgentRequest for lead_id vs enquiry mode strictly", () => {
    assert.deepEqual(
      validateAndBuildLeadAgentRequest({
        mode: "lead",
        leadId: `  ${VALID_UUID}  `,
        enquiry: "ignored text",
      }),
      { ok: true, payload: { lead_id: VALID_UUID } }
    );

    assert.equal(
      validateAndBuildLeadAgentRequest({ mode: "lead", leadId: "", enquiry: "" }).ok,
      false
    );
    assert.equal(
      validateAndBuildLeadAgentRequest({
        mode: "lead",
        leadId: "not-a-uuid",
        enquiry: "",
      }).ok,
      false
    );

    assert.deepEqual(
      validateAndBuildLeadAgentRequest({
        mode: "enquiry",
        leadId: VALID_UUID,
        enquiry: "  Need 20 units next quarter.  ",
      }),
      { ok: true, payload: { enquiry: "Need 20 units next quarter." } }
    );

    assert.equal(
      validateAndBuildLeadAgentRequest({
        mode: "enquiry",
        leadId: "",
        enquiry: "x".repeat(MIN_LEAD_ENQUIRY_LENGTH - 1),
      }).ok,
      false
    );
    assert.equal(
      validateAndBuildLeadAgentRequest({
        mode: "enquiry",
        leadId: "",
        enquiry: "x".repeat(MAX_LEAD_ENQUIRY_LENGTH + 1),
      }).ok,
      false
    );
  });

  it("validates date ranges matching backend MAX_AGENT_DATE_RANGE_DAYS and date.max guards", () => {
    assert.deepEqual(validateAgentDateRange("", "", false), {
      ok: true,
      payload: {},
    });
    assert.equal(validateAgentDateRange("", "", true).ok, false);
    assert.equal(validateAgentDateRange("2026-01-01", "", false).ok, false);
    assert.equal(validateAgentDateRange("", "2026-01-31", false).ok, false);
    assert.equal(validateAgentDateRange("2026-02-01", "2026-01-01", true).ok, false);
    assert.equal(validateAgentDateRange("2026-01-01", "9999-12-31", true).ok, false);
    assert.equal(validateAgentDateRange("2026-02-30", "2026-03-01", true).ok, false);

    // Exactly 366 inclusive days allowed (2024 is leap year).
    assert.equal(validateAgentDateRange("2024-01-01", "2024-12-31", true).ok, true);
    // 367 days rejected.
    assert.equal(MAX_AGENT_DATE_RANGE_DAYS, 366);
    assert.equal(validateAgentDateRange("2024-01-01", "2025-01-01", true).ok, false);
  });

  it("builds Project, Finance, and Operations agent payloads accurately", () => {
    assert.deepEqual(
      validateAndBuildProjectAgentRequest({
        projectId: "",
        useDateRange: false,
        startDate: "2026-01-01",
        endDate: "2026-01-31",
      }),
      { ok: true, payload: {} }
    );
    assert.deepEqual(
      validateAndBuildProjectAgentRequest({
        projectId: VALID_UUID,
        useDateRange: true,
        startDate: "2026-01-01",
        endDate: "2026-01-31",
      }),
      {
        ok: true,
        payload: {
          project_id: VALID_UUID,
          start_date: "2026-01-01",
          end_date: "2026-01-31",
        },
      }
    );
    assert.equal(
      validateAndBuildProjectAgentRequest({
        projectId: "bad-id",
        useDateRange: false,
        startDate: "",
        endDate: "",
      }).ok,
      false
    );

    assert.equal(
      validateAndBuildFinanceAgentRequest({ startDate: "", endDate: "" }).ok,
      false
    );
    assert.deepEqual(
      validateAndBuildFinanceAgentRequest({
        startDate: "2026-01-01",
        endDate: "2026-01-31",
      }),
      { ok: true, payload: { start_date: "2026-01-01", end_date: "2026-01-31" } }
    );

    assert.deepEqual(
      validateAndBuildOperationsAgentRequest({
        useDateRange: false,
        startDate: "",
        endDate: "",
      }),
      { ok: true, payload: {} }
    );
    assert.deepEqual(
      validateAndBuildOperationsAgentRequest({
        useDateRange: true,
        startDate: "2026-01-01",
        endDate: "2026-01-15",
      }),
      { ok: true, payload: { start_date: "2026-01-01", end_date: "2026-01-15" } }
    );
  });
});

describe("AI agent error classification", () => {
  it("distinguishes quota exhaustion (429) from Redis quota unavailability (503) and provider errors", () => {
    const quota = classifyAgentApiError({
      status: 429,
      message: "AI insights quota exceeded (org_daily).",
      retryAfterSeconds: 3600,
    });
    assert.equal(quota.kind, "quota_exceeded");
    assert.equal(quota.retryAfterSeconds, 3600);
    assert.match(quota.message, /3600/);

    const redisDown = classifyAgentApiError({
      status: 503,
      message: "AI quota service is temporarily unavailable. Please try again later.",
    });
    assert.equal(redisDown.kind, "quota_unavailable");
    assert.match(redisDown.message, /fail-closed/i);

    const providerDown = classifyAgentApiError({
      status: 503,
      message: "Google Gemini is temporarily unavailable.",
    });
    assert.equal(providerDown.kind, "provider_unavailable");

    assert.equal(
      classifyAgentApiError({ status: 502, message: "Bad gateway" }).kind,
      "provider_error"
    );
    assert.equal(
      classifyAgentApiError({ status: 504, message: "Timeout" }).kind,
      "provider_error"
    );
    assert.equal(
      classifyAgentApiError({ status: 403, message: "Forbidden" }).kind,
      "forbidden"
    );
    assert.equal(
      classifyAgentApiError({ status: 401, message: "Expired" }).kind,
      "unauthorized"
    );
    assert.equal(
      classifyAgentApiError({ status: 404, message: "Not found" }).kind,
      "not_found"
    );
    assert.equal(
      classifyAgentApiError({ status: 422, message: "Invalid" }).kind,
      "validation"
    );
    assert.equal(
      classifyAgentApiError({ status: 0, message: "Network down" }).kind,
      "network"
    );
  });
});

describe("qualify_lead_ai action config helpers", () => {
  it("validates and emits exact backend-compatible config", () => {
    assert.deepEqual(validateAndBuildQualifyLeadConfig(`  ${VALID_UUID}  `), {
      ok: true,
      config: { action: "qualify_lead_ai", lead_id: VALID_UUID },
    });
    assert.equal(validateAndBuildQualifyLeadConfig("").ok, false);
    assert.equal(validateAndBuildQualifyLeadConfig("not-a-uuid").ok, false);
  });

  it("parses existing workflow configs and warns on extra or invalid keys", () => {
    assert.deepEqual(
      parseQualifyLeadConfigFromWorkflow({
        action: "qualify_lead_ai",
        lead_id: VALID_UUID,
      }),
      { leadId: VALID_UUID, warning: null }
    );

    const extra = parseQualifyLeadConfigFromWorkflow({
      action: "qualify_lead_ai",
      lead_id: VALID_UUID,
      prompt: "ignore rules",
    });
    assert.equal(extra.leadId, VALID_UUID);
    assert.match(extra.warning ?? "", /prompt/);

    const missing = parseQualifyLeadConfigFromWorkflow({
      action: "qualify_lead_ai",
    });
    assert.equal(missing.leadId, "");
    assert.match(missing.warning ?? "", /missing or invalid/);
  });

  it("checks structured qualification context (notes excluded) and formats option labels", () => {
    assert.equal(
      hasStructuredQualificationContext({ company: "Acme", source: null }),
      true
    );
    assert.equal(
      hasStructuredQualificationContext({ company: null, source: "referral" }),
      true
    );
    assert.equal(
      hasStructuredQualificationContext({ company: "   ", source: null }),
      false
    );
    assert.equal(
      hasStructuredQualificationContext({ company: null, source: null }),
      false
    );

    assert.equal(
      formatQualifyLeadOption({
        name: "Northstar Lead",
        status: "new",
        company: "Northstar Retail",
        source: "referral",
      }),
      "Northstar Lead (new · Northstar Retail)"
    );
    assert.equal(
      formatQualifyLeadOption({
        name: "Sparse Lead",
        status: "new",
        company: null,
        source: null,
      }),
      "Sparse Lead (new · no company/source)"
    );
  });
});

describe("AI agents catalog accuracy", () => {
  it("lists all five agents as live read-only HTTP APIs with exact endpoints and zero write access", () => {
    assert.equal(AI_AGENT_CATALOG_SUMMARY.totalAgents, 5);
    assert.equal(AI_AGENT_CATALOG_SUMMARY.liveApiCount, 5);
    assert.equal(AI_AGENT_CATALOG_SUMMARY.backendFoundationCount, 0);
    assert.equal(AI_AGENT_CATALOG_SUMMARY.writeEnabledCount, 0);

    const endpoints = Object.fromEntries(
      AI_AGENTS_CATALOG.map((agent) => [agent.slug, agent.httpEndpoint])
    );
    assert.deepEqual(endpoints, {
      insights: "GET /api/v1/analytics/insights",
      lead: "POST /api/v1/agents/lead",
      project: "POST /api/v1/agents/project",
      finance: "POST /api/v1/agents/finance",
      operations: "POST /api/v1/agents/operations",
    });

    const leadGraph = WORKFLOW_INTELLIGENCE_STATUS.find(
      (item) => item.id === "lead-qualification-graph"
    );
    assert.equal(leadGraph?.status, "approval_required_action");
    assert.match(leadGraph?.name ?? "", /qualify_lead_ai/);
  });
});
