"use client";

import * as React from "react";
import { AlertCircle, Info, Loader2, ShieldAlert } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetTitle,
} from "@/components/ui/sheet";
import { ApiError, backendApi } from "@/lib/api-client";
import {
  AUTOMATION_ACTION_LIST,
  BUSINESS_EVENT_OPTIONS,
  COMMON_TIMEZONES,
  CUSTOM_TIMEZONE_OPTION,
  FREQUENCY_OPTIONS,
  SUPPORTED_AUTOMATION_ACTIONS,
  TRIGGER_TYPE_LABELS,
  WEEKDAY_OPTIONS,
  formatTriggerSummary,
  getActionNameFromConfig,
  isSupportedAction,
  validateAndBuildScheduleConfig,
} from "@/lib/automation-helpers";
import {
  AUTOMATION_TRIGGER_TYPES,
  type AutomationActionName,
  type AutomationTriggerType,
  type AutomationWorkflowCreate,
  type AutomationWorkflowResponse,
  type AutomationWorkflowUpdate,
  type BusinessEventType,
  type ScheduledFrequency,
  type Weekday,
} from "@/types/automations";

const UNSUPPORTED_ACTION_SENTINEL = "__unsupported__";

interface WorkflowFormSheetProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  organizationId: string;
  workflow: AutomationWorkflowResponse | null;
  canManage: boolean;
  onSaved: (workflow: AutomationWorkflowResponse, mode: "create" | "edit") => void;
}

interface FieldErrors {
  name?: string;
  event?: string;
  timezone?: string;
  minute?: string;
  time?: string;
  weekday?: string;
  action?: string;
}

function isKnownTimezone(tz: string): boolean {
  return (COMMON_TIMEZONES as readonly string[]).includes(tz);
}

