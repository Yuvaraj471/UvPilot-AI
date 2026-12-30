import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { describe, it } from "node:test";
import { fileURLToPath } from "node:url";

import {
  buildCrmListParams,
  buildLeadQualificationLinks,
  getCrmPermissions,
  parseCrmPage,
  parseCrmTab,
  parseLeadStatus,
} from "../crm-helpers.ts";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const SRC_ROOT = path.resolve(__dirname, "../..");

function readSrc(relPath) {
  return fs.readFileSync(path.join(SRC_ROOT, relPath), "utf8");
}

describe("CRM URL parameter parsing", () => {
  it("parses tabs, lead statuses, and pages safely", () => {
    assert.equal(parseCrmTab("clients"), "clients");
    assert.equal(parseCrmTab("leads"), "leads");
    assert.equal(parseCrmTab("unknown"), "leads");
    assert.equal(parseCrmTab(null), "leads");

    assert.equal(parseLeadStatus("qualified"), "qualified");
    assert.equal(parseLeadStatus("converted"), "converted");
    assert.equal(parseLeadStatus("hot"), "");
    assert.equal(parseLeadStatus(null), "");

    assert.equal(parseCrmPage("3"), 3);
    assert.equal(parseCrmPage("0"), 1);
    assert.equal(parseCrmPage("-5"), 1);
    assert.equal(parseCrmPage("abc"), 1);
    assert.equal(parseCrmPage(null), 1);
  });
});

describe("buildCrmListParams", () => {
  it("builds exact backend query parameters with trimming and pagination", () => {
    assert.equal(
      buildCrmListParams({ page: 1, pageSize: 20, search: "   ", status: "" }),
      "skip=0&limit=20"
    );
    assert.equal(
      buildCrmListParams({
        page: 2,
        pageSize: 20,
        search: "  acme  ",
        status: "qualified",
      }),
      "skip=20&limit=20&search=acme&status=qualified"
    );
    assert.equal(
      buildCrmListParams({ page: -1, pageSize: 20, search: "beta" }),
      "skip=0&limit=20&search=beta"
    );
  });

  it("caps search length to backend 150-char limit", () => {
    const query = buildCrmListParams({
      page: 1,
      pageSize: 20,
      search: "x".repeat(220),
    });
    const parsed = new URLSearchParams(query);
    assert.equal(parsed.get("search")?.length, 150);
  });
});

describe("CRM permissions & AI qualification links", () => {
  it("matches backend RBAC for modify, delete, and AI qualification", () => {
    assert.deepEqual(getCrmPermissions("owner"), {
      canModify: true,
      canDelete: true,
      canQualifyWithAi: true,
    });
    assert.deepEqual(getCrmPermissions("admin"), {
      canModify: true,
      canDelete: true,
      canQualifyWithAi: true,
    });
    assert.deepEqual(getCrmPermissions("manager"), {
      canModify: true,
      canDelete: false,
      canQualifyWithAi: true,
    });
    assert.deepEqual(getCrmPermissions("staff"), {
      canModify: false,
      canDelete: false,
      canQualifyWithAi: false,
    });
    assert.deepEqual(getCrmPermissions(null), {
      canModify: false,
      canDelete: false,
      canQualifyWithAi: false,
    });
  });

  it("exposes verified qualification links only to manager+ roles", () => {
    assert.deepEqual(buildLeadQualificationLinks(false), []);
    const links = buildLeadQualificationLinks(true);
    assert.deepEqual(
      links.map((l) => l.href),
      ["/app/insights?tab=agents", "/app/automations"]
    );
  });
});

describe("CRM detail page accuracy contracts", () => {
  it("replaces stale unwired AI qualification notice on lead detail page", () => {
    const leadPage = readSrc("app/app/crm/leads/[leadId]/page.tsx");
    assert.doesNotMatch(leadPage, /not yet connected to a backend API endpoint/i);
    assert.match(leadPage, /buildLeadQualificationLinks/);
    assert.doesNotMatch(leadPage, /127\.0\.0\.1:8000/);
  });

  it("loads linked client invoices strictly through BFF client_id query", () => {
    const clientPage = readSrc("app/app/crm/clients/[clientId]/page.tsx");
    assert.match(clientPage, /\/invoices\?client_id=/);
    assert.match(clientPage, /formatMoney/);
    assert.doesNotMatch(clientPage, /127\.0\.0\.1:8000/);
  });
});
