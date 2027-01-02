"use client";

import * as React from "react";
import { ArrowDown, ArrowRight, Bot, Lock, ShieldCheck, Sparkles } from "lucide-react";
import {
  Accordion,
  AccordionContent,
  AccordionItem,
  AccordionTrigger,
} from "@/components/ui/accordion";
import { Badge } from "@/components/ui/badge";
import { Reveal } from "@/components/ui/reveal";
import { LEAD_GRAPH_SAMPLES, SPECIALIZED_AGENTS } from "@/data/showcase-data";
import { cn } from "@/lib/utils";

export function LangGraphSection() {
  const [selectedId, setSelectedId] = React.useState<"hot" | "warm" | "cold">("hot");
  const sample =
    LEAD_GRAPH_SAMPLES.find((item) => item.id === selectedId) ?? LEAD_GRAPH_SAMPLES[0];

  const steps = [
    { label: "1. Read enquiry", active: true, note: sample.channel },
    { label: "2. Assess urgency", active: true, note: `Marked ${sample.priority}` },
    { label: "3. Suggest next step", active: true, note: sample.handlerLabel },
  ];

  return (
    <section
      id="agents"
      aria-labelledby="agents-heading"
      className="relative overflow-x-clip bg-navy-950 bg-navy-grid py-18 text-ivory-50 sm:py-22 lg:py-26"
    >
      <div className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8">
        <Reveal className="flex flex-col justify-between gap-5 lg:flex-row lg:items-end">
          <div className="max-w-2xl">
            <div className="inline-flex items-center gap-2.5">
              <span className="h-[2px] w-5 bg-accent-orange-bright" aria-hidden="true" />
              <span className="font-mono text-[11px] font-medium tracking-[0.13em] text-ivory-100/80 uppercase">
                Five Specialized AI Agents
              </span>
            </div>
            <h2
              id="agents-heading"
              className="mt-4 font-serif text-[30px] leading-[1.15] font-normal tracking-[-0.02em] text-ivory-50 sm:text-[40px]"
            >
              Practical AI assistance with{" "}
              <em className="italic text-[#f7b185]">clear boundaries</em>.
            </h2>
            <p className="mt-3 text-[15px] leading-relaxed text-ivory-100/74">
              Five specialized read-only analysts are exposed over authenticated HTTP APIs
              with role checks and usage quotas. The{" "}
              <strong className="font-medium text-ivory-50">Insights Agent</strong> powers
              executive briefings on the dashboard, while all five agents are available
              on-demand inside the signed-in workspace. None can edit records or execute
              transactions.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <Badge variant="darkSubtle" className="py-1">
              <Lock className="h-3 w-3 text-accent-orange-bright" />
              5 API connected · Role-gated
            </Badge>
            <Badge variant="darkSubtle" className="py-1">
              <ShieldCheck className="h-3 w-3 text-[#6ec29e]" />
              Read-only advisory
            </Badge>
          </div>
        </Reveal>

        {/* Five Specialized Agent Cards (Desktop & Tablet) */}
        <div className="mt-10 hidden gap-4 sm:grid sm:grid-cols-2 lg:grid-cols-3 lg:gap-5">
          {SPECIALIZED_AGENTS.map((agent, idx) => {
            const isFeatured = agent.id === "insights";
            return (
            <Reveal
              key={agent.id}
              delay={idx * 0.04}
              className={idx === 4 ? "sm:col-span-2 lg:col-span-2" : undefined}
            >
              <article
                className={cn(
                  "flex h-full min-w-0 flex-col justify-between rounded-2xl border p-5 sm:p-6",
                  isFeatured
                    ? "border-[#6ec29e]/40 bg-gradient-to-b from-navy-900/95 to-navy-950/95 shadow-[0_0_0_1px_rgba(110,194,158,0.12)]"
                    : "border-ivory-50/12 bg-navy-900/75"
                )}
              >
                <div>
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <div className="flex items-center gap-2.5">
                      <div
                        className={cn(
                          "flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border bg-navy-950",
                          isFeatured
                            ? "border-[#6ec29e]/35 text-[#8fd9b8]"
                            : "border-ivory-50/12 text-accent-orange-bright"
                        )}
                      >
                        {isFeatured ? (
                          <Sparkles className="h-4 w-4" />
                        ) : (
                          <Bot className="h-4 w-4" />
                        )}
                      </div>
                      <h3 className="text-[15px] font-semibold text-ivory-50">
                        {agent.name}
                      </h3>
                    </div>
                    <Badge
                      variant={isFeatured ? "orangeDark" : "darkSubtle"}
                      className={cn(
                        "py-0.5 text-[10px]",
                        isFeatured &&
                          "border-[#6ec29e]/35 bg-[#1f6e52]/25 text-[#8fd9b8]"
                      )}
                    >
                      {agent.availabilityLabel}
                    </Badge>
                  </div>

                  <p className="mt-3.5 text-[13px] leading-relaxed text-ivory-100/86">
                    {agent.responsibility}
                  </p>

                  <div className="mt-4 border-t border-ivory-50/10 pt-3">
                    <p className="font-mono text-[10px] tracking-[0.08em] text-ivory-100/55 uppercase">
                      Works with
                    </p>
                    <p className="mt-1 text-xs leading-relaxed text-ivory-100/75">
                      {agent.dataUsed}
                    </p>
                  </div>

                  <div className="mt-3.5">
                    <p className="font-mono text-[10px] tracking-[0.08em] text-ivory-100/55 uppercase">
                      Helps you accomplish
                    </p>
                    <ul className="mt-1.5 space-y-1.5 text-xs text-ivory-100/82">
                      {agent.helpsWith.map((item) => (
                        <li key={item} className="flex items-start gap-2">
                          <span
                            className={cn(
                              "mt-1.5 h-1.5 w-1.5 shrink-0 rounded-full",
                              isFeatured ? "bg-[#6ec29e]" : "bg-accent-orange-bright"
                            )}
                          />
                          <span>{item}</span>
                        </li>
                      ))}
                    </ul>
                  </div>
                </div>

                <div className="mt-5 rounded-xl border border-ivory-50/10 bg-navy-950/75 p-3">
                  <p className="font-mono text-[9.5px] tracking-[0.08em] text-[#f7b185] uppercase">
                    Boundary
                  </p>
                  <p className="mt-1 text-[11px] leading-relaxed text-ivory-100/74">
                    {agent.limitations}
                  </p>
                </div>
              </article>
            </Reveal>
            );
          })}
        </div>

        {/* Five Agents Accordion (Mobile) */}
        <div className="mt-8 rounded-2xl border border-ivory-50/12 bg-navy-900/75 px-4 sm:hidden">
          <Accordion type="single" collapsible defaultValue="insights">
            {SPECIALIZED_AGENTS.map((agent) => (
              <AccordionItem key={agent.id} value={agent.id}>
                <AccordionTrigger className="text-ivory-50 hover:text-ivory-50">
                  <span className="flex min-w-0 flex-wrap items-center gap-2">
                    <Bot className="h-4 w-4 shrink-0 text-accent-orange-bright" />
                    <span>{agent.name}</span>
                    <Badge
                      variant={
                        agent.availability === "api_connected" ? "orangeDark" : "darkSubtle"
                      }
                      className={cn(
                        "py-0 text-[9.5px]",
                        agent.availability === "api_connected" &&
                          "border-[#6ec29e]/35 bg-[#1f6e52]/25 text-[#8fd9b8]"
                      )}
                    >
                      {agent.availabilityLabel}
                    </Badge>
                  </span>
                </AccordionTrigger>
                <AccordionContent className="space-y-3 text-xs text-ivory-100/80">
                  <p className="leading-relaxed text-ivory-100/90">
                    {agent.responsibility}
                  </p>
                  <div>
                    <p className="font-mono text-[10px] text-ivory-100/50 uppercase">
                      Works with
                    </p>
                    <p className="mt-0.5">{agent.dataUsed}</p>
                  </div>
                  <div>
                    <p className="font-mono text-[10px] text-ivory-100/50 uppercase">
                      Helps you accomplish
                    </p>
                    <ul className="mt-1 space-y-1">
                      {agent.helpsWith.map((h) => (
                        <li key={h} className="flex items-start gap-2">
                          <span className="mt-1.5 h-1 w-1 shrink-0 rounded-full bg-accent-orange-bright" />
                          <span>{h}</span>
                        </li>
                      ))}
                    </ul>
                  </div>
                  <div className="rounded-lg border border-ivory-50/10 bg-navy-950/75 p-2.5">
                    <p className="font-mono text-[9.5px] text-[#f7b185] uppercase">
                      Limitation
                    </p>
                    <p className="mt-0.5 text-[11px] text-ivory-100/72">
                      {agent.limitations}
                    </p>
                  </div>
                </AccordionContent>
              </AccordionItem>
            ))}
          </Accordion>
        </div>

        {/* Plain-Language LangGraph Explanation & Guided Demo */}
        <Reveal delay={0.08} className="mt-12">
          <div className="rounded-2xl border border-ivory-50/12 bg-navy-900/70 p-5 sm:p-7">
            <div className="flex flex-col justify-between gap-4 border-b border-ivory-50/10 pb-5 lg:flex-row lg:items-end">
              <div className="max-w-2xl">
                <p className="font-mono text-[10.5px] tracking-[0.12em] text-[#f7b185] uppercase">
                  How Guided Enquiry Routing Works (LangGraph)
                </p>
                <h3 className="mt-1.5 font-serif text-[24px] font-normal text-ivory-50 sm:text-[28px]">
                  Step-by-step lead triage, without black-box guessing
                </h3>
                <p className="mt-2 text-xs leading-relaxed text-ivory-100/75 sm:text-sm">
                  The workflow follows a fixed three-step path: read the enquiry, classify
                  urgency (Hot, Warm, or Cold), and suggest a matching next step. Inside
                  the signed-in app it runs as an approval-gated, advisory-only automation
                  action (<code className="font-mono text-[11px] text-ivory-50/90">qualify_lead_ai</code>)
                  that excludes free-text lead notes.{" "}
                  <strong className="font-medium text-ivory-50">
                    The preview below is simulated and not connected to live CRM records.
                  </strong>
                </p>
              </div>

              <Badge variant="darkSubtle" className="self-start lg:self-auto text-[10px]">
                Simulated Demo · Not Connected to CRM
              </Badge>
            </div>

            <div className="mt-5 flex flex-wrap gap-2" role="group" aria-label="Choose a sample enquiry">
              {LEAD_GRAPH_SAMPLES.map((item) => {
                const active = item.id === selectedId;
                return (
                  <button
                    key={item.id}
                    type="button"
                    aria-pressed={active}
                    onClick={() => setSelectedId(item.id)}
                    className={cn(
                      "rounded-lg border px-3.5 py-2 text-xs font-medium transition-colors cursor-pointer",
                      active
                        ? "border-accent-orange-bright bg-accent-orange-bright/20 text-ivory-50"
                        : "border-ivory-50/15 bg-navy-950/60 text-ivory-100/70 hover:border-ivory-50/35 hover:text-ivory-50"
                    )}
                  >
                    {item.label}
                  </button>
                );
              })}
            </div>

            <div className="mt-6 grid gap-5 lg:grid-cols-12">
              <div className="space-y-4 lg:col-span-7">
                {/* Plain 3-step visual flow */}
                <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
                  {steps.map((step, i) => (
                    <React.Fragment key={step.label}>
                      <div className="flex-1 rounded-xl border border-ivory-50/14 bg-navy-950 px-3.5 py-3">
                        <p className="font-mono text-[11px] font-medium text-ivory-50">
                          {step.label}
                        </p>
                        <p className="mt-0.5 text-[11px] text-[#f7b185]">{step.note}</p>
                      </div>
                      {i < steps.length - 1 && (
                        <>
                          <ArrowRight
                            className="hidden h-4 w-4 shrink-0 text-ivory-100/40 sm:block"
                            aria-hidden="true"
                          />
                          <ArrowDown
                            className="mx-auto h-4 w-4 shrink-0 text-ivory-100/40 sm:hidden"
                            aria-hidden="true"
                          />
                        </>
                      )}
                    </React.Fragment>
                  ))}
                </div>

                <div className="rounded-xl border border-ivory-50/10 bg-navy-950/70 p-4">
                  <p className="font-mono text-[10px] tracking-[0.08em] text-ivory-100/50 uppercase">
                    Sample Customer Message · {sample.channel}
                  </p>
                  <p className="mt-2 text-sm leading-relaxed text-ivory-100/90">
                    &ldquo;{sample.enquiry}&rdquo;
                  </p>
                </div>
              </div>

              <div
                aria-live="polite"
                className="flex flex-col justify-between rounded-xl border border-ivory-50/12 bg-navy-950 p-5 lg:col-span-5"
              >
                <div>
                  <div className="flex items-center justify-between gap-2">
                    <span className="inline-flex items-center gap-1.5 text-xs font-medium text-ivory-100/75">
                      <Sparkles className="h-3.5 w-3.5 text-accent-orange-bright" />
                      Suggested Outcome
                    </span>
                    <Badge variant="orangeDark" className="font-mono text-[10px] uppercase">
                      {sample.priority} priority
                    </Badge>
                  </div>

                  <p className="mt-3.5 text-xs leading-relaxed text-ivory-100/80">
                    <strong className="text-ivory-50">Why:</strong> {sample.reasoning}
                  </p>
                  <p className="mt-3 text-xs leading-relaxed text-ivory-50">
                    <strong className="text-[#6ec29e]">Recommended next step:</strong>{" "}
                    {sample.recommendation}
                  </p>
                </div>

                <div className="mt-4 flex items-center justify-between border-t border-ivory-50/10 pt-3 text-[11px] text-ivory-100/60">
                  <span>{sample.handlerLabel}</span>
                  <span className="font-mono text-[#6ec29e] tabular-nums">
                    Confidence {Math.round(sample.confidence * 100)}%
                  </span>
                </div>
              </div>
            </div>
          </div>
        </Reveal>
      </div>
    </section>
  );
}
