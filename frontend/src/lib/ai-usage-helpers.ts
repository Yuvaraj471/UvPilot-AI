import type { MemberRole } from "../types/api";
import type { AIInsightsUsageResponse } from "../types/agents";

export type AiUsageTone = "sage" | "amber" | "crimson" | "default";

export interface DerivedAiUsageMetrics {
  date: string;
  generations: number;
  dailyLimit: number | null;
  remaining: number | null;
  percentUsed: number | null;
  isOverLimit: boolean;
  tone: AiUsageTone;
  statusLabel: string;
  cacheHits: number;
  cacheMisses: number;
  cacheHitRate: number | null;
  quotaRejections: number;
  lastGeneratedAt: string | null;
  lastCacheHitAt: string | null;
}

/**
 * Only owner, admin, and manager roles may query GET /analytics/insights/usage.
 * Staff and unverified/loading roles must never trigger the request or display quota data.
 */
export function canViewAiUsage(
  role: MemberRole | null | undefined,
  roleReady: boolean
): boolean {
  if (!roleReady) return false;
  return role === "owner" || role === "admin" || role === "manager";
}

function toSafeNonNegativeInt(value: unknown): number {
  if (typeof value !== "number" || !Number.isFinite(value) || value < 0) {
    return 0;
  }
  return Math.floor(value);
}

/**
 * Runtime shape check so malformed responses fail cleanly instead of rendering fake zeros.
 */
export function isValidAiUsageResponse(
  payload: unknown
): payload is AIInsightsUsageResponse {
  if (!payload || typeof payload !== "object") return false;
  const candidate = payload as Record<string, unknown>;
  return (
    typeof candidate.organization_id === "string" &&
    candidate.organization_id.length > 0 &&
    typeof candidate.date === "string" &&
    /^\d{4}-\d{2}-\d{2}$/.test(candidate.date) &&
    typeof candidate.daily_limit === "number" &&
    Number.isFinite(candidate.daily_limit) &&
    candidate.daily_limit >= 0
  );
}

/**
 * Safely compute daily AI usage percentages and cache hit ratios without dividing by zero.
 */
export function computeAiUsageMetrics(
  usage: AIInsightsUsageResponse
): DerivedAiUsageMetrics {
  const generations = toSafeNonNegativeInt(usage.generations);
  const rawLimit = usage.daily_limit;
  const hasValidLimit =
    typeof rawLimit === "number" && Number.isFinite(rawLimit) && rawLimit > 0;
  const dailyLimit = hasValidLimit ? Math.floor(rawLimit) : null;

  const remaining =
    dailyLimit !== null ? Math.max(0, dailyLimit - generations) : null;
  const isOverLimit = dailyLimit !== null && generations >= dailyLimit;
  const rawPercent =
    dailyLimit !== null ? Math.round((generations / dailyLimit) * 100) : null;
  const percentUsed =
    rawPercent !== null ? Math.min(100, Math.max(0, rawPercent)) : null;

  let tone: AiUsageTone = "default";
  let statusLabel = "No daily cap configured";
  if (dailyLimit !== null && percentUsed !== null) {
    if (generations >= dailyLimit) {
      tone = "crimson";
      statusLabel = generations > dailyLimit ? "Over daily limit" : "Daily limit reached";
    } else if (percentUsed >= 75) {
      tone = "amber";
      statusLabel = "Approaching daily limit";
    } else {
      tone = "sage";
      statusLabel = "Within daily quota";
    }
  }

  const cacheHits = toSafeNonNegativeInt(usage.cache_hits);
  const cacheMisses = toSafeNonNegativeInt(usage.cache_misses);
  const totalLookups = cacheHits + cacheMisses;
  const cacheHitRate =
    totalLookups > 0 ? Math.round((cacheHits / totalLookups) * 100) : null;

  return {
    date: usage.date,
    generations,
    dailyLimit,
    remaining,
    percentUsed,
    isOverLimit,
    tone,
    statusLabel,
    cacheHits,
    cacheMisses,
    cacheHitRate,
    quotaRejections: toSafeNonNegativeInt(usage.quota_rejections),
    lastGeneratedAt:
      typeof usage.last_generated_at === "string" ? usage.last_generated_at : null,
    lastCacheHitAt:
      typeof usage.last_cache_hit_at === "string" ? usage.last_cache_hit_at : null,
  };
}
