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
  RISK_LEVEL_LABELS,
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
  NOTIFICATION_RECIPIENT_TYPES,
  type AutomationActionName,
  type AutomationTriggerType,
  type AutomationWorkflowCreate,
  type AutomationWorkflowResponse,
  type AutomationWorkflowUpdate,
  type BusinessEventType,
  type NotificationRecipientType,
  type QualifyLeadAiActionConfig,
  type ScheduledFrequency,
  type SendNotificationActionConfig,
  type Weekday,
} from "@/types/automations";
import type { TeamMemberListResponse, TeamMemberResponse } from "@/types/api";
import type { LeadListResponse, LeadResponse } from "@/types/crm";
import {
  formatQualifyLeadOption,
  hasStructuredQualificationContext,
  parseQualifyLeadConfigFromWorkflow,
  validateAndBuildQualifyLeadConfig,
} from "@/lib/qualify-lead-config";
import {
  NOTIFICATION_MESSAGE_MAX,
  NOTIFICATION_SUBJECT_MAX,
  createEmptyNotificationDraft,
  formatNotificationMemberOption,
  getEligibleNotificationMembers,
  parseNotificationConfigFromWorkflow,
  switchNotificationRecipientType,
  validateAndBuildNotificationConfig,
  type NotificationDraft,
} from "@/lib/notification-config";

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
  leadId?: string;
  recipientType?: string;
  memberId?: string;
  subject?: string;
  message?: string;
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
  const [notificationDraft, setNotificationDraft] =
    React.useState<NotificationDraft>(createEmptyNotificationDraft);
  const [notificationConfigWarning, setNotificationConfigWarning] =
    React.useState<string | null>(null);

  const [members, setMembers] = React.useState<TeamMemberResponse[]>([]);
  const [membersOrgId, setMembersOrgId] = React.useState<string | null>(null);
  const [membersLoading, setMembersLoading] = React.useState(false);
  const [membersError, setMembersError] = React.useState<string | null>(null);
  const [membersReloadKey, setMembersReloadKey] = React.useState(0);

  const [qualifyLeadId, setQualifyLeadId] = React.useState("");
  const [qualifyLeadWarning, setQualifyLeadWarning] = React.useState<
    string | null
  >(null);
  const [leads, setLeads] = React.useState<LeadResponse[]>([]);
  const [leadsOrgId, setLeadsOrgId] = React.useState<string | null>(null);
  const [leadsLoading, setLeadsLoading] = React.useState(false);
  const [leadsError, setLeadsError] = React.useState<string | null>(null);
  const [leadsReloadKey, setLeadsReloadKey] = React.useState(0);

  const [fieldErrors, setFieldErrors] = React.useState<FieldErrors>({});
  const [formError, setFormError] = React.useState<string | null>(null);
  const [submitting, setSubmitting] = React.useState(false);

  const wasOpenRef = React.useRef(false);
  const initializedKeyRef = React.useRef<string | null>(null);
  const workflowRef = React.useRef<AutomationWorkflowResponse | null>(workflow);
  const orgIdRef = React.useRef(organizationId);
  const canManageRef = React.useRef(canManage);
  const mutationSeqRef = React.useRef(0);
  const membersReqSeqRef = React.useRef(0);
  const leadsReqSeqRef = React.useRef(0);

  React.useEffect(() => {
    workflowRef.current = workflow;
    orgIdRef.current = organizationId;
    canManageRef.current = canManage;
  });

  React.useEffect(() => {
    return () => {
      mutationSeqRef.current += 1;
      membersReqSeqRef.current += 1;
      leadsReqSeqRef.current += 1;
    };
  }, []);

  React.useEffect(() => {
    if (!open) {
      membersReqSeqRef.current += 1;
      leadsReqSeqRef.current += 1;
      setMembersLoading(false);
      setLeadsLoading(false);
      return;
    }

    // Clear stale member/lead data immediately whenever organization changes.
    if (membersOrgId !== null && membersOrgId !== organizationId) {
      setMembers([]);
      setMembersOrgId(null);
      setMembersError(null);
    }
    if (leadsOrgId !== null && leadsOrgId !== organizationId) {
      setLeads([]);
      setLeadsOrgId(null);
      setLeadsError(null);
    }
  }, [open, organizationId, membersOrgId, leadsOrgId]);

  const shouldLoadLeads = open && action === "qualify_lead_ai";

  React.useEffect(() => {
    if (!shouldLoadLeads || !organizationId) return;

    const controller = new AbortController();
    const reqOrgId = organizationId;
    const reqSeq = ++leadsReqSeqRef.current;

    setLeadsLoading(true);
    setLeadsError(null);

    backendApi<LeadListResponse>("/leads?limit=100", {
      organizationId: reqOrgId,
      signal: controller.signal,
    })
      .then((res) => {
        if (
          controller.signal.aborted ||
          leadsReqSeqRef.current !== reqSeq ||
          orgIdRef.current !== reqOrgId
        ) {
          return;
        }
        setLeads(Array.isArray(res?.items) ? res.items : []);
        setLeadsOrgId(reqOrgId);
      })
      .catch((err) => {
        if (err instanceof DOMException && err.name === "AbortError") return;
        if (
          controller.signal.aborted ||
          leadsReqSeqRef.current !== reqSeq ||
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
          leadsReqSeqRef.current === reqSeq &&
          orgIdRef.current === reqOrgId
        ) {
          setLeadsLoading(false);
        }
      });

    return () => {
      controller.abort();
    };
  }, [shouldLoadLeads, organizationId, leadsReloadKey]);

  const shouldLoadMembers =
    open &&
    action === "send_notification" &&
    notificationDraft.recipientType === "member";

  React.useEffect(() => {
    if (!shouldLoadMembers) return;
    if (!organizationId) return;

    const controller = new AbortController();
    const reqOrgId = organizationId;
    const reqSeq = ++membersReqSeqRef.current;

    setMembersLoading(true);
    setMembersError(null);

    backendApi<TeamMemberListResponse>(`/organizations/${reqOrgId}/members`, {
      organizationId: reqOrgId,
      signal: controller.signal,
    })
      .then((res) => {
        if (
          controller.signal.aborted ||
          membersReqSeqRef.current !== reqSeq ||
          orgIdRef.current !== reqOrgId
        ) {
          return;
        }
        setMembers(Array.isArray(res?.members) ? res.members : []);
        setMembersOrgId(reqOrgId);
      })
      .catch((err) => {
        if (
          controller.signal.aborted ||
          membersReqSeqRef.current !== reqSeq ||
          orgIdRef.current !== reqOrgId
        ) {
          return;
        }
        setMembers([]);
        setMembersOrgId(reqOrgId);
        setMembersError(
          err instanceof ApiError
            ? err.message
            : "Could not load organization members."
        );
      })
      .finally(() => {
        if (
          !controller.signal.aborted &&
          membersReqSeqRef.current === reqSeq &&
          orgIdRef.current === reqOrgId
        ) {
          setMembersLoading(false);
        }
      });

    return () => {
      controller.abort();
    };
  }, [shouldLoadMembers, organizationId, membersReloadKey]);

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
      setNotificationDraft(createEmptyNotificationDraft());
      setNotificationConfigWarning(null);
      setQualifyLeadId("");
      setQualifyLeadWarning(null);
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
      if (rawAction === "send_notification") {
        const parsed = parseNotificationConfigFromWorkflow(
          current.workflow_config
        );
        setNotificationDraft(parsed.draft);
        setNotificationConfigWarning(parsed.warning);
        setQualifyLeadId("");
        setQualifyLeadWarning(null);
      } else if (rawAction === "qualify_lead_ai") {
        const parsed = parseQualifyLeadConfigFromWorkflow(
          current.workflow_config
        );
        setQualifyLeadId(parsed.leadId);
        setQualifyLeadWarning(parsed.warning);
        setNotificationDraft(createEmptyNotificationDraft());
        setNotificationConfigWarning(null);
      } else {
        setNotificationDraft(createEmptyNotificationDraft());
        setNotificationConfigWarning(null);
        setQualifyLeadId("");
        setQualifyLeadWarning(null);
      }
    } else {
      setAction(UNSUPPORTED_ACTION_SENTINEL);
      setLegacyActionName(rawAction ?? "unconfigured");
      setNotificationDraft(createEmptyNotificationDraft());
      setNotificationConfigWarning(null);
      setQualifyLeadId("");
      setQualifyLeadWarning(null);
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

  const eligibleMembers = React.useMemo(
    () =>
      membersOrgId === organizationId
        ? getEligibleNotificationMembers(members)
        : [],
    [members, membersOrgId, organizationId]
  );

  const availableLeads = React.useMemo(
    () => (leadsOrgId === organizationId ? leads : []),
    [leads, leadsOrgId, organizationId]
  );

  const selectedQualifyLead = React.useMemo(
    () => availableLeads.find((lead) => lead.id === qualifyLeadId) ?? null,
    [availableLeads, qualifyLeadId]
  );

  const selectedLeadUnavailable =
    action === "qualify_lead_ai" &&
    Boolean(qualifyLeadId) &&
    !leadsLoading &&
    !leadsError &&
    leadsOrgId === organizationId &&
    !availableLeads.some((lead) => lead.id === qualifyLeadId);

  const selectedLeadLacksStructuredContext =
    action === "qualify_lead_ai" &&
    selectedQualifyLead !== null &&
    !hasStructuredQualificationContext(selectedQualifyLead);

  const selectedMemberUnavailable =
    action === "send_notification" &&
    notificationDraft.recipientType === "member" &&
    Boolean(notificationDraft.memberId) &&
    !membersLoading &&
    !membersError &&
    membersOrgId === organizationId &&
    !eligibleMembers.some((member) => member.id === notificationDraft.memberId);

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

    let notificationConfig: SendNotificationActionConfig | null = null;
    let qualifyLeadConfig: QualifyLeadAiActionConfig | null = null;
    if (!isSupportedAction(action)) {
      nextErrors.action = "Choose a supported workflow action.";
    } else if (action === "send_notification") {
      const notificationResult =
        validateAndBuildNotificationConfig(notificationDraft);
      if (!notificationResult.ok) {
        if (notificationResult.errors.recipientType) {
          nextErrors.recipientType = notificationResult.errors.recipientType;
        }
        if (notificationResult.errors.memberId) {
          nextErrors.memberId = notificationResult.errors.memberId;
        }
        if (notificationResult.errors.subject) {
          nextErrors.subject = notificationResult.errors.subject;
        }
        if (notificationResult.errors.message) {
          nextErrors.message = notificationResult.errors.message;
        }
      } else {
        notificationConfig = notificationResult.config;
      }
    } else if (action === "qualify_lead_ai") {
      const qualifyResult = validateAndBuildQualifyLeadConfig(qualifyLeadId);
      if (!qualifyResult.ok) {
        nextErrors.leadId = qualifyResult.error;
      } else {
        qualifyLeadConfig = qualifyResult.config;
      }
    }

    setFieldErrors(nextErrors);
    setFormError(null);

    if (Object.keys(nextErrors).length > 0) return;

    const existingConfig =
      workflow &&
      workflow.workflow_config &&
      typeof workflow.workflow_config === "object"
        ? workflow.workflow_config
        : {};
    let workflowConfig: Record<string, unknown>;
    if (action === "send_notification" && notificationConfig) {
      workflowConfig = notificationConfig as unknown as Record<string, unknown>;
    } else if (action === "qualify_lead_ai" && qualifyLeadConfig) {
      workflowConfig = qualifyLeadConfig as unknown as Record<string, unknown>;
    } else if (
      isEdit &&
      getActionNameFromConfig(workflow?.workflow_config) === action
    ) {
      workflowConfig = {
        ...existingConfig,
        action,
      };
    } else {
      workflowConfig = { action };
    }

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
                      All six supported business events are dispatched transactionally from CRM, Projects, and Finance to queue matching active workflows (deduplicated per event).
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
                      The scheduler checks due schedules every 60 seconds in UTC and persists queued executions atomically. Pending executions are processed every 15 seconds by the single-replica background runner.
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
                  const nextAction = e.target.value;
                  setAction(nextAction);
                  setFieldErrors((prev) => ({
                    ...prev,
                    action: undefined,
                    leadId: undefined,
                    recipientType: undefined,
                    memberId: undefined,
                    subject: undefined,
                    message: undefined,
                  }));
                  if (nextAction !== "send_notification") {
                    setNotificationConfigWarning(null);
                  }
                  if (nextAction !== "qualify_lead_ai") {
                    setQualifyLeadWarning(null);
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
                    Policy: {RISK_LEVEL_LABELS[selectedPolicy.riskLevel]} risk ·{" "}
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
                  Select a supported backend action before saving.
                </p>
              )}

              {action === "qualify_lead_ai" && (
                <div className="space-y-4 rounded-xl border border-ivory-200 bg-ivory-50/70 p-4">
                  <div className="space-y-1">
                    <h3 className="text-xs font-semibold text-navy-900">
                      Lead qualification settings
                    </h3>
                    <p className="text-[11px] leading-relaxed text-ink-secondary">
                      Select an existing lead from this organization to evaluate via the controlled LangGraph workflow.
                    </p>
                  </div>

                  {qualifyLeadWarning && (
                    <div
                      role="status"
                      className="flex items-start gap-2 rounded-lg border border-status-amber/30 bg-status-amber-soft p-2.5 text-[11px] leading-relaxed text-navy-900"
                    >
                      <AlertCircle className="mt-0.5 h-3.5 w-3.5 shrink-0 text-status-amber" />
                      <span className="[overflow-wrap:anywhere]">
                        {qualifyLeadWarning}
                      </span>
                    </div>
                  )}

                  <div className="space-y-1.5">
                    <label
                      htmlFor="qualify-lead-id"
                      className="block text-xs font-medium text-navy-900"
                    >
                      Target lead <span className="text-status-crimson">*</span>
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
                        <span className="[overflow-wrap:anywhere]">
                          {leadsError}
                        </span>
                        <Button
                          type="button"
                          size="sm"
                          variant="outline"
                          onClick={() => setLeadsReloadKey((k) => k + 1)}
                          className="shrink-0 bg-white text-navy-900"
                        >
                          Retry
                        </Button>
                      </div>
                    ) : availableLeads.length === 0 ? (
                      <div className="rounded-lg border border-ivory-300 bg-white p-3 text-xs text-ink-secondary">
                        No leads exist in this organization yet. Create a lead in CRM before configuring this action.
                      </div>
                    ) : (
                      <select
                        id="qualify-lead-id"
                        value={
                          availableLeads.some((l) => l.id === qualifyLeadId)
                            ? qualifyLeadId
                            : ""
                        }
                        disabled={submitting || !canManage}
                        onChange={(e) => {
                          setQualifyLeadId(e.target.value);
                          if (fieldErrors.leadId) {
                            setFieldErrors((prev) => ({
                              ...prev,
                              leadId: undefined,
                            }));
                          }
                        }}
                        aria-invalid={Boolean(
                          fieldErrors.leadId || selectedLeadUnavailable
                        )}
                        aria-describedby={
                          fieldErrors.leadId
                            ? "qualify-lead-error"
                            : selectedLeadUnavailable
                              ? "qualify-lead-unavailable"
                              : "qualify-lead-hint"
                        }
                        className="h-10 w-full rounded-lg border border-ivory-300 bg-white px-3 text-sm text-navy-900 focus:border-navy-900 focus:outline-none disabled:opacity-60"
                      >
                        <option value="">Select an organization lead...</option>
                        {availableLeads.map((lead) => (
                          <option key={lead.id} value={lead.id}>
                            {formatQualifyLeadOption(lead)}
                          </option>
                        ))}
                      </select>
                    )}

                    {selectedLeadUnavailable && (
                      <p
                        id="qualify-lead-unavailable"
                        className="text-xs text-status-amber"
                      >
                        The previously selected lead was not found in the loaded organization leads. Select a valid lead before saving.
                      </p>
                    )}

                    {selectedLeadLacksStructuredContext && (
                      <div
                        role="status"
                        className="flex items-start gap-2 rounded-lg border border-status-amber/30 bg-status-amber-soft p-2.5 text-[11px] leading-relaxed text-navy-900"
                      >
                        <AlertCircle className="mt-0.5 h-3.5 w-3.5 shrink-0 text-status-amber" />
                        <span>
                          This lead has neither a company nor a source populated. Because free-text notes are excluded from AI input, executing this workflow will fail safely with{" "}
                          <code className="font-mono">insufficient_lead_context</code>{" "}
                          unless you add a source or company in CRM.
                        </span>
                      </div>
                    )}

                    {fieldErrors.leadId && (
                      <p
                        id="qualify-lead-error"
                        className="text-xs text-status-crimson"
                      >
                        {fieldErrors.leadId}
                      </p>
                    )}

                    <p
                      id="qualify-lead-hint"
                      className="text-[11px] leading-relaxed text-ink-muted"
                    >
                      Only structured metadata (status, source, company) is sent to Gemini. Name, email, phone, and free-text notes are excluded.
                    </p>
                  </div>

                  <div className="flex items-start gap-2 rounded-lg border border-ivory-300 bg-white p-2.5 text-[11px] leading-relaxed text-ink-secondary">
                    <ShieldAlert className="mt-0.5 h-3.5 w-3.5 shrink-0 text-accent-orange" />
                    <span>
                      Human approval from another owner, admin, or manager is required before execution. The AI output is{" "}
                      <strong>advisory only</strong> and does{" "}
                      <strong>not</strong> automatically update the lead record, send notifications, or trigger follow-up workflows.
                    </span>
                  </div>
                </div>
              )}

              {action === "send_notification" && (
                <div className="space-y-4 rounded-xl border border-ivory-200 bg-ivory-50/70 p-4">
                  <div className="space-y-1">
                    <h3 className="text-xs font-semibold text-navy-900">
                      Notification settings
                    </h3>
                    <p className="text-[11px] leading-relaxed text-ink-secondary">
                      Choose an authorized recipient within this organization. External email addresses are not permitted.
                    </p>
                  </div>

                  {notificationConfigWarning && (
                    <div
                      role="status"
                      className="flex items-start gap-2 rounded-lg border border-status-amber/30 bg-status-amber-soft p-2.5 text-[11px] leading-relaxed text-navy-900"
                    >
                      <AlertCircle className="mt-0.5 h-3.5 w-3.5 shrink-0 text-status-amber" />
                      <span className="[overflow-wrap:anywhere]">
                        {notificationConfigWarning}
                      </span>
                    </div>
                  )}

                  {/* Recipient type */}
                  <fieldset
                    disabled={submitting || !canManage}
                    aria-invalid={Boolean(fieldErrors.recipientType)}
                    aria-describedby={
                      fieldErrors.recipientType
                        ? "notification-recipient-type-error"
                        : undefined
                    }
                    className="space-y-2"
                  >
                    <legend className="text-xs font-medium text-navy-900">
                      Recipient type <span className="text-status-crimson">*</span>
                    </legend>
                    <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                      {NOTIFICATION_RECIPIENT_TYPES.map((type) => {
                        const isSelected =
                          notificationDraft.recipientType === type;
                        const label =
                          type === "organization"
                            ? "Organization email"
                            : "Organization member";
                        const hint =
                          type === "organization"
                            ? "Registered business email"
                            : "Active member in this org";
                        return (
                          <label
                            key={type}
                            className={
                              isSelected
                                ? "flex cursor-pointer items-start gap-2.5 rounded-lg border border-navy-900 bg-white px-3 py-2.5 text-xs focus-within:ring-2 focus-within:ring-navy-900/20"
                                : "flex cursor-pointer items-start gap-2.5 rounded-lg border border-ivory-300 bg-white px-3 py-2.5 text-xs hover:border-navy-700/40 focus-within:ring-2 focus-within:ring-navy-900/20"
                            }
                          >
                            <input
                              type="radio"
                              name="notification-recipient-type"
                              value={type}
                              checked={isSelected}
                              onChange={() => {
                                setNotificationDraft((prev) =>
                                  switchNotificationRecipientType(
                                    prev,
                                    type as NotificationRecipientType
                                  )
                                );
                                setFieldErrors((prev) => ({
                                  ...prev,
                                  recipientType: undefined,
                                  memberId: undefined,
                                }));
                              }}
                              className="mt-0.5 h-3.5 w-3.5 accent-navy-900"
                            />
                            <span className="min-w-0">
                              <span className="block font-medium text-navy-900">
                                {label}
                              </span>
                              <span className="block text-[11px] text-ink-muted">
                                {hint}
                              </span>
                            </span>
                          </label>
                        );
                      })}
                    </div>
                    {fieldErrors.recipientType && (
                      <p
                        id="notification-recipient-type-error"
                        className="text-xs text-status-crimson"
                      >
                        {fieldErrors.recipientType}
                      </p>
                    )}
                  </fieldset>

                  {/* Member selector */}
                  {notificationDraft.recipientType === "member" && (
                    <div className="space-y-1.5">
                      <label
                        htmlFor="notification-member-id"
                        className="block text-xs font-medium text-navy-900"
                      >
                        Organization member{" "}
                        <span className="text-status-crimson">*</span>
                      </label>

                      {membersLoading ? (
                        <div className="flex h-10 items-center gap-2 rounded-lg border border-ivory-300 bg-white px-3 text-xs text-ink-muted">
                          <Loader2 className="h-3.5 w-3.5 animate-spin" />
                          Loading active organization members...
                        </div>
                      ) : membersError ? (
                        <div
                          role="alert"
                          className="flex flex-col gap-2 rounded-lg border border-status-crimson/25 bg-status-crimson-soft p-3 text-xs text-status-crimson sm:flex-row sm:items-center sm:justify-between"
                        >
                          <span className="[overflow-wrap:anywhere]">
                            {membersError}
                          </span>
                          <Button
                            type="button"
                            size="sm"
                            variant="outline"
                            onClick={() => setMembersReloadKey((k) => k + 1)}
                            className="shrink-0 bg-white text-navy-900"
                          >
                            Retry
                          </Button>
                        </div>
                      ) : eligibleMembers.length === 0 ? (
                        <div className="rounded-lg border border-ivory-300 bg-white p-3 text-xs text-ink-secondary">
                          No active organization members are available to select.
                        </div>
                      ) : (
                        <select
                          id="notification-member-id"
                          value={
                            eligibleMembers.some(
                              (m) => m.id === notificationDraft.memberId
                            )
                              ? notificationDraft.memberId
                              : ""
                          }
                          disabled={submitting || !canManage}
                          onChange={(e) => {
                            setNotificationDraft((prev) => ({
                              ...prev,
                              memberId: e.target.value,
                            }));
                            if (fieldErrors.memberId) {
                              setFieldErrors((prev) => ({
                                ...prev,
                                memberId: undefined,
                              }));
                            }
                          }}
                          aria-invalid={Boolean(
                            fieldErrors.memberId || selectedMemberUnavailable
                          )}
                          aria-describedby={
                            fieldErrors.memberId
                              ? "notification-member-error"
                              : selectedMemberUnavailable
                                ? "notification-member-unavailable"
                                : "notification-member-hint"
                          }
                          className="h-10 w-full rounded-lg border border-ivory-300 bg-white px-3 text-sm text-navy-900 focus:border-navy-900 focus:outline-none disabled:opacity-60"
                        >
                          <option value="">Select an active member...</option>
                          {eligibleMembers.map((member) => (
                            <option key={member.id} value={member.id}>
                              {formatNotificationMemberOption(member)}
                            </option>
                          ))}
                        </select>
                      )}

                      {selectedMemberUnavailable && (
                        <p
                          id="notification-member-unavailable"
                          className="text-xs text-status-amber"
                        >
                          The previously selected member is no longer active or not found in this organization. Choose an active member before saving.
                        </p>
                      )}

                      {fieldErrors.memberId && (
                        <p
                          id="notification-member-error"
                          className="text-xs text-status-crimson"
                        >
                          {fieldErrors.memberId}
                        </p>
                      )}

                      <p
                        id="notification-member-hint"
                        className="text-[11px] leading-relaxed text-ink-muted"
                      >
                        Only active members are listed. Verified-email eligibility is enforced by the backend when executing this workflow.
                      </p>
                    </div>
                  )}

                  {/* Subject */}
                  <div className="space-y-1.5">
                    <div className="flex items-center justify-between gap-2">
                      <label
                        htmlFor="notification-subject"
                        className="block text-xs font-medium text-navy-900"
                      >
                        Subject <span className="text-status-crimson">*</span>
                      </label>
                      <span className="text-[11px] tabular-nums text-ink-muted">
                        {notificationDraft.subject.trim().length}/
                        {NOTIFICATION_SUBJECT_MAX}
                      </span>
                    </div>
                    <input
                      id="notification-subject"
                      type="text"
                      maxLength={NOTIFICATION_SUBJECT_MAX}
                      value={notificationDraft.subject}
                      disabled={submitting || !canManage}
                      onChange={(e) => {
                        setNotificationDraft((prev) => ({
                          ...prev,
                          subject: e.target.value,
                        }));
                        if (fieldErrors.subject) {
                          setFieldErrors((prev) => ({
                            ...prev,
                            subject: undefined,
                          }));
                        }
                      }}
                      placeholder="e.g. Weekly business summary ready"
                      aria-invalid={Boolean(fieldErrors.subject)}
                      aria-describedby={
                        fieldErrors.subject
                          ? "notification-subject-error"
                          : undefined
                      }
                      className="h-10 w-full rounded-lg border border-ivory-300 bg-white px-3 text-sm text-navy-900 placeholder:text-ink-muted focus:border-navy-900 focus:outline-none disabled:opacity-60"
                    />
                    {fieldErrors.subject && (
                      <p
                        id="notification-subject-error"
                        className="text-xs text-status-crimson"
                      >
                        {fieldErrors.subject}
                      </p>
                    )}
                  </div>

                  {/* Message */}
                  <div className="space-y-1.5">
                    <div className="flex items-center justify-between gap-2">
                      <label
                        htmlFor="notification-message"
                        className="block text-xs font-medium text-navy-900"
                      >
                        Message <span className="text-status-crimson">*</span>
                      </label>
                      <span className="text-[11px] tabular-nums text-ink-muted">
                        {notificationDraft.message.trim().length}/
                        {NOTIFICATION_MESSAGE_MAX}
                      </span>
                    </div>
                    <textarea
                      id="notification-message"
                      rows={4}
                      maxLength={NOTIFICATION_MESSAGE_MAX}
                      value={notificationDraft.message}
                      disabled={submitting || !canManage}
                      onChange={(e) => {
                        setNotificationDraft((prev) => ({
                          ...prev,
                          message: e.target.value,
                        }));
                        if (fieldErrors.message) {
                          setFieldErrors((prev) => ({
                            ...prev,
                            message: undefined,
                          }));
                        }
                      }}
                      placeholder="Enter the plain-text notification body..."
                      aria-invalid={Boolean(fieldErrors.message)}
                      aria-describedby={
                        fieldErrors.message
                          ? "notification-message-error"
                          : undefined
                      }
                      className="w-full rounded-lg border border-ivory-300 bg-white px-3 py-2 text-sm text-navy-900 placeholder:text-ink-muted focus:border-navy-900 focus:outline-none disabled:opacity-60"
                    />
                    {fieldErrors.message && (
                      <p
                        id="notification-message-error"
                        className="text-xs text-status-crimson"
                      >
                        {fieldErrors.message}
                      </p>
                    )}
                  </div>

                  <div className="flex items-start gap-2 rounded-lg border border-ivory-300 bg-white p-2.5 text-[11px] leading-relaxed text-ink-secondary">
                    <Info className="mt-0.5 h-3.5 w-3.5 shrink-0 text-navy-700" />
                    <span>
                      Saving this workflow stores and validates the notification configuration. Live email delivery is not configured in the backend yet and will not send emails immediately.
                    </span>
                  </div>
                </div>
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
