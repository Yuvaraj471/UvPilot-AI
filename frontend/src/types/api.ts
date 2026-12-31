/**
 * Exact TypeScript mirrors of FastAPI Pydantic schemas
 * Source of truth: E:\UvPilot-AI\app\schemas\*
 */

export type MemberRole = "owner" | "admin" | "manager" | "staff";
export type InvitationRole = "admin" | "manager" | "staff";
export type EditableTeamRole = "admin" | "manager" | "staff";
export type EmploymentType = "full_time" | "part_time" | "contract" | "intern";

export interface UserResponse {
  id: string;
  email: string;
  display_name: string | null;
  is_email_verified: boolean;
  is_active: boolean;
}

export interface UserProfileUpdate {
  display_name: string | null;
}

export interface ChangePasswordRequest {
  current_password: string;
  new_password: string;
}

export interface RegistrationResponse {
  message: string;
  email: string;
  verification_required: boolean;
}

export interface MessageResponse {
  message: string;
  email?: string;
}

export interface OrganizationCreate {
  name: string;
  email: string;
  phone?: string | null;
  business_type?: string | null;
}

export interface OrganizationUpdate {
  name?: string;
  email?: string;
  phone?: string | null;
  business_type?: string | null;
  is_active?: boolean;
}

export interface OrganizationResponse {
  id: string;
  name: string;
  email: string;
  phone: string | null;
  business_type: string | null;
  is_active: boolean;
  created_at: string;
  updated_at: string;
}

export interface OrganizationListResponse {
  items: OrganizationResponse[];
  total: number;
  skip: number;
  limit: number;
}

export interface TeamMemberResponse {
  id: string;
  user_id: string;
  email: string;
  role: MemberRole;
  is_active: boolean;
  job_title: string | null;
  department: string | null;
  phone: string | null;
  employment_type: EmploymentType | null;
  created_at: string;
  updated_at: string;
}

export interface TeamMemberListResponse {
  members: TeamMemberResponse[];
  total: number;
}

export interface TeamMemberProfileUpdate {
  job_title?: string | null;
  department?: string | null;
  phone?: string | null;
  employment_type?: EmploymentType | null;
}

export interface TeamMemberRoleUpdate {
  role: EditableTeamRole;
}

export interface OrganizationInvitationCreate {
  email: string;
  role: InvitationRole;
}

export interface OrganizationInvitationResponse {
  id: string;
  organization_id: string;
  email: string;
  role: InvitationRole;
  expires_at: string;
  accepted_at: string | null;
  revoked_at: string | null;
  created_at: string;
}

export interface OrganizationInvitationListResponse {
  items: OrganizationInvitationResponse[];
  total: number;
}

export interface OrganizationMemberResponse {
  id: string;
  user_id: string;
  organization_id: string;
  role: MemberRole;
  is_active: boolean;
  created_at: string;
}

export interface ApiErrorDetail {
  loc?: Array<string | number>;
  msg?: string;
  type?: string;
}

export interface FastApiErrorPayload {
  detail?: string | ApiErrorDetail[];
}
