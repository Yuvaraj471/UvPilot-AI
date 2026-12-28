"use client";

import * as React from "react";
import { AnimatePresence, motion } from "framer-motion";
import {
  Building2,
  FolderKanban,
  Landmark,
  LayoutDashboard,
  Sparkles,
  Users,
  Workflow,
} from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Reveal } from "@/components/ui/reveal";
import { UvPilotMark } from "@/components/brand/uvpilot-mark";
import { SHOWCASE_ORG } from "@/data/showcase-data";
import { OverviewTab } from "@/components/previews/overview-tab";
import { CrmTab } from "@/components/previews/crm-tab";
import { FinanceTab } from "@/components/previews/finance-tab";
import { ProjectsTab } from "@/components/previews/projects-tab";
import { AutomationsTab } from "@/components/previews/automations-tab";
import { AiInsightsTab } from "@/components/previews/ai-insights-tab";
import { cn } from "@/lib/utils";

type TabId = "overview" | "crm" | "projects" | "finance" | "automations" | "insights";

const WORKSPACE_TABS: {
  id: TabId;
  label: string;
  caption: string;
  icon: React.ComponentType<{ className?: string }>;
}[] = [
  { id: "overview", label: "Overview", caption: "Daily summary", icon: LayoutDashboard },
  { id: "crm", label: "CRM", caption: "Clients & leads", icon: Users },
  { id: "projects", label: "Projects", caption: "Delivery & tasks", icon: FolderKanban },
  { id: "finance", label: "Finance", caption: "INR ledger & dues", icon: Landmark },
  { id: "automations", label: "Automations", caption: "Workflow rules", icon: Workflow },
  { id: "insights", label: "AI Insights", caption: "Executive brief", icon: Sparkles },
];

