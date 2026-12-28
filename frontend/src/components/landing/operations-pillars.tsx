"use client";

import { ArrowRight, Building2, CheckCircle2 } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Reveal } from "@/components/ui/reveal";
import { BUSINESS_PROBLEMS, WHO_ITS_FOR } from "@/data/showcase-data";

const WORKFLOW_STEPS = [
  { step: "01", title: "Capture & convert", note: "Leads & customers in CRM (live)" },
  { step: "02", title: "Deliver work", note: "Projects & tasks (API ready)" },
  { step: "03", title: "Track finances", note: "Invoices & payments (API ready)" },
  { step: "04", title: "Review & automate", note: "Policies gate risky actions (API ready)" },
];

export function OperationsPillars() {
  return (
    <section
      id="platform"
      aria-labelledby="platform-heading"
      className="bg-ivory-50 py-18 sm:py-22 lg:py-26"
    >
      <div className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8">
        <Reveal className="max-w-2xl">
          <div className="inline-flex items-center gap-2.5">
            <span className="h-[2px] w-5 bg-accent-orange" aria-hidden="true" />
            <span className="font-mono text-[11px] font-medium tracking-[0.13em] text-navy-900 uppercase">
              Problems Solved
            </span>
          </div>
          <h2
            id="platform-heading"
            className="mt-4 font-serif text-[30px] leading-[1.15] font-normal tracking-[-0.02em] text-navy-900 sm:text-[40px]"
          >
            Replace scattered tools with{" "}
            <em className="italic text-navy-800">one connected workflow</em>.
          </h2>
          <p className="mt-3.5 text-[15px] leading-relaxed text-ink-secondary">
            Small businesses lose time moving information between spreadsheets, email
            threads, and separate invoicing sheets. UvPilot-AI links daily records under one
            organization account.
          </p>
        </Reveal>

        {/* Problem → Solution Grid */}
        <div className="mt-10 grid gap-4 md:grid-cols-2">
          {BUSINESS_PROBLEMS.map((item, idx) => (
            <Reveal key={item.problem} delay={idx * 0.04}>
              <article className="flex h-full min-w-0 flex-col justify-between rounded-2xl border border-ivory-200 bg-white p-5 sm:p-6">
                <div>
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="font-mono text-[10.5px] font-medium tracking-[0.08em] text-accent-orange uppercase">
                      {item.module}
                    </span>
                    <Badge
                      variant={item.availability === "live" ? "sage" : "navySoft"}
                      className="text-[10px]"
                    >
                      {item.availabilityLabel}
                    </Badge>
                  </div>
                  <h3 className="mt-2.5 font-serif text-[22px] font-medium tracking-[-0.01em] text-navy-900">
                    {item.problem}
                  </h3>
                  <p className="mt-2 text-sm leading-relaxed text-ink-secondary">
                    {item.solution}
                  </p>
                </div>
              </article>
            </Reveal>
          ))}
        </div>

        {/* Status Legend */}
        <div className="mt-5 flex flex-wrap items-center gap-x-4 gap-y-2 rounded-xl border border-ivory-200 bg-white/80 px-4 py-3 text-xs text-ink-secondary">
          <span className="font-mono text-[10px] font-medium tracking-[0.08em] text-ink-muted uppercase">
            Availability guide:
          </span>
          <span className="inline-flex items-center gap-1.5">
            <Badge variant="sage" className="py-0 text-[10px]">Live in app</Badge>
            <span>Connected UI + API</span>
          </span>
          <span className="inline-flex items-center gap-1.5">
            <Badge variant="navySoft" className="py-0 text-[10px]">Backend API ready</Badge>
            <span>UI planned next</span>
          </span>
          <span className="inline-flex items-center gap-1.5">
            <Badge variant="orange" className="py-0 text-[10px]">Demo</Badge>
            <span>Sample data preview</span>
          </span>
        </div>

        {/* How modules connect */}
        <Reveal delay={0.08} className="mt-8">
          <div className="rounded-2xl border border-ivory-200 bg-ivory-100/75 p-5 sm:p-6">
            <p className="font-mono text-[10.5px] font-medium tracking-[0.12em] text-ink-muted uppercase">
              How Your Modules Work Together
            </p>
            <div className="mt-4 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
              {WORKFLOW_STEPS.map((item, index) => (
                <div key={item.step} className="relative flex items-start gap-3">
                  <span className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-navy-900 font-mono text-[11px] font-medium text-ivory-50">
                    {item.step}
                  </span>
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center justify-between gap-2">
                      <p className="text-sm font-semibold text-navy-900">{item.title}</p>
                      {index < WORKFLOW_STEPS.length - 1 && (
                        <ArrowRight
                          className="hidden h-3.5 w-3.5 shrink-0 text-ink-muted lg:block"
                          aria-hidden="true"
                        />
                      )}
                    </div>
                    <p className="mt-0.5 text-xs text-ink-muted">{item.note}</p>
                  </div>
                </div>
              ))}
            </div>
          </div>
        </Reveal>

        {/* Who Should Use UvPilot-AI */}
        <Reveal delay={0.1} className="mt-14">
          <div className="flex flex-col justify-between gap-4 border-t border-ivory-200 pt-10 lg:flex-row lg:items-end">
            <div>
              <p className="font-mono text-[10.5px] font-medium tracking-[0.13em] text-ink-muted uppercase">
                Who It&apos;s Designed For
              </p>
              <h3 className="mt-2 font-serif text-[26px] font-normal text-navy-900 sm:text-[30px]">
                Built for hands-on operating teams
              </h3>
            </div>
            <p className="max-w-sm text-xs leading-relaxed text-ink-muted">
              Ideal when an owner, manager, and small staff share customer enquiries,
              project deadlines, and financial tracking.
            </p>
          </div>

          <div className="mt-6 grid gap-4 md:grid-cols-3">
            {WHO_ITS_FOR.map((audience) => (
              <div
                key={audience.title}
                className="rounded-xl border border-ivory-200 bg-white p-5"
              >
                <div className="flex items-center gap-2 text-navy-900">
                  <Building2 className="h-4 w-4 shrink-0 text-accent-orange" />
                  <h4 className="text-sm font-semibold">{audience.title}</h4>
                </div>
                <p className="mt-2 text-xs leading-relaxed text-ink-secondary">
                  {audience.description}
                </p>
                <p className="mt-3 inline-flex items-center gap-1.5 text-[11px] font-medium text-status-sage">
                  <CheckCircle2 className="h-3.5 w-3.5" />
                  Multi-user role controls included
                </p>
              </div>
            ))}
          </div>
        </Reveal>
      </div>
    </section>
  );
}
