"use client";

import Link from "next/link";
import { motion } from "framer-motion";
import { ArrowRight, ShieldCheck } from "lucide-react";
import { Button } from "@/components/ui/button";
import { HeroConsolePreview } from "@/components/previews/hero-console-preview";

export function HeroSection() {
  return (
    <section
      id="top"
      className="relative overflow-x-clip bg-ivory-50 bg-editorial-grid pt-8 pb-14 sm:pt-12 sm:pb-18 lg:pt-16 lg:pb-22"
    >
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-0 bg-[radial-gradient(ellipse_at_top_left,rgba(251,248,243,0.92)_0%,rgba(251,248,243,0.4)_55%,rgba(251,248,243,0.96)_100%)]"
      />

      <div className="relative mx-auto max-w-7xl px-4 sm:px-6 lg:px-8">
        <div className="grid items-center gap-10 lg:grid-cols-12 lg:gap-10">
          <div className="lg:col-span-5">
            <motion.div
              initial={{ opacity: 0, y: 10 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ duration: 0.45, ease: [0.22, 1, 0.36, 1] }}
              className="inline-flex items-center gap-2.5"
            >
              <span className="h-[2px] w-6 bg-accent-orange" aria-hidden="true" />
              <span className="font-mono text-[11px] font-medium tracking-[0.13em] text-navy-900 uppercase">
                Business Operations Platform
              </span>
            </motion.div>

            <motion.h1
              initial={{ opacity: 0, y: 14 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ duration: 0.58, delay: 0.05, ease: [0.22, 1, 0.36, 1] }}
              className="mt-4 font-serif text-[34px] leading-[1.1] font-normal tracking-[-0.025em] text-navy-900 sm:text-[48px] lg:text-[54px]"
            >
              Manage daily business operations from{" "}
              <em className="italic text-navy-800">one calm workspace</em>.
            </motion.h1>

            <motion.p
              initial={{ opacity: 0, y: 12 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ duration: 0.55, delay: 0.12, ease: [0.22, 1, 0.36, 1] }}
              className="mt-5 max-w-[46ch] text-[15px] leading-[1.68] text-ink-secondary sm:text-[16px]"
            >
              UvPilot-AI unites CRM, business analytics, and team access controls with a
              FastAPI backend for projects, finance, and policy-gated automations.
              Read-only AI insights are live via API, while four additional analysts await
              HTTP endpoints.
            </motion.p>

            <motion.div
              initial={{ opacity: 0, y: 12 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ duration: 0.55, delay: 0.18, ease: [0.22, 1, 0.36, 1] }}
              className="mt-7 flex flex-col gap-3 sm:flex-row sm:items-center"
            >
              <Button variant="default" size="lg" asChild className="w-full sm:w-auto">
                <Link href="#workspace">
                  Explore product tour
                  <ArrowRight className="h-4 w-4" />
                </Link>
              </Button>
              <Button variant="outline" size="lg" asChild className="w-full sm:w-auto">
                <Link href="#governance">See how approvals work</Link>
              </Button>
            </motion.div>

            <motion.div
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              transition={{ duration: 0.55, delay: 0.28 }}
              className="mt-6 flex flex-wrap items-center gap-x-4 gap-y-2 border-t border-ivory-200 pt-4 text-xs text-ink-muted"
            >
              <span className="inline-flex items-center gap-1.5">
                <ShieldCheck className="h-3.5 w-3.5 text-status-sage" />
                Humans approve high-risk actions
              </span>
              <span className="hidden h-3 w-px bg-ivory-300 sm:inline-block" />
              <span>Interactive demonstration with INR sample data</span>
            </motion.div>
          </div>

          <div className="lg:col-span-7">
            <HeroConsolePreview />
          </div>
        </div>
      </div>
    </section>
  );
}
