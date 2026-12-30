"use client";

import * as React from "react";
import Link from "next/link";
import { AlertCircle, CheckCircle2, Info, Loader2 } from "lucide-react";
import { ActionPolicySummary } from "@/components/automations/automation-badges";
import { Button } from "@/components/ui/button";
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetTitle,
} from "@/components/ui/sheet";
import { ApiError, backendApi } from "@/lib/api-client";
import {
  EXECUTION_STATUS_LABELS,
  getActionPolicyMeta,
  parseJsonObjectInput,
} from "@/lib/automation-helpers";
import type {
  AutomationExecutionCreate,
  AutomationExecutionResponse,
  AutomationWorkflowResponse,
} from "@/types/automations";

interface RunWorkflowSheetProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  organizationId: string;
  workflows: AutomationWorkflowResponse[];
  lockedWorkflow?: AutomationWorkflowResponse | null;
  canManage: boolean;
  onCreated: (execution: AutomationExecutionResponse) => void;
}

export function RunWorkflowSheet({
  open,
  onOpenChange,
  organizationId,
  workflows,
  lockedWorkflow = null,
  canManage,
  onCreated,
}: RunWorkflowSheetProps) {
  const activeWorkflows = React.useMemo(
    () => workflows.filter((w) => w.is_active),
    [workflows]
  );

  const [selectedWorkflowId, setSelectedWorkflowId] = React.useState("");
  const [triggerEventId, setTriggerEventId] = React.useState("");
  const [inputJson, setInputJson] = React.useState("{}");

  const [workflowError, setWorkflowError] = React.useState<string | null>(null);
  const [jsonError, setJsonError] = React.useState<string | null>(null);
  const [formError, setFormError] = React.useState<string | null>(null);
  const [submitting, setSubmitting] = React.useState(false);
  const [createdExecution, setCreatedExecution] =
    React.useState<AutomationExecutionResponse | null>(null);

  const wasOpenRef = React.useRef(false);
  const initializedKeyRef = React.useRef<string | null>(null);
  const orgIdRef = React.useRef(organizationId);
  const lockedWorkflowIdRef = React.useRef<string | null>(
    lockedWorkflow?.id ?? null
  );
  const canManageRef = React.useRef(canManage);
  const mutationSeqRef = React.useRef(0);

  React.useEffect(() => {
    orgIdRef.current = organizationId;
    lockedWorkflowIdRef.current = lockedWorkflow?.id ?? null;
    canManageRef.current = canManage;
  });

  React.useEffect(() => {
    return () => {
      mutationSeqRef.current += 1;
    };
  }, []);

  React.useEffect(() => {
    const key = open ? `${organizationId}:${lockedWorkflow?.id ?? "picker"}` : null;
    const justOpened = open && !wasOpenRef.current;
    const keyChanged = open && initializedKeyRef.current !== key;
    wasOpenRef.current = open;

    if (!open) {
      mutationSeqRef.current += 1;
      initializedKeyRef.current = null;
      setSubmitting(false);
      return;
    }

    if (!justOpened && !keyChanged) return;
    mutationSeqRef.current += 1;
    initializedKeyRef.current = key;

    setSelectedWorkflowId(
      lockedWorkflow?.id ?? activeWorkflows[0]?.id ?? ""
    );
    setTriggerEventId("");
    setInputJson("{}");
    setWorkflowError(null);
    setJsonError(null);
    setFormError(null);
    setSubmitting(false);
    setCreatedExecution(null);
  }, [open, organizationId, lockedWorkflow, activeWorkflows]);

  // Keep picker selection synced if active workflows finish loading after open
  // or if the previously selected workflow was deactivated/removed.
  React.useEffect(() => {
    if (!open || lockedWorkflow) return;
    if (activeWorkflows.length === 0) {
      if (selectedWorkflowId !== "") {
        setSelectedWorkflowId("");
      }
      return;
    }
    const stillValid = activeWorkflows.some((w) => w.id === selectedWorkflowId);
    if (!stillValid) {
      setSelectedWorkflowId(activeWorkflows[0].id);
      setTriggerEventId("");
      setWorkflowError(null);
    }
  }, [open, lockedWorkflow, activeWorkflows, selectedWorkflowId]);

  const selectedWorkflow = React.useMemo(() => {
    if (lockedWorkflow) return lockedWorkflow;
    return activeWorkflows.find((w) => w.id === selectedWorkflowId) ?? null;
  }, [lockedWorkflow, activeWorkflows, selectedWorkflowId]);

  const policy = selectedWorkflow
    ? getActionPolicyMeta(selectedWorkflow.workflow_config)
    : null;

  async function handleSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (!canManageRef.current || submitting) return;

    setWorkflowError(null);
    setJsonError(null);
    setFormError(null);

    if (!selectedWorkflow) {
      setWorkflowError("Choose an active workflow to run.");
      return;
    }

    if (!selectedWorkflow.is_active) {
      setWorkflowError("Inactive workflows cannot be executed. Activate it first.");
      return;
    }

    const parsedJson = parseJsonObjectInput(inputJson);
    if (!parsedJson.ok) {
      setJsonError(parsedJson.error);
      return;
    }

    const payload: AutomationExecutionCreate = {
      workflow_id: selectedWorkflow.id,
      input_data: parsedJson.data,
    };

    if (selectedWorkflow.trigger_type === "event") {
      const trimmedEventId = triggerEventId.trim();
      if (trimmedEventId) {
        payload.trigger_event_id = trimmedEventId;
      }
    }

    const reqOrgId = organizationId;
    const reqLockedId = lockedWorkflow?.id ?? null;
    const reqSeq = ++mutationSeqRef.current;

    const isStillCurrent = () =>
      mutationSeqRef.current === reqSeq &&
      orgIdRef.current === reqOrgId &&
      lockedWorkflowIdRef.current === reqLockedId;

    setSubmitting(true);
    try {
      const execution = await backendApi<AutomationExecutionResponse>(
        "/automations/executions",
        {
          method: "POST",
          organizationId: reqOrgId,
          body: payload,
        }
      );
      if (!isStillCurrent() || !canManageRef.current) return;
      setCreatedExecution(execution);
      onCreated(execution);
    } catch (err) {
      if (!isStillCurrent()) return;
      if (err instanceof ApiError) {
        setFormError(err.message);
      } else {
        setFormError("Unable to create execution request. Please try again.");
      }
    } finally {
      if (isStillCurrent()) {
        setSubmitting(false);
      }
    }
  }

  return (
    <Sheet
      open={open}
      onOpenChange={(next) => {
        if (!submitting) onOpenChange(next);
      }}
    >
      <SheetContent className="flex h-dvh w-full max-w-lg flex-col gap-0 overflow-y-auto bg-white p-0">
        <div className="border-b border-ivory-200 px-5 py-4 pr-16 sm:px-6">
          <SheetTitle className="font-sans text-base font-semibold text-navy-900">
            Run workflow
          </SheetTitle>
          <SheetDescription className="mt-1 text-xs leading-relaxed text-ink-muted">
            Submit an execution request for an active automation workflow.
          </SheetDescription>
        </div>

        {createdExecution ? (
          <div className="flex flex-1 flex-col justify-between px-5 py-6 sm:px-6">
            <div className="space-y-4">
              <div
                role="status"
                className="flex items-start gap-3 rounded-xl border border-status-sage/25 bg-status-sage-soft/75 p-4"
              >
                <CheckCircle2 className="mt-0.5 h-5 w-5 shrink-0 text-status-sage" />
                <div className="min-w-0 space-y-1">
                  <p className="text-sm font-semibold text-navy-900">
                    Execution request created
                  </p>
                  <p className="text-xs leading-relaxed text-ink-secondary">
                    Status:{" "}
                    <strong className="font-medium text-navy-900">
                      {EXECUTION_STATUS_LABELS[createdExecution.status]}
                    </strong>
                    .{" "}
                    {createdExecution.requires_approval
                      ? "Because this action is high risk, another owner, admin, or manager must approve it before it moves to pending."
                      : "This execution is queued in pending status."}
                  </p>
                </div>
              </div>

              <div className="flex items-start gap-2 rounded-lg border border-ivory-200 bg-ivory-50 p-3 text-xs leading-relaxed text-ink-secondary">
                <Info className="mt-0.5 h-4 w-4 shrink-0 text-navy-700" />
                <span>
                  Note: A background execution runner is not yet active on the server, so pending executions remain queued without automatic completion.
                </span>
              </div>
            </div>

            <div className="mt-6 flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
              <Button
                type="button"
                variant="outline"
                onClick={() => onOpenChange(false)}
                className="w-full sm:w-auto"
              >
                Close
              </Button>
              <Button asChild className="w-full sm:w-auto">
                <Link
                  href={`/app/automations/executions/${createdExecution.id}`}
                  onClick={() => onOpenChange(false)}
                >
                  Open execution details
                </Link>
              </Button>
            </div>
          </div>
        ) : (
          <form onSubmit={handleSubmit} noValidate className="flex flex-1 flex-col">
            <div className="flex-1 space-y-5 px-5 py-5 sm:px-6">
              {formError && (
                <div
                  role="alert"
                  className="flex items-start gap-2.5 rounded-lg border border-status-crimson/25 bg-status-crimson-soft p-3 text-xs text-status-crimson"
                >
                  <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
                  <span className="[overflow-wrap:anywhere]">{formError}</span>
                </div>
              )}

              {/* Workflow Picker */}
              <div className="space-y-1.5">
                <label
                  htmlFor="run-workflow-select"
                  className="block text-xs font-medium text-navy-900"
                >
                  Workflow <span className="text-status-crimson">*</span>
                </label>
                {lockedWorkflow ? (
                  <div className="rounded-lg border border-ivory-200 bg-ivory-50 px-3 py-2.5 text-sm font-medium text-navy-900">
                    {lockedWorkflow.name}
                  </div>
                ) : activeWorkflows.length > 0 ? (
                  <select
                    id="run-workflow-select"
                    value={selectedWorkflowId}
                    disabled={submitting || !canManage}
                    onChange={(e) => {
                      setSelectedWorkflowId(e.target.value);
                      setTriggerEventId("");
                      setWorkflowError(null);
                    }}
                    aria-invalid={Boolean(workflowError)}
                    aria-describedby={
                      workflowError ? "run-workflow-error" : undefined
                    }
                    className="h-10 w-full rounded-lg border border-ivory-300 bg-white px-3 text-sm text-navy-900 focus:border-navy-900 focus:outline-none disabled:opacity-60"
                  >
                    {activeWorkflows.map((wf) => (
                      <option key={wf.id} value={wf.id}>
                        {wf.name} ({wf.trigger_type})
                      </option>
                    ))}
                  </select>
                ) : (
                  <div className="rounded-lg border border-dashed border-ivory-300 bg-ivory-50 p-3 text-xs text-ink-muted">
                    No active workflows are available to run. Create or activate a workflow first.
                  </div>
                )}
                {workflowError && (
                  <p
                    id="run-workflow-error"
                    className="text-xs text-status-crimson"
                  >
                    {workflowError}
                  </p>
                )}
              </div>

              {selectedWorkflow && (
                <div className="rounded-xl border border-ivory-200 bg-ivory-50/70 p-3.5">
                  <p className="mb-1.5 text-[11px] font-medium uppercase tracking-wide text-ink-muted">
                    Action Policy
                  </p>
                  <ActionPolicySummary workflowConfig={selectedWorkflow.workflow_config} />
                  {!policy && (
                    <p className="mt-2 text-xs text-status-crimson">
                      This workflow has an unsupported action and will be rejected by the server until updated.
                    </p>
                  )}
                </div>
              )}

              {/* Trigger Event ID (only for event workflows) */}
              {selectedWorkflow?.trigger_type === "event" && (
                <div className="space-y-1.5">
                  <label
                    htmlFor="run-trigger-event-id"
                    className="block text-xs font-medium text-navy-900"
                  >
                    Trigger event ID{" "}
                    <span className="font-normal text-ink-muted">(optional)</span>
                  </label>
                  <input
                    id="run-trigger-event-id"
                    type="text"
                    maxLength={255}
                    value={triggerEventId}
                    disabled={submitting || !canManage}
                    onChange={(e) => setTriggerEventId(e.target.value)}
                    placeholder="e.g. lead:evt-001 (prevents duplicate runs)"
                    className="h-10 w-full rounded-lg border border-ivory-300 bg-white px-3 text-sm text-navy-900 placeholder:text-ink-muted focus:border-navy-900 focus:outline-none disabled:opacity-60"
                  />
                  <p className="text-[11px] text-ink-muted">
                    Each event ID can only be executed once per workflow.
                  </p>
                </div>
              )}

              {/* Input Data JSON */}
              <div className="space-y-1.5">
                <label
                  htmlFor="run-input-json"
                  className="block text-xs font-medium text-navy-900"
                >
                  Input data (JSON object)
                </label>
                <textarea
                  id="run-input-json"
                  rows={6}
                  value={inputJson}
                  disabled={submitting || !canManage}
                  onChange={(e) => {
                    setInputJson(e.target.value);
                    if (jsonError) setJsonError(null);
                  }}
                  spellCheck={false}
                  aria-invalid={Boolean(jsonError)}
                  aria-describedby={jsonError ? "run-input-json-error" : undefined}
                  className="w-full rounded-lg border border-ivory-300 bg-white px-3 py-2.5 font-mono text-xs text-navy-900 focus:border-navy-900 focus:outline-none disabled:opacity-60"
                />
                {jsonError && (
                  <p
                    id="run-input-json-error"
                    className="text-xs text-status-crimson"
                  >
                    {jsonError}
                  </p>
                )}
                <p className="text-[11px] text-ink-muted">
                  Leave as <code className="rounded bg-ivory-100 px-1 py-0.5">{`{}`}</code> if no input payload is needed.
                </p>
              </div>
            </div>

            <div className="sticky bottom-0 flex flex-col-reverse gap-2 border-t border-ivory-200 bg-white px-5 py-4 sm:flex-row sm:justify-end sm:px-6">
              <Button
                type="button"
                variant="outline"
                disabled={submitting}
                onClick={() => onOpenChange(false)}
                className="w-full sm:w-auto"
              >
                Cancel
              </Button>
              <Button
                type="submit"
                disabled={
                  submitting || !canManage || !selectedWorkflow || !policy
                }
                className="w-full sm:w-auto"
              >
                {submitting ? (
                  <>
                    <Loader2 className="h-4 w-4 animate-spin" />
                    Submitting...
                  </>
                ) : (
                  "Submit execution"
                )}
              </Button>
            </div>
          </form>
        )}
      </SheetContent>
    </Sheet>
  );
}
