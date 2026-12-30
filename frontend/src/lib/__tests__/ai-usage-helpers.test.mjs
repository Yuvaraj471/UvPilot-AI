import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { describe, it } from "node:test";
import { fileURLToPath } from "node:url";

import {
  canViewAiUsage,
  computeAiUsageMetrics,
  isValidAiUsageResponse,
} from "../ai-usage-helpers.ts";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const SRC_ROOT = path.resolve(__dirname, "../..");

function readSrc(relPath) {
  return fs.readFileSync(path.join(SRC_ROOT, relPath), "utf8");
}

const baseUsage = {
  organization_id: "11111111-2222-3333-4444-555555555555",
  date: "2026-12-30",
  generations: 10,
  cache_hits: 6,
  cache_misses: 4,
  quota_rejections: 0,
  last_generated_at: "2026-12-30T08:30:00Z",
  last_cache_hit_at: "2026-12-30T08:45:00Z",
  daily_limit: 50,
};

describe("canViewAiUsage RBAC", () => {
  it("allows only owner, admin, and manager when roleReady is true", () => {
    assert.equal(canViewAiUsage("owner", true), true);
    assert.equal(canViewAiUsage("admin", true), true);
    assert.equal(canViewAiUsage("manager", true), true);
    assert.equal(canViewAiUsage("staff", true), false);
    assert.equal(canViewAiUsage(null, true), false);
    assert.equal(canViewAiUsage(undefined, true), false);
    assert.equal(canViewAiUsage("owner", false), false);
  });
});

describe("isValidAiUsageResponse", () => {
  it("accepts valid backend responses and rejects malformed payloads", () => {
    assert.equal(isValidAiUsageResponse(baseUsage), true);
    assert.equal(isValidAiUsageResponse(null), false);
    assert.equal(isValidAiUsageResponse({}), false);
    assert.equal(isValidAiUsageResponse({ ...baseUsage, date: "invalid" }), false);
    assert.equal(
      isValidAiUsageResponse({ ...baseUsage, daily_limit: -1 }),
      false
    );
    assert.equal(
      isValidAiUsageResponse({ ...baseUsage, daily_limit: Number.NaN }),
      false
    );
  });
});

describe("computeAiUsageMetrics", () => {
  it("derives exact percentages, remaining quota, and cache hit rate", () => {
    const m = computeAiUsageMetrics(baseUsage);
    assert.equal(m.generations, 10);
    assert.equal(m.dailyLimit, 50);
    assert.equal(m.remaining, 40);
    assert.equal(m.percentUsed, 20);
    assert.equal(m.isOverLimit, false);
    assert.equal(m.tone, "sage");
    assert.equal(m.statusLabel, "Within daily quota");
    assert.equal(m.cacheHitRate, 60);
  });

  it("handles zero daily_limit and zero cache lookups without dividing by zero", () => {
    const m = computeAiUsageMetrics({
      ...baseUsage,
      generations: 5,
      cache_hits: 0,
      cache_misses: 0,
      daily_limit: 0,
    });
    assert.equal(m.dailyLimit, null);
    assert.equal(m.remaining, null);
    assert.equal(m.percentUsed, null);
    assert.equal(m.cacheHitRate, null);
    assert.equal(m.tone, "default");
  });

  it("handles amber threshold, exact limit, and over-limit safely", () => {
    const amber = computeAiUsageMetrics({ ...baseUsage, generations: 40 });
    assert.equal(amber.tone, "amber");
    assert.equal(amber.percentUsed, 80);
    assert.equal(amber.remaining, 10);

    const exact = computeAiUsageMetrics({ ...baseUsage, generations: 50 });
    assert.equal(exact.tone, "crimson");
    assert.equal(exact.isOverLimit, true);
    assert.equal(exact.remaining, 0);
    assert.equal(exact.percentUsed, 100);
    assert.equal(exact.statusLabel, "Daily limit reached");

    const over = computeAiUsageMetrics({ ...baseUsage, generations: 65 });
    assert.equal(over.tone, "crimson");
    assert.equal(over.isOverLimit, true);
    assert.equal(over.remaining, 0);
    assert.equal(over.percentUsed, 100);
    assert.equal(over.statusLabel, "Over daily limit");
  });

  it("sanitizes negative or non-finite numeric fields", () => {
    const m = computeAiUsageMetrics({
      ...baseUsage,
      generations: -4,
      cache_hits: Number.NaN,
      cache_misses: -2,
      quota_rejections: Number.POSITIVE_INFINITY,
    });
    assert.equal(m.generations, 0);
    assert.equal(m.cacheHits, 0);
    assert.equal(m.cacheMisses, 0);
    assert.equal(m.cacheHitRate, null);
    assert.equal(m.quotaRejections, 0);
  });
});

describe("AI usage component security & accessibility contracts", () => {
  it("gates fetches to authorized roles via BFF and uses accessible progressbar", () => {
    const card = readSrc("components/insights/ai-usage-card.tsx");
    assert.match(card, /canViewAiUsage\(role,\s*roleReady\)/);
    assert.match(card, /fetchAiInsightsUsage\(/);
    assert.match(card, /role="progressbar"/);
    assert.doesNotMatch(card, /127\.0\.0\.1:8000/);
    assert.doesNotMatch(card, /localStorage|sessionStorage/);
  });
});