export function WorkflowFormSheet({
  open,
  onOpenChange,
  organizationId,
  workflow,
  canManage,
  onSaved,
}: WorkflowFormSheetProps) {
  const isEdit = workflow !== null;

  const [name, setName] = React.useState("");
  const [description, setDescription] = React.useState("");
  const [triggerType, setTriggerType] =
    React.useState<AutomationTriggerType>("manual");
  const [eventType, setEventType] =
    React.useState<BusinessEventType>("lead.created");
  const [frequency, setFrequency] =
    React.useState<ScheduledFrequency>("daily");
  const [timezoneSelect, setTimezoneSelect] =
    React.useState<string>("Asia/Kolkata");
  const [customTimezone, setCustomTimezone] = React.useState("");
  const [minute, setMinute] = React.useState("0");
  const [time, setTime] = React.useState("09:00");
  const [weekday, setWeekday] = React.useState<Weekday>("monday");
  const [action, setAction] = React.useState<string>("read_business_data");
  const [legacyActionName, setLegacyActionName] = React.useState<string | null>(
    null
  );

  const [fieldErrors, setFieldErrors] = React.useState<FieldErrors>({});
  const [formError, setFormError] = React.useState<string | null>(null);
  const [submitting, setSubmitting] = React.useState(false);

  const wasOpenRef = React.useRef(false);
  const initializedKeyRef = React.useRef<string | null>(null);
  const workflowRef = React.useRef<AutomationWorkflowResponse | null>(workflow);
  const orgIdRef = React.useRef(organizationId);
  const canManageRef = React.useRef(canManage);
  const mutationSeqRef = React.useRef(0);

  workflowRef.current = workflow;
  orgIdRef.current = organizationId;
  canManageRef.current = canManage;

  React.useEffect(() => {
    return () => {
      mutationSeqRef.current += 1;
    };
  }, []);

  React.useEffect(() => {
    const key = open ? `${organizationId}:${workflow?.id ?? "new"}` : null;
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

    const current = workflowRef.current;
    setFieldErrors({});
    setFormError(null);
    setSubmitting(false);

    if (!current) {
      setName("");
      setDescription("");
      setTriggerType("manual");
      setEventType("lead.created");
      setFrequency("daily");
      setTimezoneSelect("Asia/Kolkata");
      setCustomTimezone("");
      setMinute("0");
      setTime("09:00");
      setWeekday("monday");
      setAction("read_business_data");
      setLegacyActionName(null);
      return;
    }

    setName(current.name);
    setDescription(current.description ?? "");
    setTriggerType(current.trigger_type);

    const tc =
      current.trigger_config && typeof current.trigger_config === "object"
        ? current.trigger_config
        : {};

    const rawEvent = typeof tc.event === "string" ? tc.event : "";
    if (BUSINESS_EVENT_OPTIONS.some((opt) => opt.value === rawEvent)) {
      setEventType(rawEvent as BusinessEventType);
    } else {
      setEventType("lead.created");
    }

    const rawFreq = typeof tc.frequency === "string" ? tc.frequency : "";
    if (FREQUENCY_OPTIONS.some((opt) => opt.value === rawFreq)) {
      setFrequency(rawFreq as ScheduledFrequency);
    } else {
      setFrequency("daily");
    }

    const rawTz =
      typeof tc.timezone === "string" && tc.timezone.trim()
        ? tc.timezone.trim()
        : "Asia/Kolkata";
    if (isKnownTimezone(rawTz)) {
      setTimezoneSelect(rawTz);
      setCustomTimezone("");
    } else {
      setTimezoneSelect(CUSTOM_TIMEZONE_OPTION);
      setCustomTimezone(rawTz);
    }

    setMinute(
      typeof tc.minute === "number" && Number.isInteger(tc.minute)
        ? String(tc.minute)
        : "0"
    );
    setTime(typeof tc.time === "string" ? tc.time : "09:00");

    const rawWeekday = typeof tc.weekday === "string" ? tc.weekday : "";
    if (WEEKDAY_OPTIONS.some((opt) => opt.value === rawWeekday)) {
      setWeekday(rawWeekday as Weekday);
    } else {
      setWeekday("monday");
    }

    const rawAction = getActionNameFromConfig(current.workflow_config);
    if (rawAction && isSupportedAction(rawAction)) {
      setAction(rawAction);
      setLegacyActionName(null);
    } else {
      setAction(UNSUPPORTED_ACTION_SENTINEL);
      setLegacyActionName(rawAction ?? "unconfigured");
    }
  }, [open, organizationId, workflow?.id]);

  const effectiveTimezone =
    timezoneSelect === CUSTOM_TIMEZONE_OPTION ? customTimezone : timezoneSelect;

  const schedulePreviewText = React.useMemo(() => {
    if (triggerType !== "scheduled") return null;
    const result = validateAndBuildScheduleConfig({
      frequency,
      timezone: effectiveTimezone,
      minute,
      time,
      weekday,
    });
    if (!result.ok) return null;
    return formatTriggerSummary("scheduled", result.config);
  }, [triggerType, frequency, effectiveTimezone, minute, time, weekday]);

  const selectedPolicy = isSupportedAction(action)
    ? SUPPORTED_AUTOMATION_ACTIONS[action as AutomationActionName]
    : null;

  async function handleSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (!canManageRef.current || submitting) return;

    const nextErrors: FieldErrors = {};
    const trimmedName = name.trim();
    if (trimmedName.length < 2) {
      nextErrors.name = "Workflow name must contain at least 2 characters.";
    } else if (trimmedName.length > 150) {
      nextErrors.name = "Workflow name cannot exceed 150 characters.";
    }

    let triggerConfig: Record<string, unknown> = {};
    if (triggerType === "manual") {
      if (
        isEdit &&
        workflow?.trigger_type === "manual" &&
        workflow.trigger_config &&
        typeof workflow.trigger_config === "object"
      ) {
        triggerConfig = { ...workflow.trigger_config };
      }
    } else if (triggerType === "event") {
      if (!BUSINESS_EVENT_OPTIONS.some((opt) => opt.value === eventType)) {
        nextErrors.event = "Select a supported business event.";
      } else {
        triggerConfig = { event: eventType };
      }
    } else if (triggerType === "scheduled") {
      const scheduleResult = validateAndBuildScheduleConfig({
        frequency,
        timezone: effectiveTimezone,
        minute,
        time,
        weekday,
      });
      if (!scheduleResult.ok) {
        if (scheduleResult.field === "timezone") {
          nextErrors.timezone = scheduleResult.error;
        } else if (scheduleResult.field === "minute") {
          nextErrors.minute = scheduleResult.error;
        } else if (scheduleResult.field === "time") {
          nextErrors.time = scheduleResult.error;
        } else if (scheduleResult.field === "weekday") {
          nextErrors.weekday = scheduleResult.error;
        }
      } else {
        triggerConfig = scheduleResult.config;
      }
    }

    if (!isSupportedAction(action)) {
      nextErrors.action = "Choose a supported workflow action.";
    }

    setFieldErrors(nextErrors);
    setFormError(null);

    if (Object.keys(nextErrors).length > 0) return;

    const existingConfig =
      workflow && workflow.workflow_config && typeof workflow.workflow_config === "object"
        ? workflow.workflow_config
        : {};
    const workflowConfig: Record<string, unknown> = {
      ...existingConfig,
      action,
    };

    const normalizedDescription = description.trim() ? description.trim() : null;
    const reqOrgId = organizationId;
    const reqWorkflowId = workflow?.id ?? null;
    const reqSeq = ++mutationSeqRef.current;

    const isStillCurrent = () =>
      mutationSeqRef.current === reqSeq &&
      orgIdRef.current === reqOrgId &&
      (workflowRef.current?.id ?? null) === reqWorkflowId;

    setSubmitting(true);
    try {
      if (isEdit && workflow) {
        // Always send trigger_type and trigger_config together so the backend
        // never validates an old trigger_config against a new trigger_type.
        const payload: AutomationWorkflowUpdate = {
          name: trimmedName,
          description: normalizedDescription,
          trigger_type: triggerType,
          trigger_config: triggerConfig,
          workflow_config: workflowConfig,
        };
        const saved = await backendApi<AutomationWorkflowResponse>(
          `/automations/${workflow.id}`,
          {
            method: "PATCH",
            organizationId: reqOrgId,
            body: payload,
          }
        );
        if (!isStillCurrent() || !canManageRef.current) return;
        onSaved(saved, "edit");
        onOpenChange(false);
      } else {
        const payload: AutomationWorkflowCreate = {
          name: trimmedName,
          description: normalizedDescription,
          trigger_type: triggerType,
          trigger_config: triggerConfig,
          workflow_config: workflowConfig,
        };
        const saved = await backendApi<AutomationWorkflowResponse>(
          "/automations",
          {
            method: "POST",
            organizationId: reqOrgId,
            body: payload,
          }
        );
        if (!isStillCurrent() || !canManageRef.current) return;
        onSaved(saved, "create");
        onOpenChange(false);
      }
    } catch (err) {
      if (!isStillCurrent()) return;
      if (err instanceof ApiError) {
        setFormError(err.message);
      } else {
        setFormError("Could not save workflow. Please try again.");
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
            {isEdit ? "Edit workflow" : "New automation workflow"}
          </SheetTitle>
          <SheetDescription className="mt-1 text-xs leading-relaxed text-ink-muted">
            {isEdit
              ? "Update workflow details, trigger schedule, and action policy."
              : "Configure how and when this workflow is triggered and which supported action it requests."}
          </SheetDescription>
        </div>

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

            {/* Name */}
            <div className="space-y-1.5">
              <label
                htmlFor="workflow-name"
                className="block text-xs font-medium text-navy-900"
              >
                Workflow name <span className="text-status-crimson">*</span>
              </label>
              <input
                id="workflow-name"
                type="text"
                maxLength={150}
                value={name}
                disabled={submitting || !canManage}
                onChange={(e) => {
                  setName(e.target.value);
                  if (fieldErrors.name) {
                    setFieldErrors((prev) => ({ ...prev, name: undefined }));
                  }
                }}
                placeholder="e.g. Daily invoice summary check"
                aria-invalid={Boolean(fieldErrors.name)}
                aria-describedby={
                  fieldErrors.name ? "workflow-name-error" : undefined
                }
                className="h-10 w-full rounded-lg border border-ivory-300 bg-white px-3 text-sm text-navy-900 placeholder:text-ink-muted focus:border-navy-900 focus:outline-none disabled:opacity-60"
              />
              {fieldErrors.name && (
                <p
                  id="workflow-name-error"
                  className="text-xs text-status-crimson"
                >
                  {fieldErrors.name}
                </p>
              )}
            </div>

            {/* Description */}
            <div className="space-y-1.5">
              <label
                htmlFor="workflow-description"
                className="block text-xs font-medium text-navy-900"
              >
                Description
              </label>
              <textarea
                id="workflow-description"
                rows={2}
                value={description}
                disabled={submitting || !canManage}
                onChange={(e) => setDescription(e.target.value)}
                placeholder="Optional note explaining what this workflow is used for"
                className="w-full rounded-lg border border-ivory-300 bg-white px-3 py-2 text-sm text-navy-900 placeholder:text-ink-muted focus:border-navy-900 focus:outline-none disabled:opacity-60"
              />
            </div>

            {/* Trigger Type */}
            <div className="space-y-3 rounded-xl border border-ivory-200 bg-ivory-50/70 p-4">
              <div className="space-y-1.5">
                <label
                  htmlFor="workflow-trigger-type"
                  className="block text-xs font-medium text-navy-900"
                >
                  Trigger type
                </label>
                <select
                  id="workflow-trigger-type"
                  value={triggerType}
                  disabled={submitting || !canManage}
                  onChange={(e) => {
                    setTriggerType(e.target.value as AutomationTriggerType);
                    setFieldErrors((prev) => ({
                      ...prev,
                      event: undefined,
                      timezone: undefined,
                      minute: undefined,
                      time: undefined,
                      weekday: undefined,
                    }));
                  }}
                  className="h-10 w-full rounded-lg border border-ivory-300 bg-white px-3 text-sm text-navy-900 focus:border-navy-900 focus:outline-none disabled:opacity-60"
                >
                  {AUTOMATION_TRIGGER_TYPES.map((type) => (
                    <option key={type} value={type}>
                      {TRIGGER_TYPE_LABELS[type]}
                    </option>
                  ))}
                </select>
              </div>

              {triggerType === "manual" && (
                <p className="text-xs text-ink-secondary">
                  Runs only when a workspace owner, admin, or manager clicks Run Workflow.
                </p>
              )}

              {triggerType === "event" && (
                <div className="space-y-3">
                  <div className="space-y-1.5">
                    <label
                      htmlFor="workflow-event-type"
                      className="block text-xs font-medium text-navy-900"
                    >
                      Business event <span className="text-status-crimson">*</span>
                    </label>
                    <select
                      id="workflow-event-type"
                      value={eventType}
                      disabled={submitting || !canManage}
                      onChange={(e) => {
                        setEventType(e.target.value as BusinessEventType);
                        if (fieldErrors.event) {
                          setFieldErrors((prev) => ({ ...prev, event: undefined }));
                        }
                      }}
                      aria-invalid={Boolean(fieldErrors.event)}
                      aria-describedby={
                        fieldErrors.event ? "workflow-event-error" : undefined
                      }
                      className="h-10 w-full rounded-lg border border-ivory-300 bg-white px-3 text-sm text-navy-900 focus:border-navy-900 focus:outline-none disabled:opacity-60"
                    >
                      {BUSINESS_EVENT_OPTIONS.map((opt) => (
                        <option key={opt.value} value={opt.value}>
                          {opt.label} ({opt.value})
                        </option>
                      ))}
                    </select>
                    {fieldErrors.event && (
                      <p
                        id="workflow-event-error"
                        className="text-xs text-status-crimson"
                      >
                        {fieldErrors.event}
                      </p>
                    )}
                  </div>
                  <div className="flex items-start gap-2 rounded-lg border border-ivory-300 bg-white p-2.5 text-[11px] leading-relaxed text-ink-secondary">
                    <Info className="mt-0.5 h-3.5 w-3.5 shrink-0 text-navy-700" />
                    <span>
                      Automatic event dispatch from CRM, Projects, and Finance is not yet wired in the backend. You can still test this workflow manually with an event ID.
                    </span>
                  </div>
                </div>
              )}

              {triggerType === "scheduled" && (
                <div className="space-y-3">
                  <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                    <div className="space-y-1.5">
                      <label
                        htmlFor="workflow-frequency"
                        className="block text-xs font-medium text-navy-900"
                      >
                        Frequency
                      </label>
                      <select
                        id="workflow-frequency"
                        value={frequency}
                        disabled={submitting || !canManage}
                        onChange={(e) => {
                          setFrequency(e.target.value as ScheduledFrequency);
                          setFieldErrors((prev) => ({
                            ...prev,
                            minute: undefined,
                            time: undefined,
                            weekday: undefined,
                          }));
                        }}
                        className="h-10 w-full rounded-lg border border-ivory-300 bg-white px-3 text-sm text-navy-900 focus:border-navy-900 focus:outline-none disabled:opacity-60"
                      >
                        {FREQUENCY_OPTIONS.map((opt) => (
                          <option key={opt.value} value={opt.value}>
                            {opt.label}
                          </option>
                        ))}
                      </select>
                    </div>

                    <div className="space-y-1.5">
                      <label
                        htmlFor="workflow-timezone-select"
                        className="block text-xs font-medium text-navy-900"
                      >
                        Timezone
                      </label>
                      <select
                        id="workflow-timezone-select"
                        value={timezoneSelect}
                        disabled={submitting || !canManage}
                        onChange={(e) => {
                          setTimezoneSelect(e.target.value);
                          if (fieldErrors.timezone) {
                            setFieldErrors((prev) => ({
                              ...prev,
                              timezone: undefined,
                            }));
                          }
                        }}
                        className="h-10 w-full rounded-lg border border-ivory-300 bg-white px-3 text-sm text-navy-900 focus:border-navy-900 focus:outline-none disabled:opacity-60"
                      >
                        {COMMON_TIMEZONES.map((tz) => (
                          <option key={tz} value={tz}>
                            {tz}
                          </option>
                        ))}
                        <option value={CUSTOM_TIMEZONE_OPTION}>
                          Custom IANA timezone...
                        </option>
                      </select>
                    </div>
                  </div>

                  {timezoneSelect === CUSTOM_TIMEZONE_OPTION && (
                    <div className="space-y-1.5">
                      <label
                        htmlFor="workflow-timezone-custom"
                        className="block text-xs font-medium text-navy-900"
                      >
                        Custom IANA timezone <span className="text-status-crimson">*</span>
                      </label>
                      <input
                        id="workflow-timezone-custom"
                        type="text"
                        value={customTimezone}
                        disabled={submitting || !canManage}
                        onChange={(e) => {
                          setCustomTimezone(e.target.value);
                          if (fieldErrors.timezone) {
                            setFieldErrors((prev) => ({
                              ...prev,
                              timezone: undefined,
                            }));
                          }
                        }}
                        placeholder="e.g. Asia/Tokyo"
                        aria-invalid={Boolean(fieldErrors.timezone)}
                        aria-describedby={
                          fieldErrors.timezone ? "workflow-timezone-error" : undefined
                        }
                        className="h-10 w-full rounded-lg border border-ivory-300 bg-white px-3 text-sm text-navy-900 placeholder:text-ink-muted focus:border-navy-900 focus:outline-none disabled:opacity-60"
                      />
                    </div>
                  )}

                  {fieldErrors.timezone && (
                    <p
                      id="workflow-timezone-error"
                      className="text-xs text-status-crimson"
                    >
                      {fieldErrors.timezone}
                    </p>
                  )}

                  {frequency === "hourly" && (
                    <div className="space-y-1.5">
                      <label
                        htmlFor="workflow-minute"
                        className="block text-xs font-medium text-navy-900"
                      >
                        Minute past the hour (0–59)
                      </label>
                      <input
                        id="workflow-minute"
                        type="number"
                        min={0}
                        max={59}
                        step={1}
                        value={minute}
                        disabled={submitting || !canManage}
                        onChange={(e) => {
                          setMinute(e.target.value);
                          if (fieldErrors.minute) {
                            setFieldErrors((prev) => ({
                              ...prev,
                              minute: undefined,
                            }));
                          }
                        }}
                        aria-invalid={Boolean(fieldErrors.minute)}
                        aria-describedby={
                          fieldErrors.minute ? "workflow-minute-error" : undefined
                        }
                        className="h-10 w-full rounded-lg border border-ivory-300 bg-white px-3 text-sm tabular-nums text-navy-900 focus:border-navy-900 focus:outline-none disabled:opacity-60 sm:max-w-[160px]"
                      />
                      {fieldErrors.minute && (
                        <p
                          id="workflow-minute-error"
                          className="text-xs text-status-crimson"
                        >
                          {fieldErrors.minute}
                        </p>
                      )}
                    </div>
                  )}

                  {(frequency === "daily" || frequency === "weekly") && (
                    <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                      {frequency === "weekly" && (
                        <div className="space-y-1.5">
                          <label
                            htmlFor="workflow-weekday"
                            className="block text-xs font-medium text-navy-900"
                          >
                            Day of week
                          </label>
                          <select
                            id="workflow-weekday"
                            value={weekday}
                            disabled={submitting || !canManage}
                            onChange={(e) => {
                              setWeekday(e.target.value as Weekday);
                              if (fieldErrors.weekday) {
                                setFieldErrors((prev) => ({
                                  ...prev,
                                  weekday: undefined,
                                }));
                              }
                            }}
                            aria-invalid={Boolean(fieldErrors.weekday)}
                            aria-describedby={
                              fieldErrors.weekday
                                ? "workflow-weekday-error"
                                : undefined
                            }
                            className="h-10 w-full rounded-lg border border-ivory-300 bg-white px-3 text-sm text-navy-900 focus:border-navy-900 focus:outline-none disabled:opacity-60"
                          >
                            {WEEKDAY_OPTIONS.map((opt) => (
                              <option key={opt.value} value={opt.value}>
                                {opt.label}
                              </option>
                            ))}
                          </select>
                          {fieldErrors.weekday && (
                            <p
                              id="workflow-weekday-error"
                              className="text-xs text-status-crimson"
                            >
                              {fieldErrors.weekday}
                            </p>
                          )}
                        </div>
                      )}

                      <div className="space-y-1.5">
                        <label
                          htmlFor="workflow-time"
                          className="block text-xs font-medium text-navy-900"
                        >
                          Time (24-hour)
                        </label>
                        <input
                          id="workflow-time"
                          type="time"
                          value={time}
                          disabled={submitting || !canManage}
                          onChange={(e) => {
                            setTime(e.target.value);
                            if (fieldErrors.time) {
                              setFieldErrors((prev) => ({
                                ...prev,
                                time: undefined,
                              }));
                            }
                          }}
                          aria-invalid={Boolean(fieldErrors.time)}
                          aria-describedby={
                            fieldErrors.time ? "workflow-time-error" : undefined
                          }
                          className="h-10 w-full rounded-lg border border-ivory-300 bg-white px-3 text-sm tabular-nums text-navy-900 focus:border-navy-900 focus:outline-none disabled:opacity-60"
                        />
                        {fieldErrors.time && (
                          <p
                            id="workflow-time-error"
                            className="text-xs text-status-crimson"
                          >
                            {fieldErrors.time}
                          </p>
                        )}
                      </div>
                    </div>
                  )}

                  {schedulePreviewText && (
                    <p className="rounded-lg border border-ivory-200 bg-white px-3 py-2 text-xs font-medium text-navy-900">
                      Schedule preview: {schedulePreviewText}
                    </p>
                  )}

                  <div className="flex items-start gap-2 rounded-lg border border-accent-orange-border bg-accent-orange-soft/60 p-2.5 text-[11px] leading-relaxed text-ink-secondary">
                    <ShieldAlert className="mt-0.5 h-3.5 w-3.5 shrink-0 text-accent-orange" />
                    <span>
                      The scheduler checks every 60 seconds in UTC, but automatic persistence currently requires a backend commit fix. Schedules are saved and validated now.
                    </span>
                  </div>
                </div>
              )}
            </div>

            {/* Supported Action */}
            <div className="space-y-2">
              <label
                htmlFor="workflow-action"
                className="block text-xs font-medium text-navy-900"
              >
                Workflow action <span className="text-status-crimson">*</span>
              </label>
              <select
                id="workflow-action"
                value={action}
                disabled={submitting || !canManage}
                onChange={(e) => {
                  setAction(e.target.value);
                  if (fieldErrors.action) {
                    setFieldErrors((prev) => ({ ...prev, action: undefined }));
                  }
                }}
                aria-invalid={Boolean(fieldErrors.action)}
                aria-describedby={
                  fieldErrors.action ? "workflow-action-error" : undefined
                }
                className="h-10 w-full rounded-lg border border-ivory-300 bg-white px-3 text-sm text-navy-900 focus:border-navy-900 focus:outline-none disabled:opacity-60"
              >
                {legacyActionName && (
                  <option value={UNSUPPORTED_ACTION_SENTINEL}>
                    Unsupported: {legacyActionName}
                  </option>
                )}
                {AUTOMATION_ACTION_LIST.map((item) => (
                  <option key={item.value} value={item.value}>
                    {item.label} ({item.value})
                  </option>
                ))}
              </select>

              {fieldErrors.action && (
                <p
                  id="workflow-action-error"
                  className="text-xs text-status-crimson"
                >
                  {fieldErrors.action}
                </p>
              )}

              {selectedPolicy ? (
                <div
                  className={
                    selectedPolicy.requiresApproval
                      ? "rounded-lg border border-accent-orange-border bg-accent-orange-soft/60 p-3 text-xs text-ink-secondary"
                      : "rounded-lg border border-status-sage/25 bg-status-sage-soft/60 p-3 text-xs text-ink-secondary"
                  }
                >
                  <p className="font-medium text-navy-900">
                    Policy: {selectedPolicy.riskLevel === "high" ? "High risk" : "Low risk"}{" "}
                    ·{" "}
                    {selectedPolicy.requiresApproval
                      ? "Approval required"
                      : "No approval required"}
                  </p>
                  <p className="mt-0.5 leading-relaxed">
                    {selectedPolicy.description}
                  </p>
                </div>
              ) : (
                <p className="text-xs text-status-amber">
                  Select one of the two supported backend actions before saving.
                </p>
              )}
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
              disabled={submitting || !canManage}
              className="w-full sm:w-auto"
            >
              {submitting ? (
                <>
                  <Loader2 className="h-4 w-4 animate-spin" />
                  Saving...
                </>
              ) : isEdit ? (
                "Save changes"
              ) : (
                "Create workflow"
              )}
            </Button>
          </div>
        </form>
      </SheetContent>
    </Sheet>
  );
}
