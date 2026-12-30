import type {
  EditableTeamRole,
  InvitationRole,
  MemberRole,
} from "../types/api";

export type SettingsTab = "team" | "organization" | "account";

export const SETTINGS_TABS: readonly SettingsTab[] = [
  "team",
  "organization",
  "account",
];

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export function parseSettingsTab(raw: string | null | undefined): SettingsTab {
  if (raw === "organization") return "organization";
  if (raw === "account") return "account";
  return "team";
}

export function isValidInviteEmail(raw: string): boolean {
  return EMAIL_PATTERN.test(raw.trim());
}

export function validateInvitationEmail(raw: string): string | null {
  const trimmed = raw.trim();
  if (!trimmed) return "Please enter an email address.";
  if (!EMAIL_PATTERN.test(trimmed)) return "Please enter a valid email address.";
  return null;
}

export interface SettingsPermissions {
  canEditOrganization: boolean;
  canDeactivateOrganization: boolean;
  canInviteMembers: boolean;
  allowedInviteRoles: InvitationRole[];
  allowedEditableRoles: EditableTeamRole[];
}

/**
 * Mirrors FastAPI RBAC in organizations.py, organization_members.py, and team.py.
 * Fails closed whenever `roleReady` is false.
 */
export function getSettingsPermissions(
  role: MemberRole | null | undefined,
  roleReady: boolean
): SettingsPermissions {
  if (!roleReady || !role) {
    return {
      canEditOrganization: false,
      canDeactivateOrganization: false,
      canInviteMembers: false,
      allowedInviteRoles: [],
      allowedEditableRoles: [],
    };
  }
  if (role === "owner") {
    return {
      canEditOrganization: true,
      canDeactivateOrganization: true,
      canInviteMembers: true,
      allowedInviteRoles: ["staff", "manager", "admin"],
      allowedEditableRoles: ["staff", "manager", "admin"],
    };
  }
  if (role === "admin") {
    return {
      canEditOrganization: true,
      canDeactivateOrganization: false,
      canInviteMembers: true,
      allowedInviteRoles: ["staff", "manager"],
      allowedEditableRoles: ["staff", "manager"],
    };
  }
  return {
    canEditOrganization: false,
    canDeactivateOrganization: false,
    canInviteMembers: false,
    allowedInviteRoles: [],
    allowedEditableRoles: [],
  };
}

export function canManageMemberRole(
  actorRole: MemberRole | null | undefined,
  targetRole: MemberRole,
  roleReady = true
): boolean {
  if (!roleReady || !actorRole) return false;
  if (actorRole !== "owner" && actorRole !== "admin") return false;
  if (targetRole === "owner") return false;
  if (actorRole === "admin" && targetRole === "admin") return false;
  return true;
}

export function canToggleMemberStatus(
  actorRole: MemberRole | null | undefined,
  target: { role: MemberRole; user_id: string },
  currentUserId: string,
  roleReady = true
): boolean {
  if (!canManageMemberRole(actorRole, target.role, roleReady)) return false;
  if (target.user_id === currentUserId) return false;
  return true;
}

export interface TeamSummaryStats {
  total: number;
  active: number;
  inactive: number;
  ownersAndAdmins: number;
}

export function summarizeTeamMembers(
  members: ReadonlyArray<{ role: MemberRole; is_active: boolean }>
): TeamSummaryStats {
  let active = 0;
  let inactive = 0;
  let ownersAndAdmins = 0;

  for (const member of members) {
    if (member.is_active) active += 1;
    else inactive += 1;
    if (member.role === "owner" || member.role === "admin") {
      ownersAndAdmins += 1;
    }
  }

  return {
    total: members.length,
    active,
    inactive,
    ownersAndAdmins,
  };
}

export type CapabilityStatus = "available" | "unavailable";

export interface AccountCapabilityItem {
  id: string;
  label: string;
  status: CapabilityStatus;
  detail: string;
}

export const ACCOUNT_SECURITY_CAPABILITIES: readonly AccountCapabilityItem[] = [
  {
    id: "email_verification",
    label: "Email verification",
    status: "available",
    detail: "Verified status is tracked by the backend authentication service.",
  },
  {
    id: "password_reset",
    label: "Password reset via email",
    status: "available",
    detail: "Single-use reset link revokes existing sessions via token versioning.",
  },
  {
    id: "profile_editing",
    label: "Personal profile & display name editing",
    status: "unavailable",
    detail: "No backend profile update endpoint is currently exposed for user accounts.",
  },
  {
    id: "email_change",
    label: "Email address change",
    status: "unavailable",
    detail: "Changing an account email address is not yet supported by the API.",
  },
  {
    id: "in_app_password_change",
    label: "In-app password change form",
    status: "unavailable",
    detail: "Use the email-based password reset flow instead.",
  },
  {
    id: "session_management",
    label: "Active session list & sign-out everywhere",
    status: "unavailable",
    detail: "Individual session listing and revocation are not exposed by the API.",
  },
  {
    id: "two_factor_auth",
    label: "Two-factor authentication (2FA)",
    status: "unavailable",
    detail: "MFA enrollment and verification are not yet implemented.",
  },
  {
    id: "account_deletion",
    label: "Self-service account deletion",
    status: "unavailable",
    detail: "Permanent account deletion is not available in the API.",
  },
];

export const INVITATION_CAPABILITIES = {
  create: true,
  accept: true,
  listPending: false,
  resend: false,
  revoke: false,
} as const;
