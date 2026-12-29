import type { MemberRole, TeamMemberResponse } from "../types/api";
import type {
  NotificationRecipientType,
  SendNotificationActionConfig,
} from "../types/automations";

export const NOTIFICATION_SUBJECT_MAX = 200;
export const NOTIFICATION_MESSAGE_MAX = 5000;

const UUID_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const ALLOWED_NOTIFICATION_KEYS = new Set([
  "action",
  "recipient_type",
  "member_id",
  "subject",
  "message",
]);

const ROLE_DISPLAY_LABELS: Record<MemberRole, string> = {
  owner: "Owner",
  admin: "Admin",
  manager: "Manager",
  staff: "Staff",
};

export interface NotificationDraft {
  recipientType: NotificationRecipientType;
  memberId: string;
  subject: string;
  message: string;
}

export interface NotificationFieldErrors {
  recipientType?: string;
  memberId?: string;
  subject?: string;
  message?: string;
}

export type NotificationValidationResult =
  | { ok: true; config: SendNotificationActionConfig }
  | { ok: false; errors: NotificationFieldErrors };

export interface ParsedNotificationConfig {
  draft: NotificationDraft;
  warning: string | null;
}

export function createEmptyNotificationDraft(): NotificationDraft {
  return {
    recipientType: "organization",
    memberId: "",
    subject: "",
    message: "",
  };
}

export function isValidUuid(raw: string): boolean {
  return UUID_PATTERN.test(raw.trim());
}

/**
 * Filter members eligible for notification selection using only fields
 * reliably exposed by GET /organizations/{orgId}/members.
 *
 * NOTE: TeamMemberResponse does not include `is_email_verified`.
 * Verified-email enforcement is performed authoritatively by the backend.
 */
export function getEligibleNotificationMembers(
  members: readonly TeamMemberResponse[]
): TeamMemberResponse[] {
  return members.filter((member) => member.is_active === true);
}

/**
 * Build a clear display label using only real TeamMemberResponse fields.
 */
export function formatNotificationMemberOption(
  member: Pick<TeamMemberResponse, "email" | "role" | "job_title">
): string {
  const roleLabel = ROLE_DISPLAY_LABELS[member.role] ?? member.role;
  const title = member.job_title?.trim();
  const suffix = title ? `${roleLabel} · ${title}` : roleLabel;
  return `${member.email} (${suffix})`;
}

/**
 * Reset incompatible fields when switching notification recipient type.
 */
export function switchNotificationRecipientType(
  draft: NotificationDraft,
  nextType: NotificationRecipientType
): NotificationDraft {
  if (nextType === "organization") {
    return {
      ...draft,
      recipientType: "organization",
      memberId: "",
    };
  }
  return {
    ...draft,
    recipientType: "member",
  };
}

/**
 * Parse an existing workflow_config into a safe editable NotificationDraft.
 * Reports a non-destructive warning when stored data is incomplete or invalid.
 */
export function parseNotificationConfigFromWorkflow(
  workflowConfig: Record<string, unknown> | null | undefined
): ParsedNotificationConfig {
  const fallback = createEmptyNotificationDraft();
  if (!workflowConfig || typeof workflowConfig !== "object") {
    return {
      draft: fallback,
      warning:
        "This workflow's saved notification configuration is incomplete. Complete the fields below before saving.",
    };
  }

  const issues: string[] = [];
  const unexpectedKeys = Object.keys(workflowConfig).filter(
    (key) => !ALLOWED_NOTIFICATION_KEYS.has(key)
  );
  if (unexpectedKeys.length > 0) {
    issues.push(
      `unsupported field${unexpectedKeys.length === 1 ? "" : "s"} (${unexpectedKeys.join(", ")}) will be removed on save`
    );
  }

  let recipientType: NotificationRecipientType = "organization";
  const rawRecipientType = workflowConfig.recipient_type;
  if (rawRecipientType === "organization" || rawRecipientType === "member") {
    recipientType = rawRecipientType;
  } else {
    issues.push("recipient type is missing or invalid");
  }

  let memberId = "";
  const hasMemberIdKey = Object.prototype.hasOwnProperty.call(
    workflowConfig,
    "member_id"
  );
  if (recipientType === "organization") {
    if (hasMemberIdKey) {
      issues.push(
        "organization notifications cannot include member_id; it will be omitted on save"
      );
    }
  } else if (
    typeof workflowConfig.member_id === "string" &&
    isValidUuid(workflowConfig.member_id)
  ) {
    memberId = workflowConfig.member_id.trim();
  } else {
    issues.push("selected organization member ID is missing or invalid");
  }

  const subject =
    typeof workflowConfig.subject === "string" ? workflowConfig.subject : "";
  if (!subject.trim()) {
    issues.push("subject is missing");
  }

  const message =
    typeof workflowConfig.message === "string" ? workflowConfig.message : "";
  if (!message.trim()) {
    issues.push("message is missing");
  }

  return {
    draft: {
      recipientType,
      memberId,
      subject,
      message,
    },
    warning:
      issues.length > 0
        ? `The saved notification configuration needs attention: ${issues.join("; ")}.`
        : null,
  };
}

/**
 * Strictly validate a NotificationDraft and emit an exact backend-compatible
 * SendNotificationActionConfig payload with no extra or undefined keys.
 */
export function validateAndBuildNotificationConfig(
  draft: NotificationDraft
): NotificationValidationResult {
  const errors: NotificationFieldErrors = {};

  if (draft.recipientType !== "organization" && draft.recipientType !== "member") {
    errors.recipientType = "Choose either organization email or an organization member.";
  }

  const trimmedMemberId = draft.memberId.trim();
  if (draft.recipientType === "member") {
    if (!trimmedMemberId) {
      errors.memberId = "Select an active organization member.";
    } else if (!isValidUuid(trimmedMemberId)) {
      errors.memberId = "Select a valid organization member.";
    }
  }

  const rawSubject = draft.subject;
  if (
    rawSubject.includes("\r") ||
    rawSubject.includes("\n") ||
    rawSubject.includes("\0")
  ) {
    errors.subject =
      "Subject cannot contain line breaks or null characters.";
  } else {
    const trimmedSubject = rawSubject.trim();
    if (!trimmedSubject) {
      errors.subject = "Enter a notification subject.";
    } else if (trimmedSubject.length > NOTIFICATION_SUBJECT_MAX) {
      errors.subject = `Subject cannot exceed ${NOTIFICATION_SUBJECT_MAX} characters.`;
    }
  }

  const rawMessage = draft.message;
  if (rawMessage.includes("\0")) {
    errors.message = "Message cannot contain null characters.";
  } else {
    const trimmedMessage = rawMessage.trim();
    if (!trimmedMessage) {
      errors.message = "Enter a notification message.";
    } else if (trimmedMessage.length > NOTIFICATION_MESSAGE_MAX) {
      errors.message = `Message cannot exceed ${NOTIFICATION_MESSAGE_MAX} characters.`;
    }
  }

  if (Object.keys(errors).length > 0) {
    return { ok: false, errors };
  }

  const trimmedSubject = rawSubject.trim();
  const trimmedMessage = rawMessage.trim();

  if (draft.recipientType === "organization") {
    return {
      ok: true,
      config: {
        action: "send_notification",
        recipient_type: "organization",
        subject: trimmedSubject,
        message: trimmedMessage,
      },
    };
  }

  return {
    ok: true,
    config: {
      action: "send_notification",
      recipient_type: "member",
      member_id: trimmedMemberId,
      subject: trimmedSubject,
      message: trimmedMessage,
    },
  };
}