export function DashboardShowcase() {
  const [activeTab, setActiveTab] = React.useState<TabId>("overview");
  const currentMeta = WORKSPACE_TABS.find((t) => t.id === activeTab)!;

  return (
    <section
      id="workspace"
      aria-labelledby="workspace-heading"
      className="border-t border-ivory-200 bg-ivory-100/70 py-18 sm:py-22 lg:py-26"
    >
      <div className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8">
        <Reveal className="flex flex-col justify-between gap-5 lg:flex-row lg:items-end">
          <div className="max-w-2xl">
            <div className="inline-flex items-center gap-2.5">
              <span className="h-[2px] w-5 bg-accent-orange" aria-hidden="true" />
              <span className="font-mono text-[11px] font-medium tracking-[0.13em] text-navy-900 uppercase">
                Product Tour · Interactive Demo
              </span>
            </div>
            <h2
              id="workspace-heading"
              className="mt-4 font-serif text-[30px] leading-[1.15] font-normal tracking-[-0.02em] text-navy-900 sm:text-[40px]"
            >
              Explore every module in{" "}
              <em className="italic text-navy-800">one consistent design</em>.
            </h2>
          </div>

          <p className="max-w-sm text-sm leading-relaxed text-ink-secondary">
            Switch between all six workspace views below. Overview, CRM, and Insights Agent
            are live inside the signed-in app; Projects, Finance, and Automations are
            backend-API ready. All figures shown here are INR sample data.
          </p>
        </Reveal>

        <Reveal delay={0.06} className="mt-9">
          <div className="overflow-hidden rounded-2xl border border-ivory-300/90 bg-ivory-50 shadow-[0_2px_6px_rgba(11,21,38,0.04),0_24px_60px_-28px_rgba(11,21,38,0.18)]">
            {/* App Top Chrome */}
            <div className="flex flex-wrap items-center justify-between gap-2.5 border-b border-ivory-200 bg-white px-4 py-3 sm:px-5">
              <div className="flex items-center gap-2.5">
                <div className="hidden items-center gap-1.5 sm:flex" aria-hidden="true">
                  <span className="h-2.5 w-2.5 rounded-full bg-ivory-300" />
                  <span className="h-2.5 w-2.5 rounded-full bg-ivory-300" />
                  <span className="h-2.5 w-2.5 rounded-full bg-ivory-300" />
                </div>
                <div className="hidden h-4 w-px bg-ivory-200 sm:block" />
                <div className="flex items-center gap-2 text-xs font-medium text-navy-900">
                  <Building2 className="h-3.5 w-3.5 shrink-0 text-ink-muted" />
                  <span>{SHOWCASE_ORG.name}</span>
                  <span className="hidden text-ink-muted sm:inline">
                    · {SHOWCASE_ORG.location}
                  </span>
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <Badge variant="orange" className="text-[10px]">
                  Demo · Sample Data
                </Badge>
                <Badge variant="default" className="hidden font-mono text-[10px] sm:inline-flex">
                  {SHOWCASE_ORG.period}
                </Badge>
              </div>
            </div>

            {/* Mobile / Tablet Scrollable Tabs with Right Fade */}
            <div className="relative border-b border-ivory-200 bg-white/90 lg:hidden">
              <div
                role="tablist"
                aria-label="Product preview modules"
                className="no-scrollbar flex items-center gap-1.5 overflow-x-auto px-3 py-2.5 pr-10"
              >
                {WORKSPACE_TABS.map((tab) => {
                  const Icon = tab.icon;
                  const isActive = tab.id === activeTab;
                  return (
                    <button
                      key={tab.id}
                      type="button"
                      role="tab"
                      aria-selected={isActive}
                      onClick={() => setActiveTab(tab.id)}
                      className={cn(
                        "inline-flex shrink-0 items-center gap-1.5 rounded-lg px-3 py-2 text-xs font-medium transition-colors cursor-pointer",
                        isActive
                          ? "bg-navy-900 text-ivory-50"
                          : "border border-ivory-200 bg-ivory-50 text-ink-secondary"
                      )}
                    >
                      <Icon className="h-3.5 w-3.5" />
                      {tab.label}
                    </button>
                  );
                })}
              </div>
              <div
                aria-hidden="true"
                className="pointer-events-none absolute inset-y-0 right-0 w-9 bg-gradient-to-l from-white via-white/85 to-transparent"
              />
            </div>

            {/* Desktop Sidebar + Dynamic Preview Canvas */}
            <div className="grid lg:grid-cols-[224px_1fr]">
              <aside className="hidden flex-col justify-between border-r border-ivory-200 bg-white p-4 lg:flex">
                <div>
                  <div className="mb-5 flex items-center gap-2 px-2">
                    <UvPilotMark className="h-6 w-6" />
                    <span className="font-serif text-base font-medium text-navy-900">
                      UvPilot
                    </span>
                  </div>

                  <p className="mb-2 px-2 font-mono text-[10px] tracking-[0.12em] text-ink-muted uppercase">
                    Workspace
                  </p>
                  <nav aria-label="Workspace preview tabs" className="space-y-1">
                    {WORKSPACE_TABS.map((tab) => {
                      const Icon = tab.icon;
                      const isActive = tab.id === activeTab;
                      return (
                        <button
                          key={tab.id}
                          type="button"
                          onClick={() => setActiveTab(tab.id)}
                          aria-current={isActive ? "page" : undefined}
                          className={cn(
                            "relative flex w-full items-center gap-2.5 rounded-lg px-2.5 py-2.5 text-left text-[13px] font-medium transition-colors cursor-pointer",
                            isActive
                              ? "text-navy-900"
                              : "text-ink-muted hover:bg-ivory-50 hover:text-navy-900"
                          )}
                        >
                          {isActive && (
                            <motion.span
                              layoutId="workspaceActivePill"
                              transition={{ type: "spring", stiffness: 380, damping: 32 }}
                              className="absolute inset-0 rounded-lg border border-ivory-200 bg-ivory-100/90"
                            />
                          )}
                          <Icon
                            className={cn(
                              "relative z-10 h-4 w-4 shrink-0",
                              isActive ? "text-accent-orange" : "text-ink-muted"
                            )}
                          />
                          <span className="relative z-10">{tab.label}</span>
                        </button>
                      );
                    })}
                  </nav>
                </div>

                <div className="mt-6 rounded-xl border border-ivory-200 bg-ivory-50 p-3">
                  <p className="text-[11px] font-semibold text-navy-900">
                    {currentMeta.label}
                  </p>
                  <p className="mt-0.5 text-[11px] text-ink-muted">{currentMeta.caption}</p>
                  <p className="mt-2 border-t border-ivory-200 pt-2 text-[10px] text-ink-muted">
                    Currency: <strong className="font-mono text-navy-900">INR (₹)</strong>
                  </p>
                </div>
              </aside>

              <div className="min-h-[430px] p-4 sm:p-6">
                <AnimatePresence mode="wait">
                  <motion.div
                    key={activeTab}
                    initial={{ opacity: 0, y: 6 }}
                    animate={{ opacity: 1, y: 0 }}
                    exit={{ opacity: 0, y: -4 }}
                    transition={{ duration: 0.22, ease: [0.22, 1, 0.36, 1] }}
                  >
                    {activeTab === "overview" && <OverviewTab />}
                    {activeTab === "crm" && <CrmTab />}
                    {activeTab === "projects" && <ProjectsTab />}
                    {activeTab === "finance" && <FinanceTab />}
                    {activeTab === "automations" && <AutomationsTab />}
                    {activeTab === "insights" && <AiInsightsTab />}
                  </motion.div>
                </AnimatePresence>
              </div>
            </div>
          </div>
        </Reveal>
      </div>
    </section>
  );
}
