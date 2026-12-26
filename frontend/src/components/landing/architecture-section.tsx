import { Code2, Layers, Lock, Terminal } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Reveal } from "@/components/ui/reveal";

const ARCHITECTURE_LAYERS = [
  {
    tier: "01",
    name: "Presentation Layer",
    stack: "Next.js · TypeScript · Tailwind · shadcn/ui",
    detail:
      "App Router architecture with responsive layouts across desktop to small mobile screens and typed data contracts.",
  },
  {
    tier: "02",
    name: "API & Tenant Isolation",
    stack: "FastAPI · PyJWT · Argon2 · Google OAuth",
    detail:
      "Versioned domain routers enforcing organization header resolution, 4-tier RBAC dependencies, and Pydantic validation.",
  },
  {
    tier: "03",
    name: "Governance & Scheduling",
    stack: "Policy Engine · APScheduler · Audit Logs",
    detail:
      "Server-side ACTION_POLICIES gate high-risk executions with separation of duties and recurring UTC polling.",
  },
  {
    tier: "04",
    name: "AI & Orchestration",
    stack: "Google Gemini · LangChain · LangGraph",
    detail:
      "5 specialized read-only agents producing structured outputs plus a compiled conditional StateGraph for lead triage.",
  },
  {
    tier: "05",
    name: "Persistence & Quality",
    stack: "PostgreSQL · SQLAlchemy · Alembic · Pytest",
    detail:
      "Relational schema migrations and automated pytest coverage across APIs, services, policies, and graphs.",
  },
];

const CODE_HIGHLIGHTS = [
  {
    file: "app/services/automation_policy_service.py",
    label: "Trusted Server Policy",
    code: `ACTION_POLICIES = {
    "send_notification": {
        "risk_level": "high",
        "requires_approval": True,
    },
    "read_business_data": {
        "risk_level": "low",
        "requires_approval": False,
    },
}`,
  },
  {
    file: "app/schemas/agent.py",
    label: "Typed Agent Contract",
    code: `class AgentAnalysisResponse(BaseModel):
    summary: str = Field(min_length=10, max_length=2000)
    findings: list[str] = Field(min_length=1, max_length=20)
    recommendations: list[str] = Field(min_length=1, max_length=20)
    confidence: float = Field(ge=0.0, le=1.0)`,
  },
];

export function ArchitectureSection() {
  return (
    <section
      id="architecture"
      aria-labelledby="architecture-heading"
      className="bg-ivory-50 py-20 sm:py-24 lg:py-28"
    >
      <div className="mx-auto max-w-7xl px-5 sm:px-6 lg:px-8">
        <Reveal className="flex flex-col justify-between gap-6 lg:flex-row lg:items-end">
          <div className="max-w-2xl">
            <div className="inline-flex items-center gap-2.5">
              <span className="h-[2px] w-5 bg-accent-orange" aria-hidden="true" />
              <span className="font-mono text-[11px] font-medium tracking-[0.14em] text-navy-900 uppercase">
                Engineering Showcase
              </span>
            </div>
            <h2
              id="architecture-heading"
              className="mt-4 font-serif text-[32px] leading-[1.14] font-normal tracking-[-0.02em] text-navy-900 sm:text-[42px]"
            >
              Layered, testable, and{" "}
              <em className="italic text-navy-800">built for real operations</em>.
            </h2>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <Badge variant="navySoft">
              <Layers className="h-3 w-3" />
              Clean Architecture
            </Badge>
            <Badge variant="default">
              <Lock className="h-3 w-3" />
              Tenant-Isolated
            </Badge>
          </div>
        </Reveal>

        {/* Stacked Architectural Layers */}
        <div className="mt-12 grid gap-8 lg:grid-cols-12">
          <div className="space-y-3 lg:col-span-7">
            {ARCHITECTURE_LAYERS.map((layer, index) => (
              <Reveal key={layer.tier} delay={index * 0.04}>
                <div className="group flex flex-col gap-3 rounded-xl border border-ivory-200 bg-white p-5 transition-colors hover:border-ivory-300 sm:flex-row sm:items-start sm:gap-5">
                  <span className="font-mono text-xs font-semibold text-accent-orange">
                    {layer.tier}
                  </span>
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <h3 className="text-[15px] font-semibold text-navy-900">
                        {layer.name}
                      </h3>
                      <span className="font-mono text-[10.5px] text-ink-muted">
                        {layer.stack}
                      </span>
                    </div>
                    <p className="mt-1.5 text-sm leading-relaxed text-ink-secondary">
                      {layer.detail}
                    </p>
                  </div>
                </div>
              </Reveal>
            ))}
          </div>

          {/* Code Excerpts Column */}
          <div className="flex flex-col gap-4 lg:col-span-5">
            {CODE_HIGHLIGHTS.map((snippet, index) => (
              <Reveal key={snippet.file} delay={0.1 + index * 0.06}>
                <div className="overflow-hidden rounded-xl border border-navy-900/15 bg-navy-950 text-ivory-100">
                  <div className="flex items-center justify-between gap-2 border-b border-ivory-50/10 bg-navy-900/80 px-4 py-2.5">
                    <div className="flex min-w-0 items-center gap-2">
                      <Code2 className="h-3.5 w-3.5 shrink-0 text-accent-orange-bright" />
                      <span className="truncate font-mono text-[10.5px] text-ivory-100/80">
                        {snippet.file}
                      </span>
                    </div>
                    <span className="shrink-0 font-mono text-[9.5px] text-ivory-100/50 uppercase">
                      {snippet.label}
                    </span>
                  </div>
                  <pre className="overflow-x-auto p-4 font-mono text-[10.75px] leading-[1.68] text-ivory-100/88">
                    <code>{snippet.code}</code>
                  </pre>
                </div>
              </Reveal>
            ))}

            <Reveal delay={0.22}>
              <div className="rounded-xl border border-ivory-200 bg-ivory-100/80 p-4">
                <div className="flex items-start gap-3">
                  <Terminal className="mt-0.5 h-4 w-4 shrink-0 text-navy-900" />
                  <div>
                    <p className="text-xs font-semibold text-navy-900">
                      Security & Auth Highlights
                    </p>
                    <p className="mt-1 text-xs leading-relaxed text-ink-secondary">
                      Argon2 password hashing, email verification tokens with 60s resend
                      cooldown, Google Sign-In verification, anti-enumeration auth responses,
                      and strict prompt-injection guardrails across all agent prompts.
                    </p>
                  </div>
                </div>
              </div>
            </Reveal>
          </div>
        </div>
      </div>
    </section>
  );
}
