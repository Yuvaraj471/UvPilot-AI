"use client";

import * as React from "react";
import {
  AlertOctagon,
  CheckCircle2,
  History,
  Info,
  RotateCcw,
  ShieldAlert,
  ShieldCheck,
  UserCheck,
  XCircle,
} from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Reveal } from "@/components/ui/reveal";
import { cn } from "@/lib/utils";

type ActionType = "send_notification" | "read_business_data";
type ReviewerType = "requester" | "peer_admin";
type SimStatus = "awaiting_approval" | "pending" | "cancelled" | "auto_approved";

interface AuditEntry {
  id: number;
  step: string;
  level: "info" | "warning" | "error";
  message: string;
  timestamp: string;
}

const STATUS_LABELS: Record<SimStatus, string> = {
  awaiting_approval: "Awaiting approval",
  pending: "Approved (pending)",
  cancelled: "Cancelled",
  auto_approved: "Auto-approved",
};

const ACTION_POLICY = {
  read_business_data: {
    title: "Read business data",
    risk_level: "low" as const,
    requires_approval: false,
    description:
      "Routine internal data read inside your organization. Allowed to run automatically.",
    why: "No external customer is contacted and no records are modified.",
  },
  send_notification: {
    title: "Send notification",
    risk_level: "high" as const,
    requires_approval: true,
    description:
      "Sends an external payment reminder or customer alert that cannot be undone.",
    why: "External messages impact customer trust and must be reviewed by a second authorized person before sending.",
  },
};

