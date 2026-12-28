import type {
  EditableTeamRole,
  EmploymentType,
  InvitationRole,
  MemberRole,
  OrganizationResponse,
  OrganizationUpdate,
  TeamMemberProfileUpdate,
  TeamMemberResponse,
} from "@/types/api";

export const EMPLOYMENT_TYPE_LABELS: Record<EmploymentType, string> = {
  full_time: "Full-time",
  part_time: "Part-time",
  contract: "Contract",
  intern: "Intern",
};

export const EMPLOYMENT_TYPE_OPTIONS: Array<{
  value: EmploymentType;
  label: string;
}> = [
  { value: "full_time", label: "Full-time" },
  { value: "part_time", label: "Part-time" },
  { value: "contract", label: "Contract" },
  { value: "intern", label: "Intern" },
];

export const ROLE_LABELS: Record<MemberRole, string> = {
  owner: "Owner",
  admin: "Admin",
  manager: "Manager",
  staff: "Staff",
};

export const ROLE_DESCRIPTIONS: Record<InvitationRole, string> = {
  staff: "Read-only access to workspace records, tasks, and dashboards.",
  manager:
    "Can create and update CRM, projects, tasks, finance, and automations, and review execution approvals.",
  admin:
    "Full workspace management including deleting records, inviting managers and staff, and updating organization settings.",
};

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export function isValidEmail(raw: string): boolean {
  return EMAIL_PATTERN.test(raw.trim());
}

/**
 * Mirrors E:\UvPilot-AI\app\api\v1\organization_members.py invite RBAC:
 * - Only owner and admin may invite.
 * - admin cannot invite another admin.
 */
export function getAllowedInviteRoles(
  actorRole: MemberRole | null
): InvitationRole[] {
  if (actorRole === "owner") return ["staff", "manager", "admin"];
  if (actorRole === "admin") return ["staff", "manager"];
  return [];
}

/**
 * Mirrors E:\UvPilot-AI\app\api\v1\team.py role-change RBAC:
 * - Only owner and admin may change roles.
 * - admin cannot assign the admin role.
 */
export function getAllowedEditableRoles(
  actorRole: MemberRole | null
): EditableTeamRole[] {
  if (actorRole === "owner") return ["staff", "manager", "admin"];
  if (actorRole === "admin") return ["staff", "manager"];
  return [];
}

/**
 * Mirrors E:\UvPilot-AI\app\api\v1\team.py::_get_managed_member:
 * - Only owner and admin can manage members.
 * - owner membership cannot be modified.
 * - admin cannot modify other admins (including self).
 */
export function canManageMember(
  actorRole: MemberRole | null,
  targetRole: MemberRole
): boolean {
  if (actorRole !== "owner" && actorRole !== "admin") return false;
  if (targetRole === "owner") return false;
  if (actorRole === "admin" && targetRole === "admin") return false;
  return true;
}

/**
 * Mirrors E:\UvPilot-AI\app\api\v1\team.py::update_team_member_status:
 * Same as canManageMember, plus explicit self-deactivation/status-change block.
 */
export function canChangeMemberStatus(
  actorRole: MemberRole | null,
  target: Pick<TeamMemberResponse, "role" | "user_id">,
  currentUserId: string
): boolean {
  if (!canManageMember(actorRole, target.role)) return false;
  if (target.user_id === currentUserId) return false;
  return true;
}

export function getProtectedMemberReason(
  actorRole: MemberRole | null,
  target: Pick<TeamMemberResponse, "role" | "user_id">,
  currentUserId: string
): string | null {
  if (actorRole !== "owner" && actorRole !== "admin") {
    return "Your current role has read-only access to the team directory.";
  }
  if (target.role === "owner") {
    return "The workspace owner's profile, role, and active status cannot be modified here.";
  }
  if (actorRole === "admin" && target.role === "admin") {
    if (target.user_id === currentUserId) {
      return "Administrators cannot modify their own role, profile, or status here.";
    }
    return "Administrators cannot modify other administrators.";
  }
  return null;
}

