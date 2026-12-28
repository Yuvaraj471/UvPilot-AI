"use client";

import * as React from "react";
import { ShieldAlert, ShieldCheck, Zap } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { AUTOMATIONS_DATA } from "@/data/showcase-data";
import { cn } from "@/lib/utils";

export function AutomationsTab() {
  const [activeState, setActiveState] = React.useState<Record<string, boolean>>(() =>
    Object.fromEntries(AUTOMATIONS_DATA.map((wf) => [wf.id, wf.is_active]))
  );
  const [notice, setNotice] = React.useState<string | null>(null);

  const toggle = (id: string, name: string) => {
    setActiveState((prev) => {
      const nextValue = !prev[id];
      setNotice(
        `Demo state updated: "${name}" is now ${nextValue ? "active" : "paused"} (no real schedule modified).`
      );
      return { ...prev, [id]: nextValue };
    });
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <div className="flex flex-wrap items-center gap-2">
            <h4 className="text-sm font-semibold text-navy-900">Workflow Automations</h4>
            <Badge variant="navySoft" className="py-0 text-[10px]">Backend API ready</Badge>
          </div>
          <p className="mt-0.5 text-xs text-ink-muted">
            Sample runs matching backend statuses · toggles update local demo state only
          </p>
        </div>
        <Badge variant="orange" className="text-[10px]">
          Demo Only
        </Badge>
      </div>

      {notice && (
        <div
          role="status"
          aria-live="polite"
          className="rounded-lg border border-ivory-300 bg-ivory-50 px-3.5 py-2 text-xs text-ink-secondary"
        >
          {notice}
        </div>
      )}

      <div className="space-y-2.5">
        {AUTOMATIONS_DATA.map((wf) => {
          const isActive = activeState[wf.id];
          return (
            <div
              key={wf.id}
              className="flex flex-col justify-between gap-3 rounded-xl border border-ivory-200 bg-white p-4 sm:flex-row sm:items-center"
            >
              <div className="flex min-w-0 items-start gap-3">
                <div
                  className={cn(
                    "mt-0.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border",
                    wf.risk_level === "high"
                      ? "border-accent-orange-border bg-accent-orange-soft text-accent-orange"
                      : "border-status-sage/20 bg-status-sage-soft text-status-sage"
                  )}
                >
                  {wf.risk_level === "high" ? (
                    <ShieldAlert className="h-4 w-4" />
                  ) : (
                    <ShieldCheck className="h-4 w-4" />
                  )}
                </div>

                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="text-sm font-semibold text-navy-900">{wf.name}</span>
                    <Badge
                      variant={
                        wf.lastStatus === "awaiting_approval"
                          ? "orange"
                          : wf.lastStatus === "completed"
                            ? "sage"
                            : "default"
                      }
                      className="text-[10px]"
                    >
                      {wf.lastStatus}
                    </Badge>
                  </div>
                  <p className="mt-1 text-xs text-ink-muted">
                    <span className="inline-flex items-center gap-1 font-mono text-[11px] text-navy-900">
                      <Zap className="h-3 w-3 text-accent-orange" />
                      {wf.trigger_type}
                    </span>{" "}
                    · {wf.scheduleLabel}
                  </p>
                  <p className="mt-0.5 text-[11px] text-ink-muted">
                    {wf.requires_approval
                      ? "Requires peer approval before running."
                      : "Low-risk read check — runs automatically."}
                  </p>
                </div>
              </div>

              <div className="flex items-center justify-between gap-4 border-t border-ivory-200 pt-2.5 sm:justify-end sm:border-t-0 sm:pt-0">
                <span className="text-[11px] text-ink-muted">
                  {isActive ? "Active" : "Paused"} · {wf.lastRun}
                </span>
                <button
                  type="button"
                  role="switch"
                  aria-checked={isActive}
                  aria-label={`Toggle ${wf.name}`}
                  onClick={() => toggle(wf.id, wf.name)}
                  className={cn(
                    "relative inline-flex h-6 w-11 shrink-0 items-center rounded-full transition-colors cursor-pointer",
                    isActive ? "bg-navy-900" : "bg-ivory-300"
                  )}
                >
                  <span
                    className={cn(
                      "inline-block h-4.5 w-4.5 transform rounded-full bg-white shadow-xs transition-transform",
                      isActive ? "translate-x-[22px]" : "translate-x-[3px]"
                    )}
                  />
                </button>
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}
