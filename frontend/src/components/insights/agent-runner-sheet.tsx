"use client";

import * as React from "react";
import Link from "next/link";
import {
  AlertCircle,
  AlertTriangle,
  BarChart3,
  CheckCircle2,
  FolderKanban,
  Info,
  Landmark,
  Loader2,
  RefreshCw,
  Settings2,
  Sparkles,
  UserCheck,
} from "lucide-react";
import { ForbiddenBlock } from "@/components/app/state-blocks";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetTitle,
} from "@/components/ui/sheet";
import {
  runFinanceAgent,
  runLeadAgent,
  runOperationsAgent,
  runProjectAgent,
} from "@/lib/agents-api";
import {
  MAX_AGENT_DATE_RANGE_DAYS,
  MAX_LEAD_ENQUIRY_LENGTH,
  MIN_LEAD_ENQUIRY_LENGTH,
  SPECIALIZED_AGENT_ALLOWED_ROLES,
  canUseSpecializedAgent,
  classifyAgentApiError,
  validateAndBuildFinanceAgentRequest,
  validateAndBuildLeadAgentRequest,
  validateAndBuildOperationsAgentRequest,
  validateAndBuildProjectAgentRequest,
  type ClassifiedAgentError,
} from "@/lib/agents-helpers";
import {
  getAgentBySlug,
  type AiAgentCategory,
} from "@/lib/ai-agents-catalog";
import { ApiError, backendApi } from "@/lib/api-client";
import { getDateRangeForPreset } from "@/lib/date-ranges";
import { formatQualifyLeadOption } from "@/lib/qualify-lead-config";
import type { MemberRole } from "@/types/api";
import type {
  LeadAgentResponse,
  LeadPriority,
  SpecializedAgentResponse,
  SpecializedAgentSlug,
} from "@/types/agents";
import type { LeadListResponse, LeadResponse } from "@/types/crm";
import type { ProjectListResponse, ProjectResponse } from "@/types/projects";
import { cn } from "@/lib/utils";

interface AgentRunnerSheetProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  agentSlug: SpecializedAgentSlug | null;
  organizationId: string;
  role: MemberRole | null;
}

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

function getPriorityBadgeVariant(
  priority: LeadPriority
): "crimson" | "amber" | "navySoft" {
  switch (priority) {
    case "hot":
      return "crimson";
    case "warm":
      return "amber";
    case "cold":
      return "navySoft";
  }
}

function getConfidencePercent(confidence: number): number | null {
  if (!Number.isFinite(confidence)) return null;
  return Math.round(Math.min(1, Math.max(0, confidence)) * 100);
}

function formatScopeLabel(scope: Record<string, unknown>): string | null {
  const parts: string[] = [];
  if (typeof scope.project_id === "string" && scope.project_id) {
    parts.push(`Project ${scope.project_id.slice(0, 8)}…`);
  }
  if (
    typeof scope.start_date === "string" &&
    typeof scope.end_date === "string" &&
    scope.start_date &&
    scope.end_date
  ) {
    parts.push(`${scope.start_date} to ${scope.end_date}`);
  }
  return parts.length > 0 ? parts.join(" · ") : null;
}

