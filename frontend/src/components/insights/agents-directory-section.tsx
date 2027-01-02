"use client";

import {
  ArrowRight,
  BarChart3,
  Bot,
  FolderKanban,
  Info,
  Landmark,
  Settings2,
  Sparkles,
  UserCheck,
  Workflow,
} from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  canUseSpecializedAgent,
  isSpecializedAgentSlug,
} from "@/lib/agents-helpers";
import {
  AI_AGENT_CATALOG_SUMMARY,
  AI_AGENTS_CATALOG,
  WORKFLOW_INTELLIGENCE_STATUS,
  type AiAgentCategory,
  type AiAgentSlug,
} from "@/lib/ai-agents-catalog";
import type { MemberRole } from "@/types/api";
import type { SpecializedAgentSlug } from "@/types/agents";
import { cn } from "@/lib/utils";

interface AgentsDirectorySectionProps {
  role: MemberRole | null;
  onSelectAgent: (slug: AiAgentSlug) => void;
  onRunAgent?: (slug: SpecializedAgentSlug) => void;
  onOpenInsights?: () => void;
}

const CATEGORY_LABELS: Record<AiAgentCategory, string> = {
  intelligence: "Intelligence",
  crm: "CRM",
  projects: "Projects",
  finance: "Finance",
  operations: "Operations",
};

function CategoryIcon({ category }: { category: AiAgentCategory }) {
  const iconClass = "h-4 w-4 shrink-0 text-navy-900";
  switch (category) {
    case "intelligence":
      return <BarChart3 className={iconClass} aria-hidden="true" />;
    case "crm":
      return <UserCheck className={iconClass} aria-hidden="true" />;
    case "projects":
      return <FolderKanban className={iconClass} aria-hidden="true" />;
    case "finance":
      return <Landmark className={iconClass} aria-hidden="true" />;
    case "operations":
      return <Settings2 className={iconClass} aria-hidden="true" />;
  }
}

