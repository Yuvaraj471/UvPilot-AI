"use client";

import {
  ArrowRight,
  BarChart3,
  CheckCircle2,
  FolderKanban,
  Info,
  Landmark,
  Lock,
  Settings2,
  Sparkles,
  UserCheck,
} from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetTitle,
} from "@/components/ui/sheet";
import {
  canUseSpecializedAgent,
  isSpecializedAgentSlug,
} from "@/lib/agents-helpers";
import {
  getAgentBySlug,
  type AiAgentCategory,
  type AiAgentSlug,
} from "@/lib/ai-agents-catalog";
import type { MemberRole } from "@/types/api";
import type { SpecializedAgentSlug } from "@/types/agents";
import { cn } from "@/lib/utils";

interface AgentDetailSheetProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  agentSlug: AiAgentSlug | null;
  role?: MemberRole | null;
  onOpenInsights?: () => void;
  onRunAgent?: (slug: SpecializedAgentSlug) => void;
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

export function AgentDetailSheet({
  open,
  onOpenChange,
  agentSlug,
  role = null,
  onOpenInsights,
  onRunAgent,
}: AgentDetailSheetProps) {
  const agent = agentSlug ? getAgentBySlug(agentSlug) : undefined;
  const isLive = agent?.availability === "live_api";

  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      <SheetContent
        closeLabel="Close agent details"
        className="flex h-dvh w-full max-w-xl flex-col gap-0 overflow-y-auto bg-white p-0"
      >
        {/* Header */}
        <div className="border-b border-ivory-200 px-5 py-4 pr-16 sm:px-6">
          {agent ? (
            <>
              <div className="flex flex-wrap items-center gap-2">
                <Badge
                  variant={isLive ? "sage" : "default"}
                  className="text-[11px] font-medium"
                >
                  {agent.availabilityLabel}
                </Badge>
                <Badge variant="navySoft" className="text-[11px] font-medium">
                  {agent.accessModeLabel}
                </Badge>
              </div>

              <div className="mt-2.5 flex items-start gap-2.5">
                <div className="mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-ivory-200 bg-ivory-50">
                  <CategoryIcon category={agent.category} />
                </div>
                <div className="min-w-0">
                  <SheetTitle className="font-sans text-base font-semibold text-navy-900 [overflow-wrap:anywhere]">
                    {agent.name}
                  </SheetTitle>
                  <p className="text-xs text-ink-muted">
                    {CATEGORY_LABELS[agent.category]}
                  </p>
                </div>
              </div>

              <SheetDescription className="mt-2.5 text-xs leading-relaxed text-ink-secondary [overflow-wrap:anywhere]">
                {agent.businessPurpose}
              </SheetDescription>
            </>
          ) : (
            <>
              <SheetTitle className="font-sans text-base font-semibold text-navy-900">
                Agent details
              </SheetTitle>
              <SheetDescription className="mt-1 text-xs text-ink-muted">
                No agent selected.
              </SheetDescription>
            </>
          )}
        </div>

        {/* Body */}
        {agent && (
          <div className="flex-1 space-y-5 px-5 py-5 sm:px-6">
            {/* Availability & Execution Notice */}
            <div
              className={cn(
                "flex items-start gap-2.5 rounded-xl border px-3.5 py-3 text-xs leading-relaxed",
                isLive
                  ? "border-status-sage/25 bg-status-sage-soft/55 text-navy-900"
                  : "border-ivory-300 bg-ivory-50/80 text-ink-secondary"
              )}
            >
              {isLive ? (
                <CheckCircle2
                  aria-hidden="true"
                  className="mt-0.5 h-4 w-4 shrink-0 text-status-sage"
                />
              ) : (
                <Info
                  aria-hidden="true"
                  className="mt-0.5 h-4 w-4 shrink-0 text-navy-700"
                />
              )}
              <p>
                {isLive
                  ? "This agent is exposed over an authenticated, organization-scoped HTTP API protected by role checks and Redis AI quotas. Outputs are advisory recommendations only and never modify records."
                  : "Backend foundation only. This agent is not exposed through any HTTP endpoint and cannot be invoked from the web application today."}
              </p>
            </div>

            {/* Technical & Governance Specification */}
            <section
              aria-labelledby="agent-spec-heading"
              className="space-y-3 rounded-xl border border-ivory-200 bg-ivory-50/70 p-4"
            >
              <h3
                id="agent-spec-heading"
                className="text-xs font-semibold uppercase tracking-wide text-ink-muted"
              >
                Implementation &amp; Access Details
              </h3>

              <dl className="grid grid-cols-1 gap-3 text-xs sm:grid-cols-2">
                <div className="min-w-0">
                  <dt className="text-ink-muted">Model provider</dt>
                  <dd className="mt-0.5 font-medium text-navy-900 [overflow-wrap:anywhere]">
                    {agent.modelProvider}
                  </dd>
                </div>

                <div className="min-w-0">
                  <dt className="text-ink-muted">Write access</dt>
                  <dd className="mt-0.5 inline-flex items-center gap-1 font-medium text-navy-900">
                    <Lock
                      aria-hidden="true"
                      className="h-3.5 w-3.5 shrink-0 text-ink-muted"
                    />
                    None (read-only / advisory)
                  </dd>
                </div>

                <div className="min-w-0 sm:col-span-2">
                  <dt className="text-ink-muted">HTTP endpoint</dt>
                  <dd className="mt-0.5 font-medium text-navy-900 [overflow-wrap:anywhere]">
                    {agent.httpEndpoint ? (
                      <code className="rounded bg-white px-1.5 py-0.5 font-mono text-[11px] text-navy-900">
                        {agent.httpEndpoint}
                      </code>
                    ) : (
                      <span className="text-ink-secondary">
                        Not exposed over HTTP
                      </span>
                    )}
                  </dd>
                </div>

                <div className="min-w-0">
                  <dt className="text-ink-muted">Permitted roles</dt>
                  <dd className="mt-0.5 font-medium text-navy-900 [overflow-wrap:anywhere]">
                    {agent.allowedRoles.length > 0 ? (
                      <span className="capitalize">
                        {agent.allowedRoles.join(", ")}
                      </span>
                    ) : (
                      <span className="font-normal text-ink-secondary">
                        Not applicable (no HTTP endpoint)
                      </span>
                    )}
                  </dd>
                </div>

                <div className="min-w-0">
                  <dt className="text-ink-muted">Backend module</dt>
                  <dd className="mt-0.5 [overflow-wrap:anywhere]">
                    <code className="rounded bg-white px-1.5 py-0.5 font-mono text-[11px] text-navy-900">
                      {agent.backendModule}
                    </code>
                  </dd>
                </div>

                <div className="min-w-0 sm:col-span-2">
                  <dt className="text-ink-muted">Input contract</dt>
                  <dd className="mt-0.5 leading-relaxed text-ink-secondary [overflow-wrap:anywhere]">
                    {agent.inputContract}
                  </dd>
                </div>

                <div className="min-w-0 sm:col-span-2">
                  <dt className="text-ink-muted">Output schema</dt>
                  <dd className="mt-0.5 leading-relaxed text-navy-900 [overflow-wrap:anywhere]">
                    <code className="rounded bg-white px-1.5 py-0.5 font-mono text-[11px] text-navy-900">
                      {agent.outputSchema}
                    </code>
                  </dd>
                </div>

                <div className="min-w-0 sm:col-span-2">
                  <dt className="text-ink-muted">Data access</dt>
                  <dd className="mt-0.5 leading-relaxed text-ink-secondary [overflow-wrap:anywhere]">
                    {agent.dataAccess}
                  </dd>
                </div>

                <div className="min-w-0 sm:col-span-2">
                  <dt className="text-ink-muted">Approval behavior</dt>
                  <dd className="mt-0.5 leading-relaxed text-ink-secondary [overflow-wrap:anywhere]">
                    {agent.approvalPolicy}
                  </dd>
                </div>
              </dl>
            </section>

            {/* Verified Capabilities */}
            <section
              aria-labelledby="agent-capabilities-heading"
              className="space-y-2.5"
            >
              <h3
                id="agent-capabilities-heading"
                className="text-xs font-semibold uppercase tracking-wide text-ink-muted"
              >
                Verified Capabilities
              </h3>
              <ul className="space-y-1.5 text-xs leading-relaxed text-ink-secondary">
                {agent.supportedCapabilities.map((item, idx) => (
                  <li
                    key={`${agent.slug}-cap-${idx}`}
                    className="flex items-start gap-2"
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
            </section>

            {/* Known Limitations */}
            <section
              aria-labelledby="agent-limitations-heading"
              className="space-y-2.5 border-t border-ivory-200 pt-4"
            >
              <h3
                id="agent-limitations-heading"
                className="text-xs font-semibold uppercase tracking-wide text-ink-muted"
              >
                Known Limitations
              </h3>
              <ul className="space-y-1.5 text-xs leading-relaxed text-ink-secondary">
                {agent.limitations.map((item, idx) => (
                  <li
                    key={`${agent.slug}-lim-${idx}`}
                    className="flex items-start gap-2"
                  >
                    <span
                      aria-hidden="true"
                      className="mt-1.5 h-1.5 w-1.5 shrink-0 rounded-full bg-ivory-300"
                    />
                    <span className="[overflow-wrap:anywhere]">{item}</span>
                  </li>
                ))}
              </ul>
            </section>

            {/* Confidence Disclosure */}
            <p className="rounded-lg border border-ivory-200 bg-ivory-50/60 px-3.5 py-2.5 text-[11px] leading-relaxed text-ink-muted">
              Any confidence score returned by an AI agent is model-reported
              (0.0–1.0) and does not represent verified prediction accuracy.
              Always review underlying business records before acting on
              recommendations.
            </p>
          </div>
        )}

        {/* Sticky Footer */}
        <div className="sticky bottom-0 flex flex-col-reverse gap-2 border-t border-ivory-200 bg-white px-5 py-4 sm:flex-row sm:items-center sm:justify-end sm:px-6">
          <Button
            type="button"
            variant="outline"
            onClick={() => onOpenChange(false)}
            className="h-10 w-full focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-navy-900 focus-visible:ring-offset-2 sm:h-9 sm:w-auto"
          >
            Close
          </Button>
          {isLive && agentSlug === "insights" && onOpenInsights && (
            <Button
              type="button"
              variant="default"
              onClick={() => {
                onOpenChange(false);
                onOpenInsights();
              }}
              className="h-10 w-full focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-navy-900 focus-visible:ring-offset-2 sm:h-9 sm:w-auto"
            >
              Open Insights
              <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
            </Button>
          )}
          {isLive &&
            isSpecializedAgentSlug(agentSlug) &&
            onRunAgent &&
            (() => {
              const specializedSlug = agentSlug;
              const permitted = canUseSpecializedAgent(specializedSlug, role);
              return (
                <Button
                  type="button"
                  variant={permitted ? "default" : "outline"}
                  disabled={!permitted}
                  onClick={() => {
                    onOpenChange(false);
                    onRunAgent(specializedSlug);
                  }}
                  className="h-10 w-full focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-navy-900 focus-visible:ring-offset-2 sm:h-9 sm:w-auto"
                >
                  <Sparkles className="h-3.5 w-3.5" aria-hidden="true" />
                  {permitted ? "Run agent" : "Role restricted"}
                </Button>
              );
            })()}
        </div>
      </SheetContent>
    </Sheet>
  );
}