export function AgentRunnerSheet({
  open,
  onOpenChange,
  agentSlug,
  organizationId,
  role,
}: AgentRunnerSheetProps) {
  const agent = agentSlug ? getAgentBySlug(agentSlug) : undefined;
  const isAllowed = agentSlug ? canUseSpecializedAgent(agentSlug, role) : false;

  const defaultRange = React.useMemo(() => getDateRangeForPreset("last_30_days"), []);

  // Lead agent state
  const [leadMode, setLeadMode] = React.useState<"lead" | "enquiry">("lead");
  const [leadId, setLeadId] = React.useState("");
  const [enquiry, setEnquiry] = React.useState("");
  const [leads, setLeads] = React.useState<LeadResponse[]>([]);
  const [leadsOrgId, setLeadsOrgId] = React.useState<string | null>(null);
  const [leadsLoading, setLeadsLoading] = React.useState(false);
  const [leadsError, setLeadsError] = React.useState<string | null>(null);
  const [leadsReloadKey, setLeadsReloadKey] = React.useState(0);

  // Project agent state
  const [projectId, setProjectId] = React.useState("");
  const [projects, setProjects] = React.useState<ProjectResponse[]>([]);
  const [projectsOrgId, setProjectsOrgId] = React.useState<string | null>(null);
  const [projectsLoading, setProjectsLoading] = React.useState(false);
  const [projectsError, setProjectsError] = React.useState<string | null>(null);
  const [projectsReloadKey, setProjectsReloadKey] = React.useState(0);

  // Date range state (shared across project, finance, operations)
  const [useDateRange, setUseDateRange] = React.useState(false);
  const [startDate, setStartDate] = React.useState(defaultRange.startDate);
  const [endDate, setEndDate] = React.useState(defaultRange.endDate);

  // Submission & result state
  const [validationError, setValidationError] = React.useState<string | null>(null);
  const [submitting, setSubmitting] = React.useState(false);
  const [classifiedError, setClassifiedError] =
    React.useState<ClassifiedAgentError | null>(null);
  const [leadResult, setLeadResult] = React.useState<LeadAgentResponse | null>(null);
  const [analysisResult, setAnalysisResult] =
    React.useState<SpecializedAgentResponse | null>(null);

  const runAbortRef = React.useRef<AbortController | null>(null);
  const runSeqRef = React.useRef(0);
  const leadsSeqRef = React.useRef(0);
  const projectsSeqRef = React.useRef(0);
  const orgIdRef = React.useRef(organizationId);
  const agentSlugRef = React.useRef(agentSlug);
  const prevKeyRef = React.useRef<string | null>(null);

  React.useEffect(() => {
    orgIdRef.current = organizationId;
    agentSlugRef.current = agentSlug;
  });

  // Reset form/results on close, agent switch, or organization switch.
  React.useEffect(() => {
    const key = open && agentSlug ? `${organizationId}:${agentSlug}` : null;
    if (!open || !agentSlug) {
      runAbortRef.current?.abort();
      runSeqRef.current += 1;
      leadsSeqRef.current += 1;
      projectsSeqRef.current += 1;
      prevKeyRef.current = null;
      setSubmitting(false);
      setLeadResult(null);
      setAnalysisResult(null);
      setClassifiedError(null);
      setValidationError(null);
      return;
    }

    if (prevKeyRef.current === key) return;
    prevKeyRef.current = key;

    runAbortRef.current?.abort();
    runSeqRef.current += 1;

    setLeadMode("lead");
    setLeadId("");
    setEnquiry("");
    setProjectId("");
    setUseDateRange(agentSlug === "finance");
    setStartDate(defaultRange.startDate);
    setEndDate(defaultRange.endDate);
    setValidationError(null);
    setClassifiedError(null);
    setLeadResult(null);
    setAnalysisResult(null);
    setSubmitting(false);

    if (leadsOrgId !== null && leadsOrgId !== organizationId) {
      setLeads([]);
      setLeadsOrgId(null);
      setLeadsError(null);
    }
    if (projectsOrgId !== null && projectsOrgId !== organizationId) {
      setProjects([]);
      setProjectsOrgId(null);
      setProjectsError(null);
    }
  }, [open, agentSlug, organizationId, defaultRange.startDate, defaultRange.endDate, leadsOrgId, projectsOrgId]);

  React.useEffect(() => {
    return () => {
      runAbortRef.current?.abort();
      runSeqRef.current += 1;
      leadsSeqRef.current += 1;
      projectsSeqRef.current += 1;
    };
  }, []);

  // Load org-scoped leads when running Lead Agent in "lead" mode.
  const shouldLoadLeads = open && agentSlug === "lead" && isAllowed && leadMode === "lead";
  React.useEffect(() => {
    if (!shouldLoadLeads || !organizationId) return;

    const controller = new AbortController();
    const reqOrgId = organizationId;
    const reqSeq = ++leadsSeqRef.current;

    setLeadsLoading(true);
    setLeadsError(null);

    backendApi<LeadListResponse>("/leads?limit=100", {
      organizationId: reqOrgId,
      signal: controller.signal,
    })
      .then((res) => {
        if (
          controller.signal.aborted ||
          leadsSeqRef.current !== reqSeq ||
          orgIdRef.current !== reqOrgId
        ) {
          return;
        }
        setLeads(Array.isArray(res?.items) ? res.items : []);
        setLeadsOrgId(reqOrgId);
      })
      .catch((err) => {
        if (
          err instanceof DOMException &&
          err.name === "AbortError"
        ) {
          return;
        }
        if (
          controller.signal.aborted ||
          leadsSeqRef.current !== reqSeq ||
          orgIdRef.current !== reqOrgId
        ) {
          return;
        }
        setLeads([]);
        setLeadsOrgId(reqOrgId);
        setLeadsError(
          err instanceof ApiError
            ? err.message
            : "Could not load organization leads."
        );
      })
      .finally(() => {
        if (
          !controller.signal.aborted &&
          leadsSeqRef.current === reqSeq &&
          orgIdRef.current === reqOrgId
        ) {
          setLeadsLoading(false);
        }
      });

    return () => controller.abort();
  }, [shouldLoadLeads, organizationId, leadsReloadKey]);

  // Load org-scoped projects when running Project Agent.
  const shouldLoadProjects = open && agentSlug === "project" && isAllowed;
  React.useEffect(() => {
    if (!shouldLoadProjects || !organizationId) return;

    const controller = new AbortController();
    const reqOrgId = organizationId;
    const reqSeq = ++projectsSeqRef.current;

    setProjectsLoading(true);
    setProjectsError(null);

    backendApi<ProjectListResponse>("/projects?limit=100", {
      organizationId: reqOrgId,
      signal: controller.signal,
    })
      .then((res) => {
        if (
          controller.signal.aborted ||
          projectsSeqRef.current !== reqSeq ||
          orgIdRef.current !== reqOrgId
        ) {
          return;
        }
        setProjects(Array.isArray(res?.items) ? res.items : []);
        setProjectsOrgId(reqOrgId);
      })
      .catch((err) => {
        if (
          err instanceof DOMException &&
          err.name === "AbortError"
        ) {
          return;
        }
        if (
          controller.signal.aborted ||
          projectsSeqRef.current !== reqSeq ||
          orgIdRef.current !== reqOrgId
        ) {
          return;
        }
        setProjects([]);
        setProjectsOrgId(reqOrgId);
        setProjectsError(
          err instanceof ApiError
            ? err.message
            : "Could not load organization projects."
        );
      })
      .finally(() => {
        if (
          !controller.signal.aborted &&
          projectsSeqRef.current === reqSeq &&
          orgIdRef.current === reqOrgId
        ) {
          setProjectsLoading(false);
        }
      });

    return () => controller.abort();
  }, [shouldLoadProjects, organizationId, projectsReloadKey]);

  async function handleSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (!agentSlug || !isAllowed || submitting) return;

    setValidationError(null);
    setClassifiedError(null);

    const reqOrgId = organizationId;
    const reqSlug = agentSlug;
    let runPromise: Promise<LeadAgentResponse | SpecializedAgentResponse>;

    runAbortRef.current?.abort();
    const controller = new AbortController();
    runAbortRef.current = controller;
    const reqSeq = ++runSeqRef.current;

    if (reqSlug === "lead") {
      const built = validateAndBuildLeadAgentRequest({
        mode: leadMode,
        leadId,
        enquiry,
      });
      if (!built.ok) {
        setValidationError(built.error);
        return;
      }
      runPromise = runLeadAgent(reqOrgId, built.payload, controller.signal);
    } else if (reqSlug === "project") {
      const built = validateAndBuildProjectAgentRequest({
        projectId,
        useDateRange,
        startDate,
        endDate,
      });
      if (!built.ok) {
        setValidationError(built.error);
        return;
      }
      runPromise = runProjectAgent(reqOrgId, built.payload, controller.signal);
    } else if (reqSlug === "finance") {
      const built = validateAndBuildFinanceAgentRequest({
        startDate,
        endDate,
      });
      if (!built.ok) {
        setValidationError(built.error);
        return;
      }
      runPromise = runFinanceAgent(reqOrgId, built.payload, controller.signal);
    } else {
      const built = validateAndBuildOperationsAgentRequest({
        useDateRange,
        startDate,
        endDate,
      });
      if (!built.ok) {
        setValidationError(built.error);
        return;
      }
      runPromise = runOperationsAgent(reqOrgId, built.payload, controller.signal);
    }

    const isStillCurrent = () =>
      !controller.signal.aborted &&
      runSeqRef.current === reqSeq &&
      orgIdRef.current === reqOrgId &&
      agentSlugRef.current === reqSlug;

    setLeadResult(null);
    setAnalysisResult(null);
    setSubmitting(true);

    try {
      const response = await runPromise;
      if (!isStillCurrent()) return;
      if (response.agent === "lead") {
        setLeadResult(response);
      } else {
        setAnalysisResult(response);
      }
    } catch (err) {
      if (err instanceof DOMException && err.name === "AbortError") return;
      if (!isStillCurrent()) return;
      if (err instanceof ApiError) {
        setClassifiedError(
          classifyAgentApiError({
            status: err.status,
            message: err.message,
            retryAfterSeconds: err.retryAfterSeconds,
          })
        );
      } else {
        setClassifiedError(
          classifyAgentApiError({
            status: null,
            message: "Unable to complete AI analysis right now.",
          })
        );
      }
    } finally {
      if (runSeqRef.current === reqSeq) {
        setSubmitting(false);
      }
    }
  }

  const allowedRoleList = agentSlug
    ? SPECIALIZED_AGENT_ALLOWED_ROLES[agentSlug].join(", ")
    : "";

  const availableLeads = leadsOrgId === organizationId ? leads : [];
  const availableProjects = projectsOrgId === organizationId ? projects : [];

  return (
    <Sheet
      open={open}
      onOpenChange={(next) => {
        if (!submitting) onOpenChange(next);
      }}
    >
      <SheetContent
        closeLabel="Close AI agent runner"
        className="flex h-dvh w-full max-w-xl flex-col gap-0 overflow-y-auto bg-white p-0"
      >
        {/* Header */}
        <div className="border-b border-ivory-200 px-5 py-4 pr-16 sm:px-6">
          {agent && (
            <>
              <div className="flex flex-wrap items-center gap-2">
                <Badge variant="sage" className="text-[11px] font-medium">
                  Available — Live API
                </Badge>
                <Badge variant="navySoft" className="text-[11px] font-medium">
                  AI Recommendation · Read-only
                </Badge>
              </div>
              <div className="mt-2.5 flex items-start gap-2.5">
                <div className="mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-ivory-200 bg-ivory-50">
                  <CategoryIcon category={agent.category} />
                </div>
                <div className="min-w-0">
                  <SheetTitle className="font-sans text-base font-semibold text-navy-900">
                    Run {agent.name}
                  </SheetTitle>
                  <p className="font-mono text-[11px] text-ink-muted [overflow-wrap:anywhere]">
                    {agent.httpEndpoint}
                  </p>
                </div>
              </div>
              <SheetDescription className="mt-2 text-xs leading-relaxed text-ink-secondary">
                {agent.businessPurpose}
              </SheetDescription>
            </>
          )}
        </div>

        {/* Body */}
        <div className="flex-1 space-y-5 px-5 py-5 sm:px-6">
          {!agentSlug || !agent ? (
            <p className="text-xs text-ink-muted">Select an AI agent to run.</p>
          ) : !isAllowed ? (
            <ForbiddenBlock
              message={`Your current workspace role (${role ?? "unknown"}) cannot invoke ${agent.name}. Permitted roles: ${allowedRoleList}.`}
            />
          ) : (
            <form id="specialized-agent-form" onSubmit={handleSubmit} noValidate className="space-y-4">
              {/* Advisory Disclosure */}
              <div className="flex items-start gap-2.5 rounded-lg border border-ivory-300 bg-ivory-50/80 px-3.5 py-2.5 text-[11.5px] leading-relaxed text-ink-secondary">
                <Info
                  aria-hidden="true"
                  className="mt-0.5 h-3.5 w-3.5 shrink-0 text-navy-700"
                />
                <span>
                  On-demand, read-only AI recommendation powered by Google Gemini. This agent never modifies records, sends notifications, or stores outputs in browser storage.
                </span>
              </div>

              {/* Lead Agent Inputs */}
              {agentSlug === "lead" && (
                <div className="space-y-4 rounded-xl border border-ivory-200 bg-ivory-50/50 p-4">
                  <fieldset disabled={submitting} className="space-y-2">
                    <legend className="text-xs font-medium text-navy-900">
                      Input source
                    </legend>
                    <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                      {(
                        [
                          {
                            value: "lead",
                            label: "Existing CRM lead",
                            hint: "Select from active organization",
                          },
                          {
                            value: "enquiry",
                            label: "Enquiry text",
                            hint: "10–5,000 characters",
                          },
                        ] as const
                      ).map((opt) => (
                        <label
                          key={opt.value}
                          className={cn(
                            "flex cursor-pointer items-start gap-2.5 rounded-lg border bg-white px-3 py-2.5 text-xs focus-within:ring-2 focus-within:ring-navy-900/20",
                            leadMode === opt.value
                              ? "border-navy-900"
                              : "border-ivory-300 hover:border-navy-700/40"
                          )}
                        >
                          <input
                            type="radio"
                            name="lead-agent-mode"
                            value={opt.value}
                            checked={leadMode === opt.value}
                            onChange={() => {
                              setLeadMode(opt.value);
                              setValidationError(null);
                              setClassifiedError(null);
                            }}
                            className="mt-0.5 h-3.5 w-3.5 accent-navy-900"
                          />
                          <span className="min-w-0">
                            <span className="block font-medium text-navy-900">
                              {opt.label}
                            </span>
                            <span className="block text-[11px] text-ink-muted">
                              {opt.hint}
                            </span>
                          </span>
                        </label>
                      ))}
                    </div>
                  </fieldset>

                  {leadMode === "lead" ? (
                    <div className="space-y-1.5">
                      <label
                        htmlFor="agent-lead-select"
                        className="block text-xs font-medium text-navy-900"
                      >
                        Organization lead <span className="text-status-crimson">*</span>
                      </label>
                      {leadsLoading ? (
                        <div className="flex h-10 items-center gap-2 rounded-lg border border-ivory-300 bg-white px-3 text-xs text-ink-muted">
                          <Loader2 className="h-3.5 w-3.5 animate-spin" />
                          Loading organization leads...
                        </div>
                      ) : leadsError ? (
                        <div
                          role="alert"
                          className="flex flex-col gap-2 rounded-lg border border-status-crimson/25 bg-status-crimson-soft p-3 text-xs text-status-crimson sm:flex-row sm:items-center sm:justify-between"
                        >
                          <span className="[overflow-wrap:anywhere]">{leadsError}</span>
                          <Button
                            type="button"
                            variant="outline"
                            size="sm"
                            onClick={() => setLeadsReloadKey((k) => k + 1)}
                            className="shrink-0 bg-white text-navy-900"
                          >
                            Retry
                          </Button>
                        </div>
                      ) : availableLeads.length === 0 ? (
                        <p className="rounded-lg border border-ivory-300 bg-white p-3 text-xs text-ink-secondary">
                          No leads found in this organization yet. Switch to{" "}
                          <strong>Enquiry text</strong> or create a lead in CRM first.
                        </p>
                      ) : (
                        <select
                          id="agent-lead-select"
                          value={leadId}
                          disabled={submitting}
                          onChange={(e) => {
                            setLeadId(e.target.value);
                            setValidationError(null);
                          }}
                          className="h-10 w-full rounded-lg border border-ivory-300 bg-white px-3 text-sm text-navy-900 focus:border-navy-900 focus:outline-none disabled:opacity-60"
                        >
                          <option value="">Select a lead...</option>
                          {availableLeads.map((lead) => (
                            <option key={lead.id} value={lead.id}>
                              {formatQualifyLeadOption(lead)}
                            </option>
                          ))}
                        </select>
                      )}
                      <p className="text-[11px] leading-relaxed text-ink-muted">
                        Need repeatable lead qualification with human approval? Configure a{" "}
                        <Link
                          href="/app/automations"
                          className="font-medium text-navy-900 underline underline-offset-2 hover:text-accent-orange"
                        >
                          qualify_lead_ai automation workflow
                        </Link>
                        .
                      </p>
                    </div>
                  ) : (
                    <div className="space-y-1.5">
                      <div className="flex items-center justify-between gap-2">
                        <label
                          htmlFor="agent-lead-enquiry"
                          className="block text-xs font-medium text-navy-900"
                        >
                          Customer enquiry <span className="text-status-crimson">*</span>
                        </label>
                        <span className="text-[11px] tabular-nums text-ink-muted">
                          {enquiry.trim().length}/{MAX_LEAD_ENQUIRY_LENGTH}
                        </span>
                      </div>
                      <textarea
                        id="agent-lead-enquiry"
                        rows={4}
                        maxLength={MAX_LEAD_ENQUIRY_LENGTH}
                        disabled={submitting}
                        value={enquiry}
                        onChange={(e) => {
                          setEnquiry(e.target.value);
                          setValidationError(null);
                        }}
                        placeholder={`Describe the buying requirement (${MIN_LEAD_ENQUIRY_LENGTH}+ characters). Avoid entering personal contact details.`}
                        className="w-full rounded-lg border border-ivory-300 bg-white px-3 py-2 text-sm text-navy-900 placeholder:text-ink-muted focus:border-navy-900 focus:outline-none disabled:opacity-60"
                      />
                      <p className="text-[11px] text-ink-muted">
                        Avoid pasting sensitive personal data such as phone numbers, private emails, or addresses.
                      </p>
                    </div>
                  )}
                </div>
              )}

              {/* Project Agent Optional Project Selector */}
              {agentSlug === "project" && (
                <div className="space-y-1.5 rounded-xl border border-ivory-200 bg-ivory-50/50 p-4">
                  <label
                    htmlFor="agent-project-select"
                    className="block text-xs font-medium text-navy-900"
                  >
                    Project scope (optional)
                  </label>
                  {projectsLoading ? (
                    <div className="flex h-10 items-center gap-2 rounded-lg border border-ivory-300 bg-white px-3 text-xs text-ink-muted">
                      <Loader2 className="h-3.5 w-3.5 animate-spin" />
                      Loading organization projects...
                    </div>
                  ) : projectsError ? (
                    <div
                      role="alert"
                      className="flex flex-col gap-2 rounded-lg border border-status-crimson/25 bg-status-crimson-soft p-3 text-xs text-status-crimson sm:flex-row sm:items-center sm:justify-between"
                    >
                      <span className="[overflow-wrap:anywhere]">{projectsError}</span>
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        onClick={() => setProjectsReloadKey((k) => k + 1)}
                        className="shrink-0 bg-white text-navy-900"
                      >
                        Retry
                      </Button>
                    </div>
                  ) : (
                    <select
                      id="agent-project-select"
                      value={projectId}
                      disabled={submitting}
                      onChange={(e) => {
                        setProjectId(e.target.value);
                        setValidationError(null);
                      }}
                      className="h-10 w-full rounded-lg border border-ivory-300 bg-white px-3 text-sm text-navy-900 focus:border-navy-900 focus:outline-none disabled:opacity-60"
                    >
                      <option value="">All projects in organization</option>
                      {availableProjects.map((proj) => (
                        <option key={proj.id} value={proj.id}>
                          {proj.name} ({proj.status.replace("_", " ")})
                        </option>
                      ))}
                    </select>
                  )}
                </div>
              )}

              {/* Date Range Inputs (Project, Finance, Operations) */}
              {agentSlug !== "lead" && (
                <div className="space-y-3 rounded-xl border border-ivory-200 bg-ivory-50/50 p-4">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-medium text-navy-900">
                      Date range {agentSlug === "finance" ? "(required)" : "(optional)"}
                    </span>
                    {agentSlug !== "finance" && (
                      <label className="inline-flex cursor-pointer items-center gap-2 text-xs text-ink-secondary">
                        <input
                          type="checkbox"
                          checked={useDateRange}
                          disabled={submitting}
                          onChange={(e) => {
                            setUseDateRange(e.target.checked);
                            setValidationError(null);
                          }}
                          className="h-3.5 w-3.5 accent-navy-900"
                        />
                        Filter by dates
                      </label>
                    )}
                  </div>

                  {(agentSlug === "finance" || useDateRange) && (
                    <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                      <div className="space-y-1">
                        <label
                          htmlFor="agent-start-date"
                          className="block text-xs font-medium text-navy-900"
                        >
                          Start date <span className="text-status-crimson">*</span>
                        </label>
                        <input
                          id="agent-start-date"
                          type="date"
                          value={startDate}
                          disabled={submitting}
                          onChange={(e) => {
                            setStartDate(e.target.value);
                            setValidationError(null);
                          }}
                          className="h-10 w-full rounded-lg border border-ivory-300 bg-white px-3 text-sm tabular-nums text-navy-900 focus:border-navy-900 focus:outline-none disabled:opacity-60"
                        />
                      </div>

                      <div className="space-y-1">
                        <label
                          htmlFor="agent-end-date"
                          className="block text-xs font-medium text-navy-900"
                        >
                          End date <span className="text-status-crimson">*</span>
                        </label>
                        <input
                          id="agent-end-date"
                          type="date"
                          value={endDate}
                          disabled={submitting}
                          onChange={(e) => {
                            setEndDate(e.target.value);
                            setValidationError(null);
                          }}
                          className="h-10 w-full rounded-lg border border-ivory-300 bg-white px-3 text-sm tabular-nums text-navy-900 focus:border-navy-900 focus:outline-none disabled:opacity-60"
                        />
                      </div>
                    </div>
                  )}

                  <p className="text-[11px] leading-relaxed text-ink-muted">
                    {agentSlug === "finance"
                      ? `Maximum ${MAX_AGENT_DATE_RANGE_DAYS} days. Multi-currency aggregates are analyzed separately without cross-currency conversion.`
                      : `Maximum ${MAX_AGENT_DATE_RANGE_DAYS} days when filtering by dates. Only aggregated, organization-scoped context is sent to Gemini.`}
                  </p>
                </div>
              )}

              {/* Validation Error */}
              {validationError && (
                <div
                  role="alert"
                  className="flex items-start gap-2.5 rounded-lg border border-status-crimson/25 bg-status-crimson-soft p-3 text-xs text-status-crimson"
                >
                  <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
                  <span className="[overflow-wrap:anywhere]">{validationError}</span>
                </div>
              )}

              {/* Classified API Error */}
              {classifiedError && (
                <div
                  role="alert"
                  className={cn(
                    "space-y-1.5 rounded-xl border p-3.5 text-xs",
                    classifiedError.kind === "quota_exceeded"
                      ? "border-status-amber/35 bg-status-amber-soft text-navy-900"
                      : "border-status-crimson/25 bg-status-crimson-soft text-status-crimson"
                  )}
                >
                  <div className="flex items-start gap-2">
                    {classifiedError.kind === "quota_exceeded" ||
                    classifiedError.kind === "quota_unavailable" ? (
                      <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
                    ) : (
                      <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
                    )}
                    <div className="min-w-0 space-y-0.5">
                      <p className="font-semibold">{classifiedError.title}</p>
                      <p className="leading-relaxed [overflow-wrap:anywhere]">
                        {classifiedError.message}
                      </p>
                    </div>
                  </div>
                </div>
              )}

              {/* Loading Indicator */}
              {submitting && (
                <div
                  role="status"
                  aria-live="polite"
                  className="flex flex-col items-center justify-center gap-2.5 rounded-xl border border-ivory-200 bg-ivory-50/70 p-6 text-center"
                >
                  <Loader2 className="h-5 w-5 animate-spin text-navy-900" />
                  <p className="text-xs font-medium text-navy-900">
                    Running {agent.name} with Google Gemini...
                  </p>
                  <p className="text-[11px] text-ink-muted">
                    This may take a few seconds. Duplicate submissions are disabled.
                  </p>
                </div>
              )}

              {/* Empty Prompt Before First Run */}
              {!submitting && !classifiedError && !leadResult && !analysisResult && (
                <div className="rounded-xl border border-dashed border-ivory-300 bg-ivory-50/40 px-4 py-5 text-center text-xs text-ink-muted">
                  Configure your parameters above and click{" "}
                  <strong className="text-navy-900">Run {agent.name}</strong> to
                  generate an on-demand AI recommendation.
                </div>
              )}

              {/* Lead Agent Result */}
              {leadResult && !submitting && (
                <section
                  aria-label="Lead agent recommendation"
                  className="space-y-3 rounded-xl border border-status-sage/30 bg-white p-4"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex flex-wrap items-center gap-2">
                      <Badge variant="navySoft" className="text-[10.5px] font-medium">
                        AI Recommendation
                      </Badge>
                      <Badge
                        variant={getPriorityBadgeVariant(leadResult.classification.priority)}
                        className="text-[11px] font-semibold uppercase"
                      >
                        {leadResult.classification.priority} priority
                      </Badge>
                    </div>
                    {getConfidencePercent(leadResult.classification.confidence) !== null && (
                      <span className="text-[11px] font-medium tabular-nums text-ink-muted">
                        Model confidence{" "}
                        {getConfidencePercent(leadResult.classification.confidence)}%
                      </span>
                    )}
                  </div>

                  <div className="rounded-lg border border-ivory-200 bg-ivory-50/70 p-3.5">
                    <h3 className="text-[11px] font-semibold uppercase tracking-wide text-ink-muted">
                      Reasoning
                    </h3>
                    <p className="mt-1 text-xs leading-relaxed text-navy-900 [overflow-wrap:anywhere]">
                      {leadResult.classification.reasoning}
                    </p>
                  </div>

                  <p className="text-[11px] leading-relaxed text-ink-muted">
                    Advisory classification only. No CRM lead status was modified. Model-reported confidence is not verified prediction accuracy.
                  </p>
                </section>
              )}

              {/* Project / Finance / Operations Structured Result */}
              {analysisResult && !submitting && (
                <section
                  aria-label={`${agent.name} recommendation`}
                  className="space-y-3.5 rounded-xl border border-status-sage/30 bg-white p-4"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex flex-wrap items-center gap-2">
                      <Badge variant="navySoft" className="text-[10.5px] font-medium">
                        AI Recommendation
                      </Badge>
                      {formatScopeLabel(analysisResult.scope) && (
                        <span className="text-[11px] text-ink-muted">
                          {formatScopeLabel(analysisResult.scope)}
                        </span>
                      )}
                    </div>
                    {getConfidencePercent(analysisResult.analysis.confidence) !== null && (
                      <span className="text-[11px] font-medium tabular-nums text-ink-muted">
                        Model confidence{" "}
                        {getConfidencePercent(analysisResult.analysis.confidence)}%
                      </span>
                    )}
                  </div>

                  <div className="rounded-lg border border-ivory-200 bg-ivory-50/70 p-3.5">
                    <h3 className="text-[11px] font-semibold uppercase tracking-wide text-ink-muted">
                      Summary
                    </h3>
                    <p className="mt-1 text-xs leading-relaxed text-navy-900 [overflow-wrap:anywhere]">
                      {analysisResult.analysis.summary}
                    </p>
                  </div>

                  <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                    <div className="min-w-0 rounded-lg border border-ivory-200 p-3.5">
                      <h3 className="text-xs font-semibold text-navy-900">
                        Key Findings
                      </h3>
                      <ul className="mt-2 space-y-1.5 text-xs leading-relaxed text-ink-secondary">
                        {analysisResult.analysis.findings.map((finding, idx) => (
                          <li key={`f-${idx}`} className="flex items-start gap-2">
                            <span
                              aria-hidden="true"
                              className="mt-1.5 h-1.5 w-1.5 shrink-0 rounded-full bg-accent-orange"
                            />
                            <span className="[overflow-wrap:anywhere]">{finding}</span>
                          </li>
                        ))}
                      </ul>
                    </div>

                    <div className="min-w-0 rounded-lg border border-ivory-200 p-3.5">
                      <h3 className="text-xs font-semibold text-navy-900">
                        Recommendations
                      </h3>
                      <ul className="mt-2 space-y-1.5 text-xs leading-relaxed text-ink-secondary">
                        {analysisResult.analysis.recommendations.map((rec, idx) => (
                          <li key={`r-${idx}`} className="flex items-start gap-2">
                            <CheckCircle2
                              aria-hidden="true"
                              className="mt-0.5 h-3.5 w-3.5 shrink-0 text-status-sage"
                            />
                            <span className="[overflow-wrap:anywhere]">{rec}</span>
                          </li>
                        ))}
                      </ul>
                    </div>
                  </div>

                  <p className="text-[11px] leading-relaxed text-ink-muted">
                    Read-only AI recommendation generated from organization-scoped records. Model-reported confidence is not verified prediction accuracy — review source records before acting.
                  </p>
                </section>
              )}
            </form>
          )}
        </div>

        {/* Sticky Footer */}
        <div className="sticky bottom-0 flex flex-col-reverse gap-2 border-t border-ivory-200 bg-white px-5 py-4 sm:flex-row sm:items-center sm:justify-end sm:px-6">
          <Button
            type="button"
            variant="outline"
            disabled={submitting}
            onClick={() => onOpenChange(false)}
            className="h-10 w-full sm:h-9 sm:w-auto"
          >
            Close
          </Button>
          {agentSlug && agent && isAllowed && (
            <Button
              type="submit"
              form="specialized-agent-form"
              disabled={submitting}
              className="h-10 w-full sm:h-9 sm:w-auto"
            >
              {submitting ? (
                <>
                  <Loader2 className="h-4 w-4 animate-spin" />
                  Analyzing...
                </>
              ) : leadResult || analysisResult ? (
                <>
                  <RefreshCw className="h-3.5 w-3.5" />
                  Run again
                </>
              ) : (
                <>
                  <Sparkles className="h-4 w-4" />
                  Run {agent.name}
                </>
              )}
            </Button>
          )}
        </div>
      </SheetContent>
    </Sheet>
  );
}