export function AgentsDirectorySection({
  role,
  onSelectAgent,
  onRunAgent,
  onOpenInsights,
}: AgentsDirectorySectionProps) {
  return (
    <div className="space-y-5">
      {/* Honest Availability Notice */}
      <div className="flex items-start gap-2.5 rounded-xl border border-ivory-300 bg-ivory-50/80 px-4 py-3 text-xs leading-relaxed text-ink-secondary">
        <Info
          aria-hidden="true"
          className="mt-0.5 h-4 w-4 shrink-0 text-navy-700"
        />
        <p>
          <strong className="font-semibold text-navy-900">
            All {AI_AGENT_CATALOG_SUMMARY.liveApiCount} of{" "}
            {AI_AGENT_CATALOG_SUMMARY.totalAgents} AI agents
          </strong>{" "}
          are available through live, read-only HTTP APIs protected by
          organization isolation, role checks, and Redis AI quotas. Generated
          outputs are advisory recommendations only — none of the agents modify
          business records automatically.
        </p>
      </div>

      {/* Summary Counts Strip */}
      <section aria-label="AI agent availability summary">
        <dl className="grid grid-cols-2 gap-3 lg:grid-cols-4">
          <div className="rounded-xl border border-ivory-200 bg-white p-4">
            <dt className="text-xs font-medium text-ink-muted">Total Agents</dt>
            <dd className="mt-1.5 text-2xl font-semibold text-navy-900 tabular-nums">
              {AI_AGENT_CATALOG_SUMMARY.totalAgents}
            </dd>
          </div>
          <div className="rounded-xl border border-ivory-200 bg-white p-4">
            <dt className="text-xs font-medium text-ink-muted">
              Live HTTP API
            </dt>
            <dd className="mt-1.5 text-2xl font-semibold text-status-sage tabular-nums">
              {AI_AGENT_CATALOG_SUMMARY.liveApiCount}
            </dd>
          </div>
          <div className="rounded-xl border border-ivory-200 bg-white p-4">
            <dt className="text-xs font-medium text-ink-muted">
              Advisory / Read-Only
            </dt>
            <dd className="mt-1.5 text-2xl font-semibold text-navy-900 tabular-nums">
              {AI_AGENT_CATALOG_SUMMARY.totalAgents -
                AI_AGENT_CATALOG_SUMMARY.writeEnabledCount}
            </dd>
          </div>
          <div className="rounded-xl border border-ivory-200 bg-white p-4">
            <dt className="text-xs font-medium text-ink-muted">
              Write-Enabled
            </dt>
            <dd className="mt-1.5 text-2xl font-semibold text-navy-900 tabular-nums">
              {AI_AGENT_CATALOG_SUMMARY.writeEnabledCount}
            </dd>
          </div>
        </dl>
      </section>

      {/* Five-Agent Directory */}
      <section
        aria-labelledby="agents-directory-heading"
        className="space-y-3"
      >
        <div>
          <h2
            id="agents-directory-heading"
            className="inline-flex items-center gap-1.5 text-sm font-semibold text-navy-900"
          >
            <Bot className="h-4 w-4 text-navy-900" aria-hidden="true" />
            Specialized AI Agents
          </h2>
          <p className="mt-0.5 text-xs text-ink-muted">
            Verified implementation status, access mode, capabilities, and
            limitations for every agent in the backend repository.
          </p>
        </div>

        <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
          {AI_AGENTS_CATALOG.map((agent) => {
            const isLive = agent.availability === "live_api";

            return (
              <article
                key={agent.slug}
                className={cn(
                  "flex flex-col rounded-xl border bg-white p-4 sm:p-5",
                  isLive ? "border-status-sage/35" : "border-ivory-200"
                )}
              >
                {/* Card Header */}
                <div className="flex flex-col gap-2 sm:flex-row sm:items-start sm:justify-between">
                  <div className="flex min-w-0 items-start gap-2.5">
                    <div className="mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-ivory-200 bg-ivory-50">
                      <CategoryIcon category={agent.category} />
                    </div>
                    <div className="min-w-0">
                      <h3 className="text-sm font-semibold text-navy-900">
                        {agent.name}
                      </h3>
                      <p className="text-[11px] text-ink-muted">
                        {CATEGORY_LABELS[agent.category]} ·{" "}
                        {agent.accessModeLabel}
                      </p>
                    </div>
                  </div>

                  <Badge
                    variant={isLive ? "sage" : "default"}
                    className="w-fit shrink-0 text-[10.5px] font-medium"
                  >
                    {agent.availabilityLabel}
                  </Badge>
                </div>

                {/* Purpose */}
                <p className="mt-3 text-xs leading-relaxed text-ink-secondary">
                  {agent.businessPurpose}
                </p>

                {/* Endpoint Status */}
                <div className="mt-3 rounded-lg border border-ivory-200 bg-ivory-50/60 px-3 py-2 text-[11px]">
                  <span className="font-medium text-ink-muted">
                    HTTP Endpoint:{" "}
                  </span>
                  {agent.httpEndpoint ? (
                    <code className="font-mono text-navy-900 [overflow-wrap:anywhere]">
                      {agent.httpEndpoint}
                    </code>
                  ) : (
                    <span className="text-ink-secondary">
                      Not exposed over HTTP (cannot be invoked from the web app)
                    </span>
                  )}
                </div>

                {/* Verified Capabilities & Limitations */}
                <div className="mt-3.5 grid flex-1 grid-cols-1 gap-3 sm:grid-cols-2">
                  <div className="min-w-0">
                    <h4 className="text-[11px] font-semibold uppercase tracking-wide text-ink-muted">
                      Verified capabilities
                    </h4>
                    <ul className="mt-1.5 space-y-1 text-xs leading-relaxed text-ink-secondary">
                      {agent.supportedCapabilities.map((item, idx) => (
                        <li
                          key={`${agent.slug}-cap-${idx}`}
                          className="flex items-start gap-1.5"
                        >
                          <span
                            aria-hidden="true"
                            className={cn(
                              "mt-1.5 h-1.5 w-1.5 shrink-0 rounded-full",
                              isLive ? "bg-status-sage" : "bg-navy-600/45"
                            )}
                          />
                          <span className="[overflow-wrap:anywhere]">{item}</span>
                        </li>
                      ))}
                    </ul>
                  </div>

                  <div className="min-w-0">
                    <h4 className="text-[11px] font-semibold uppercase tracking-wide text-ink-muted">
                      Current limitations
                    </h4>
                    <ul className="mt-1.5 space-y-1 text-xs leading-relaxed text-ink-secondary">
                      {agent.limitations.map((item, idx) => (
                        <li
                          key={`${agent.slug}-lim-${idx}`}
                          className="flex items-start gap-1.5"
                        >
                          <span
                            aria-hidden="true"
                            className="mt-1.5 h-1.5 w-1.5 shrink-0 rounded-full bg-ivory-300"
                          />
                          <span className="[overflow-wrap:anywhere]">{item}</span>
                        </li>
                      ))}
                    </ul>
                  </div>
                </div>

                {/* Footer Actions */}
                <div className="mt-4 flex flex-col gap-2 border-t border-ivory-100 pt-3 sm:flex-row sm:items-center sm:justify-between">
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    aria-label={`View details for ${agent.name}`}
                    onClick={() => onSelectAgent(agent.slug)}
                    className="h-9 w-full focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-navy-900 focus-visible:ring-offset-2 sm:w-auto"
                  >
                    View details
                  </Button>

                  {agent.slug === "insights" && isLive && onOpenInsights && (
                    <Button
                      type="button"
                      variant="default"
                      size="sm"
                      onClick={onOpenInsights}
                      className="h-9 w-full focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-navy-900 focus-visible:ring-offset-2 sm:w-auto"
                    >
                      Open Insights
                      <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
                    </Button>
                  )}

                  {isSpecializedAgentSlug(agent.slug) &&
                    isLive &&
                    onRunAgent &&
                    (() => {
                      const specializedSlug = agent.slug;
                      const permitted = canUseSpecializedAgent(
                        specializedSlug,
                        role
                      );
                      return (
                        <Button
                          type="button"
                          variant={permitted ? "default" : "outline"}
                          size="sm"
                          disabled={!permitted}
                          title={
                            permitted
                              ? `Run ${agent.name}`
                              : `Permitted roles: ${agent.allowedRoles.join(", ")}`
                          }
                          onClick={() => onRunAgent(specializedSlug)}
                          className="h-9 w-full focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-navy-900 focus-visible:ring-offset-2 sm:w-auto"
                        >
                          <Sparkles className="h-3.5 w-3.5" aria-hidden="true" />
                          {permitted ? "Run agent" : "Role restricted"}
                        </Button>
                      );
                    })()}
                </div>
              </article>
            );
          })}
        </div>
      </section>

      {/* Related Backend Workflow Foundations */}
      <section
        aria-labelledby="workflow-foundations-heading"
        className="space-y-3 rounded-xl border border-ivory-200 bg-white p-4 sm:p-5"
      >
        <div>
          <h2
            id="workflow-foundations-heading"
            className="inline-flex items-center gap-1.5 text-sm font-semibold text-navy-900"
          >
            <Workflow className="h-4 w-4 text-navy-900" aria-hidden="true" />
            Related AI &amp; Event Workflow Foundations
          </h2>
          <p className="mt-0.5 text-xs text-ink-muted">
            Additional backend modules separate from the five read-only
            specialized agents. Both business-event triggers and the
            policy-gated LangGraph workflow (
            <code className="rounded bg-ivory-100 px-1 py-0.5 font-mono text-[11px] text-navy-900">
              qualify_lead_ai
            </code>
            ) are registered in the automation runner; actions requiring
            approval always pause for human review before executing.
          </p>
        </div>

        <div className="grid grid-cols-1 gap-3 lg:grid-cols-2">
          {WORKFLOW_INTELLIGENCE_STATUS.map((item) => (
            <article
              key={item.id}
              className="space-y-2.5 rounded-lg border border-ivory-200 bg-ivory-50/50 p-4"
            >
              <div className="flex flex-col gap-1.5 sm:flex-row sm:items-start sm:justify-between">
                <div className="min-w-0">
                  <h3 className="text-xs font-semibold text-navy-900">
                    {item.name}
                  </h3>
                  <p className="text-[11px] text-ink-muted">{item.kindLabel}</p>
                </div>
                <Badge
                  variant="default"
                  className="w-fit shrink-0 text-[10.5px] font-medium"
                >
                  {item.statusLabel}
                </Badge>
              </div>

              <p className="text-xs leading-relaxed text-ink-secondary">
                {item.summary}
              </p>

              <ul className="space-y-1 text-[11.5px] leading-relaxed text-ink-secondary">
                {item.details.map((detail, idx) => (
                  <li
                    key={`${item.id}-det-${idx}`}
                    className="flex items-start gap-1.5"
                  >
                    <span
                      aria-hidden="true"
                      className="mt-1.5 h-1.5 w-1.5 shrink-0 rounded-full bg-navy-600/45"
                    />
                    <span className="[overflow-wrap:anywhere]">{detail}</span>
                  </li>
                ))}
              </ul>

              <ul className="space-y-1 border-t border-ivory-200 pt-2 text-[11px] leading-relaxed text-ink-muted">
                {item.limitations.map((lim, idx) => (
                  <li key={`${item.id}-lim-${idx}`} className="[overflow-wrap:anywhere]">
                    • {lim}
                  </li>
                ))}
              </ul>
            </article>
          ))}
        </div>
      </section>
    </div>
  );
}