export function ApprovalSandbox() {
  const [action, setAction] = React.useState<ActionType>("send_notification");
  const [reviewer, setReviewer] = React.useState<ReviewerType>("requester");
  const [reason, setReason] = React.useState("");
  const [status, setStatus] = React.useState<SimStatus>("awaiting_approval");
  const [feedback, setFeedback] = React.useState<{
    tone: "error" | "success" | "info";
    text: string;
  } | null>(null);
  const [logs, setLogs] = React.useState<AuditEntry[]>([
    {
      id: 1,
      step: "policy_check",
      level: "warning",
      message:
        "send_notification matched high-risk policy. Execution paused awaiting approval.",
      timestamp: "09:00:01 UTC",
    },
  ]);

  const policy = ACTION_POLICY[action];

  const switchAction = (next: ActionType) => {
    setAction(next);
    setFeedback(null);
    setReason("");
    if (next === "read_business_data") {
      setStatus("auto_approved");
      setLogs([
        {
          id: 1,
          step: "policy_check",
          level: "info",
          message:
            "read_business_data matched low-risk policy. Approved automatically.",
          timestamp: "09:00:01 UTC",
        },
      ]);
    } else {
      setStatus("awaiting_approval");
      setLogs([
        {
          id: 1,
          step: "policy_check",
          level: "warning",
          message:
            "send_notification matched high-risk policy. Execution paused awaiting approval.",
          timestamp: "09:00:01 UTC",
        },
      ]);
    }
  };

  const nowStamp = () => {
    const d = new Date();
    return `${String(d.getUTCHours()).padStart(2, "0")}:${String(
      d.getUTCMinutes()
    ).padStart(2, "0")}:${String(d.getUTCSeconds()).padStart(2, "0")} UTC`;
  };

  const handleApprove = () => {
    if (status !== "awaiting_approval") return;

    if (reviewer === "requester") {
      setFeedback({
        tone: "error",
        text: "Blocked: the person who requested this action cannot approve it themselves. Switch reviewer to Peer Admin.",
      });
      setLogs((prev) => [
        {
          id: prev.length + 1,
          step: "approval_guard",
          level: "error",
          message: "Self-approval blocked (requester matches approver).",
          timestamp: nowStamp(),
        },
        ...prev,
      ]);
      return;
    }

    setStatus("pending");
    setFeedback({
      tone: "success",
      text: "Demo status updated to pending (approved by peer admin). No real notification was sent.",
    });
    setLogs((prev) => [
      {
        id: prev.length + 1,
        step: "approval",
        level: "info",
        message: "Execution approved by Peer Admin in demonstration mode.",
        timestamp: nowStamp(),
      },
      ...prev,
    ]);
  };

  const handleReject = () => {
    if (status !== "awaiting_approval") return;
    const trimmed = reason.trim();
    if (trimmed.length < 10) {
      setFeedback({
        tone: "error",
        text: "Please enter at least 10 characters explaining why this execution is rejected.",
      });
      return;
    }

    setStatus("cancelled");
    setFeedback({
      tone: "info",
      text: "Demo execution cancelled and reason recorded in the preview log. No live record was modified.",
    });
    setLogs((prev) => [
      {
        id: prev.length + 1,
        step: "rejection",
        level: "warning",
        message: `Rejected by ${reviewer === "peer_admin" ? "Peer Admin" : "Requester"}: "${trimmed}"`,
        timestamp: nowStamp(),
      },
      ...prev,
    ]);
  };

  return (
    <section
      id="governance"
      aria-labelledby="governance-heading"
      className="border-b border-ivory-200 bg-ivory-100/75 py-18 sm:py-22 lg:py-26"
    >
      <div className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8">
        <div className="grid items-start gap-10 lg:grid-cols-12">
          <Reveal className="lg:col-span-5">
            <div className="inline-flex items-center gap-2.5">
              <span className="h-[2px] w-5 bg-accent-orange" aria-hidden="true" />
              <span className="font-mono text-[11px] font-medium tracking-[0.13em] text-navy-900 uppercase">
                Human-in-the-Loop Controls
              </span>
            </div>
            <h2
              id="governance-heading"
              className="mt-4 font-serif text-[30px] leading-[1.15] font-normal tracking-[-0.02em] text-navy-900 sm:text-[40px]"
            >
              Safe tasks run automatically.{" "}
              <em className="italic text-navy-800">Consequential ones wait</em>.
            </h2>
            <p className="mt-4 text-[15px] leading-relaxed text-ink-secondary">
              Every workflow action is checked against server-side approval rules — never
              trusting risk flags sent from the browser. Signed-in teams manage live
              queues in Approvals; test the policy logic below in simulation mode.
            </p>

            <div className="mt-6 space-y-3">
              {[
                {
                  title: "Automatic for low-risk reads",
                  body: "read_business_data runs without blocking daily checks or reports.",
                },
                {
                  title: "Paused for high-risk notifications",
                  body: "send_notification stops in Awaiting approval until reviewed.",
                },
                {
                  title: "No self-approvals & required reasons",
                  body: "Requesters cannot approve their own action, and rejections require 10+ characters.",
                },
              ].map((item) => (
                <div
                  key={item.title}
                  className="flex items-start gap-3 rounded-xl border border-ivory-200 bg-white/85 p-3.5"
                >
                  <ShieldCheck className="mt-0.5 h-4 w-4 shrink-0 text-status-sage" />
                  <div>
                    <p className="text-xs font-semibold text-navy-900">{item.title}</p>
                    <p className="mt-0.5 text-xs leading-relaxed text-ink-muted">
                      {item.body}
                    </p>
                  </div>
                </div>
              ))}
            </div>
          </Reveal>

          <Reveal delay={0.08} className="lg:col-span-7">
            <div className="overflow-hidden rounded-2xl border border-ivory-300/90 bg-white shadow-[0_2px_6px_rgba(11,21,38,0.04),0_20px_46px_-24px_rgba(11,21,38,0.16)]">
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-ivory-200 bg-ivory-50 px-4 py-3 sm:px-5">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="text-xs font-semibold text-navy-900">
                    Approval Policy Demonstration
                  </span>
                  <Badge variant="orange" className="text-[10px]">
                    Demo Only
                  </Badge>
                </div>
                <button
                  type="button"
                  onClick={() => switchAction(action)}
                  className="inline-flex items-center gap-1 text-xs font-medium text-ink-muted transition-colors cursor-pointer hover:text-navy-900"
                >
                  <RotateCcw className="h-3.5 w-3.5" />
                  Reset
                </button>
              </div>

              <div className="space-y-5 p-4 sm:p-6">
                {/* Explicit demo disclaimer */}
                <div className="flex items-start gap-2 rounded-lg border border-ivory-200 bg-ivory-50/80 px-3 py-2 text-[11.5px] text-ink-secondary">
                  <Info className="mt-0.5 h-3.5 w-3.5 shrink-0 text-navy-900" />
                  <span>
                    Interactive simulation using actual backend policy rules. Not connected
                    to a live backend — no real messages or business actions are sent.
                  </span>
                </div>

                {/* Action Choice */}
                <div>
                  <p className="font-mono text-[10.5px] font-medium tracking-[0.08em] text-ink-muted uppercase">
                    1. Choose an action
                  </p>
                  <div className="mt-2.5 grid gap-2.5 sm:grid-cols-2">
                    {(["send_notification", "read_business_data"] as const).map((key) => {
                      const active = action === key;
                      const p = ACTION_POLICY[key];
                      return (
                        <button
                          key={key}
                          type="button"
                          aria-pressed={active}
                          onClick={() => switchAction(key)}
                          className={cn(
                            "min-w-0 rounded-xl border p-3.5 text-left transition-all cursor-pointer",
                            active
                              ? key === "send_notification"
                                ? "border-accent-orange-border bg-accent-orange-soft/60"
                                : "border-status-sage/35 bg-status-sage-soft/55"
                              : "border-ivory-200 bg-white hover:border-ivory-300"
                          )}
                        >
                          <div className="flex flex-wrap items-center justify-between gap-1.5">
                            <span className="text-xs font-semibold text-navy-900">
                              {p.title}
                            </span>
                            <Badge
                              variant={p.risk_level === "high" ? "orange" : "sage"}
                              className="py-0 text-[10px]"
                            >
                              {p.risk_level} risk
                            </Badge>
                          </div>
                          <p className="mt-1 break-all font-mono text-[10px] text-ink-muted">{key}</p>
                          <p className="mt-1.5 text-[11.5px] leading-snug text-ink-secondary">
                            {p.description}
                          </p>
                        </button>
                      );
                    })}
                  </div>
                </div>

                {/* Why Explanation */}
                <div className="rounded-xl border border-ivory-200 bg-ivory-50/70 px-4 py-3 text-xs text-ink-secondary">
                  <strong className="text-navy-900">Why this rule exists:</strong>{" "}
                  {policy.why}
                </div>

                {/* Interactive Approval Area */}
                {policy.requires_approval ? (
                  <div className="space-y-4 rounded-xl border border-ivory-200 bg-ivory-50/70 p-4">
                    <div className="flex flex-wrap items-center justify-between gap-3">
                      <div>
                        <p className="font-mono text-[10.5px] font-medium tracking-[0.08em] text-ink-muted uppercase">
                          2. Acting reviewer
                        </p>
                        <div className="mt-2 inline-flex flex-wrap rounded-lg border border-ivory-200 bg-white p-1">
                          <button
                            type="button"
                            aria-pressed={reviewer === "requester"}
                            onClick={() => {
                              setReviewer("requester");
                              setFeedback(null);
                            }}
                            className={cn(
                              "rounded-md px-2.5 py-1.5 text-xs font-medium transition-colors cursor-pointer sm:px-3",
                              reviewer === "requester"
                                ? "bg-navy-900 text-ivory-50"
                                : "text-ink-muted hover:text-navy-900"
                            )}
                          >
                            Requester (self)
                          </button>
                          <button
                            type="button"
                            aria-pressed={reviewer === "peer_admin"}
                            onClick={() => {
                              setReviewer("peer_admin");
                              setFeedback(null);
                            }}
                            className={cn(
                              "inline-flex items-center gap-1.5 rounded-md px-2.5 py-1.5 text-xs font-medium transition-colors cursor-pointer sm:px-3",
                              reviewer === "peer_admin"
                                ? "bg-navy-900 text-ivory-50"
                                : "text-ink-muted hover:text-navy-900"
                            )}
                          >
                            <UserCheck className="h-3.5 w-3.5" />
                            Peer Admin
                          </button>
                        </div>
                      </div>

                      <div>
                        <p className="font-mono text-[10px] text-ink-muted uppercase">
                          Status
                        </p>
                        <Badge
                          variant={
                            status === "awaiting_approval"
                              ? "orange"
                              : status === "pending"
                                ? "sage"
                                : "crimson"
                          }
                          className="mt-1.5 text-[11px]"
                        >
                          {STATUS_LABELS[status]}
                        </Badge>
                      </div>
                    </div>

                    <div>
                      <label
                        htmlFor="rejection-reason"
                        className="block text-[11.5px] font-medium text-ink-secondary"
                      >
                        Rejection reason (min 10 characters when rejecting)
                      </label>
                      <input
                        id="rejection-reason"
                        type="text"
                        value={reason}
                        onChange={(e) => setReason(e.target.value)}
                        disabled={status !== "awaiting_approval"}
                        placeholder="e.g. Payment already received today."
                        className="mt-1.5 h-10 w-full rounded-lg border border-ivory-300 bg-white px-3 text-xs text-navy-900 placeholder:text-ink-muted/65 disabled:opacity-60"
                      />
                    </div>

                    <div className="flex flex-col gap-2.5 sm:flex-row">
                      <Button
                        type="button"
                        variant="default"
                        onClick={handleApprove}
                        disabled={status !== "awaiting_approval"}
                        className="flex-1"
                      >
                        <CheckCircle2 className="h-4 w-4" />
                        Approve (Demo)
                      </Button>
                      <Button
                        type="button"
                        variant="outline"
                        onClick={handleReject}
                        disabled={status !== "awaiting_approval"}
                        className="flex-1"
                      >
                        <XCircle className="h-4 w-4" />
                        Reject with reason
                      </Button>
                    </div>

                    {feedback && (
                      <div
                        role="status"
                        aria-live="polite"
                        className={cn(
                          "flex items-start gap-2 rounded-lg border p-3 text-xs",
                          feedback.tone === "error"
                            ? "border-status-crimson/25 bg-status-crimson-soft text-status-crimson"
                            : feedback.tone === "success"
                              ? "border-status-sage/25 bg-status-sage-soft text-status-sage"
                              : "border-ivory-300 bg-white text-ink-secondary"
                        )}
                      >
                        {feedback.tone === "error" ? (
                          <AlertOctagon className="mt-0.5 h-4 w-4 shrink-0" />
                        ) : (
                          <ShieldAlert className="mt-0.5 h-4 w-4 shrink-0" />
                        )}
                        <span>{feedback.text}</span>
                      </div>
                    )}
                  </div>
                ) : (
                  <div className="flex items-start gap-3 rounded-xl border border-status-sage/25 bg-status-sage-soft/55 p-4 text-xs text-status-sage">
                    <ShieldCheck className="mt-0.5 h-5 w-5 shrink-0" />
                    <p>
                      <strong>Runs automatically:</strong> Low-risk data reads do not pause
                      for human approval, while still staying strictly scoped to your
                      organization.
                    </p>
                  </div>
                )}

                {/* Execution History Preview */}
                <div className="rounded-xl border border-ivory-200 bg-navy-950 p-4 text-ivory-100">
                  <div className="flex items-center justify-between border-b border-ivory-50/10 pb-2.5">
                    <span className="inline-flex items-center gap-1.5 font-mono text-[11px] font-medium text-ivory-100/80">
                      <History className="h-3.5 w-3.5 text-accent-orange-bright" />
                      Demo Activity Log (Simulated)
                    </span>
                    <span className="font-mono text-[10px] text-ivory-100/45">
                      {logs.length} {logs.length === 1 ? "entry" : "entries"}
                    </span>
                  </div>
                  <ul className="mt-3 space-y-2" aria-live="polite">
                    {logs.map((entry) => (
                      <li
                        key={entry.id}
                        className="flex flex-col gap-0.5 text-[11px] sm:flex-row sm:items-baseline sm:justify-between sm:gap-4"
                      >
                        <div className="min-w-0 [overflow-wrap:anywhere]">
                          <span
                            className={cn(
                              "mr-2 font-mono text-[10px] uppercase",
                              entry.level === "error"
                                ? "text-[#f89b99]"
                                : entry.level === "warning"
                                  ? "text-[#f7b185]"
                                  : "text-[#6ec29e]"
                            )}
                          >
                            [{entry.step}]
                          </span>
                          <span className="text-ivory-100/85">{entry.message}</span>
                        </div>
                        <span className="shrink-0 font-mono text-[10px] text-ivory-100/45">
                          {entry.timestamp}
                        </span>
                      </li>
                    ))}
                  </ul>
                </div>
              </div>
            </div>
          </Reveal>
        </div>
      </div>
    </section>
  );
}