export interface TeamFilterOptions {
  search: string;
  role: MemberRole | "";
  status: "all" | "active" | "inactive";
}

export function filterTeamMembers(
  members: TeamMemberResponse[],
  filters: TeamFilterOptions
): TeamMemberResponse[] {
  const query = filters.search.trim().toLowerCase();

  return members.filter((member) => {
    if (filters.role && member.role !== filters.role) return false;
    if (filters.status === "active" && !member.is_active) return false;
    if (filters.status === "inactive" && member.is_active) return false;

    if (query) {
      const haystacks = [
        member.email,
        member.job_title ?? "",
        member.department ?? "",
        member.phone ?? "",
        ROLE_LABELS[member.role],
        member.employment_type ? EMPLOYMENT_TYPE_LABELS[member.employment_type] : "",
      ];
      const matches = haystacks.some((val) =>
        val.toLowerCase().includes(query)
      );
      if (!matches) return false;
    }

    return true;
  });
}

export interface MemberProfileDraft {
  job_title: string;
  department: string;
  phone: string;
  employment_type: EmploymentType | "";
}

function normalizeNullableString(raw: string): string | null {
  const trimmed = raw.trim();
  return trimmed ? trimmed : null;
}

/**
 * Returns only changed profile fields, or null if nothing changed.
 * Backend rejects empty PATCH /profile bodies with 422.
 */
export function buildMemberProfilePatch(
  original: TeamMemberResponse,
  draft: MemberProfileDraft
): TeamMemberProfileUpdate | null {
  const patch: TeamMemberProfileUpdate = {};

  const nextJobTitle = normalizeNullableString(draft.job_title);
  if (nextJobTitle !== (original.job_title ?? null)) {
    patch.job_title = nextJobTitle;
  }

  const nextDepartment = normalizeNullableString(draft.department);
  if (nextDepartment !== (original.department ?? null)) {
    patch.department = nextDepartment;
  }

  const nextPhone = normalizeNullableString(draft.phone);
  if (nextPhone !== (original.phone ?? null)) {
    patch.phone = nextPhone;
  }

  const nextEmployment: EmploymentType | null = draft.employment_type || null;
  if (nextEmployment !== (original.employment_type ?? null)) {
    patch.employment_type = nextEmployment;
  }

  return Object.keys(patch).length > 0 ? patch : null;
}

export interface OrganizationDraft {
  name: string;
  email: string;
  phone: string;
  business_type: string;
}

/**
 * Returns only changed org fields (never sends is_active via PATCH),
 * or null if nothing changed. Backend rejects empty PATCH bodies with 400.
 */
export function buildOrganizationPatch(
  original: OrganizationResponse,
  draft: OrganizationDraft
): OrganizationUpdate | null {
  const patch: OrganizationUpdate = {};

  const nextName = draft.name.trim();
  if (nextName !== original.name) {
    patch.name = nextName;
  }

  const nextEmail = draft.email.trim().toLowerCase();
  if (nextEmail !== original.email.toLowerCase()) {
    patch.email = nextEmail;
  }

  const nextPhone = normalizeNullableString(draft.phone);
  if (nextPhone !== (original.phone ?? null)) {
    patch.phone = nextPhone;
  }

  const nextBusinessType = normalizeNullableString(draft.business_type);
  if (nextBusinessType !== (original.business_type ?? null)) {
    patch.business_type = nextBusinessType;
  }

  return Object.keys(patch).length > 0 ? patch : null;
}

export function formatTeamTimestamp(iso: string | null | undefined): string {
  if (!iso) return "—";
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return "—";
  return new Intl.DateTimeFormat("en-IN", {
    day: "2-digit",
    month: "short",
    year: "numeric",
  }).format(date);
}
