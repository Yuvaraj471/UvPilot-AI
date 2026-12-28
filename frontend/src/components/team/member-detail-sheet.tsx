"use client";

import * as React from "react";
import { AlertCircle, CheckCircle2, Loader2, ShieldAlert } from "lucide-react";
import { RoleBadge } from "@/components/app/state-blocks";
import { ConfirmDialog } from "@/components/crm/crm-badges";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetTitle,
} from "@/components/ui/sheet";
import { ApiError, backendApi } from "@/lib/api-client";
import {
  EMPLOYMENT_TYPE_LABELS,
  EMPLOYMENT_TYPE_OPTIONS,
  ROLE_DESCRIPTIONS,
  ROLE_LABELS,
  buildMemberProfilePatch,
  canChangeMemberStatus,
  canManageMember,
  formatTeamTimestamp,
  getAllowedEditableRoles,
  getProtectedMemberReason,
} from "@/lib/team-helpers";
import type {
  EditableTeamRole,
  EmploymentType,
  MemberRole,
  TeamMemberResponse,
  TeamMemberRoleUpdate,
} from "@/types/api";

interface MemberDetailSheetProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  organizationId: string;
  member: TeamMemberResponse | null;
  actorRole: MemberRole | null;
  currentUserId: string;
  onUpdated: (updated: TeamMemberResponse, message: string) => void;
}

interface ProfileErrors {
  job_title?: string;
  department?: string;
  phone?: string;
}

export function MemberDetailSheet({
  open,
  onOpenChange,
  organizationId,
  member,
  actorRole,
  currentUserId,
  onUpdated,
}: MemberDetailSheetProps) {
  const [detail, setDetail] = React.useState<TeamMemberResponse | null>(member);
  const [loadingDetail, setLoadingDetail] = React.useState(false);
  const [detailError, setDetailError] = React.useState<string | null>(null);

  // Profile draft
  const [jobTitle, setJobTitle] = React.useState("");
  const [department, setDepartment] = React.useState("");
  const [phone, setPhone] = React.useState("");
  const [employmentType, setEmploymentType] = React.useState<EmploymentType | "">(
    ""
  );
  const [profileErrors, setProfileErrors] = React.useState<ProfileErrors>({});
  const [profileError, setProfileError] = React.useState<string | null>(null);
  const [savingProfile, setSavingProfile] = React.useState(false);

  // Role draft
  const [selectedRole, setSelectedRole] = React.useState<EditableTeamRole>(
    "staff"
  );
  const [confirmRoleOpen, setConfirmRoleOpen] = React.useState(false);
  const [roleActionError, setRoleActionError] = React.useState<string | null>(
    null
  );
  const [savingRole, setSavingRole] = React.useState(false);

  // Status toggle
  const [confirmStatusOpen, setConfirmStatusOpen] = React.useState(false);
  const [statusActionError, setStatusActionError] = React.useState<string | null>(
    null
  );
  const [savingStatus, setSavingStatus] = React.useState(false);

  const [successNote, setSuccessNote] = React.useState<string | null>(null);

  const wasOpenRef = React.useRef(false);
  const initializedKeyRef = React.useRef<string | null>(null);
  const profileDirtyRef = React.useRef(false);
  const roleDirtyRef = React.useRef(false);
  const detailAbortRef = React.useRef<AbortController | null>(null);
  const detailReqIdRef = React.useRef(0);
  const mutationSeqRef = React.useRef(0);
  const orgIdRef = React.useRef(organizationId);
  const memberRef = React.useRef<TeamMemberResponse | null>(member);
  const actorRoleRef = React.useRef(actorRole);
  const currentUserIdRef = React.useRef(currentUserId);

  orgIdRef.current = organizationId;
  memberRef.current = member;
  actorRoleRef.current = actorRole;
  currentUserIdRef.current = currentUserId;

  const hydrateFromMember = React.useCallback(
    (
      target: TeamMemberResponse,
      options?: { preserveDirtyProfile?: boolean; preserveDirtyRole?: boolean }
    ) => {
      setDetail(target);
      if (!options?.preserveDirtyProfile) {
        profileDirtyRef.current = false;
        setJobTitle(target.job_title ?? "");
        setDepartment(target.department ?? "");
        setPhone(target.phone ?? "");
        setEmploymentType(target.employment_type ?? "");
      }
      if (!options?.preserveDirtyRole) {
        roleDirtyRef.current = false;
        if (
          target.role === "admin" ||
          target.role === "manager" ||
          target.role === "staff"
        ) {
          setSelectedRole(target.role);
        } else {
          setSelectedRole("staff");
        }
      }
    },
    []
  );

  const fetchFreshDetail = React.useCallback(
    async (orgId: string, memberId: string) => {
      detailAbortRef.current?.abort();
      const controller = new AbortController();
      detailAbortRef.current = controller;
      const reqId = ++detailReqIdRef.current;

      setLoadingDetail(true);
      setDetailError(null);
      try {
        const fresh = await backendApi<TeamMemberResponse>(
          `/organizations/${orgId}/members/${memberId}`,
          { organizationId: orgId, signal: controller.signal }
        );
        if (
          controller.signal.aborted ||
          reqId !== detailReqIdRef.current ||
          orgIdRef.current !== orgId ||
          memberRef.current?.id !== memberId
        ) {
          return;
        }
        hydrateFromMember(fresh, {
          preserveDirtyProfile: profileDirtyRef.current,
          preserveDirtyRole: roleDirtyRef.current,
        });
      } catch (err) {
        if (err instanceof DOMException && err.name === "AbortError") return;
        if (
          reqId !== detailReqIdRef.current ||
          orgIdRef.current !== orgId ||
          memberRef.current?.id !== memberId
        ) {
          return;
        }
        setDetailError(
          err instanceof ApiError
            ? err.message
            : "Could not refresh member details."
        );
      } finally {
        if (
          reqId === detailReqIdRef.current &&
          orgIdRef.current === orgId &&
          memberRef.current?.id === memberId
        ) {
          setLoadingDetail(false);
        }
      }
    },
    [hydrateFromMember]
  );

  React.useEffect(() => {
    return () => {
      detailAbortRef.current?.abort();
      mutationSeqRef.current += 1;
    };
  }, []);

  React.useEffect(() => {
    const key = open && member ? `${organizationId}:${member.id}` : null;
    const justOpened = open && !wasOpenRef.current;
    const keyChanged = open && initializedKeyRef.current !== key;
    wasOpenRef.current = open;

    if (!open || !member) {
      detailAbortRef.current?.abort();
      mutationSeqRef.current += 1;
      initializedKeyRef.current = null;
      setSavingProfile(false);
      setSavingRole(false);
      setSavingStatus(false);
      setConfirmRoleOpen(false);
      setConfirmStatusOpen(false);
      return;
    }

    if (!justOpened && !keyChanged) return;
    mutationSeqRef.current += 1;
    initializedKeyRef.current = key;

    setProfileErrors({});
    setProfileError(null);
    setRoleActionError(null);
    setStatusActionError(null);
    setSuccessNote(null);
    setConfirmRoleOpen(false);
    setConfirmStatusOpen(false);
    setSavingProfile(false);
    setSavingRole(false);
    setSavingStatus(false);

    hydrateFromMember(member);
    void fetchFreshDetail(organizationId, member.id);
  }, [open, organizationId, member, hydrateFromMember, fetchFreshDetail]);

  const activeMember = detail ?? member;
  const manageable =
    activeMember !== null && canManageMember(actorRole, activeMember.role);
  const canToggleStatus =
    activeMember !== null &&
    canChangeMemberStatus(actorRole, activeMember, currentUserId);
  const protectedReason = activeMember
    ? getProtectedMemberReason(actorRole, activeMember, currentUserId)
    : null;
  const allowedEditableRoles = React.useMemo(
    () => getAllowedEditableRoles(actorRole),
    [actorRole]
  );
  const anyBusy = savingProfile || savingRole || savingStatus;

  // Close open confirm dialogs if actor loses permission to manage this target
  React.useEffect(() => {
    if (!manageable) {
      setConfirmRoleOpen(false);
      setRoleActionError(null);
    }
    if (!canToggleStatus) {
      setConfirmStatusOpen(false);
      setStatusActionError(null);
    }
  }, [manageable, canToggleStatus]);

  const profilePatch = React.useMemo(() => {
    if (!activeMember) return null;
    return buildMemberProfilePatch(activeMember, {
      job_title: jobTitle,
      department,
      phone,
      employment_type: employmentType,
    });
  }, [activeMember, jobTitle, department, phone, employmentType]);

  const isRoleDirty =
    activeMember !== null &&
    activeMember.role !== "owner" &&
    selectedRole !== activeMember.role;

  async function handleSaveProfile(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (!activeMember || !manageable || anyBusy) return;

    const nextErrors: ProfileErrors = {};
    if (jobTitle.trim().length > 100) {
      nextErrors.job_title = "Job title cannot exceed 100 characters.";
    }
    if (department.trim().length > 100) {
      nextErrors.department = "Department cannot exceed 100 characters.";
    }
    if (phone.trim().length > 30) {
      nextErrors.phone = "Phone number cannot exceed 30 characters.";
    }
    setProfileErrors(nextErrors);
    setProfileError(null);
    setSuccessNote(null);

    if (Object.keys(nextErrors).length > 0 || !profilePatch) return;

    const reqOrgId = organizationId;
    const reqMemberId = activeMember.id;
    const reqSeq = ++mutationSeqRef.current;
    const isStillCurrent = () =>
      mutationSeqRef.current === reqSeq &&
      orgIdRef.current === reqOrgId &&
      memberRef.current?.id === reqMemberId;

    setSavingProfile(true);
    try {
      const updated = await backendApi<TeamMemberResponse>(
        `/organizations/${reqOrgId}/members/${reqMemberId}/profile`,
        {
          method: "PATCH",
          organizationId: reqOrgId,
          body: profilePatch,
        }
      );
      if (!isStillCurrent() || !canManageMember(actorRoleRef.current, updated.role)) {
        return;
      }
      hydrateFromMember(updated, { preserveDirtyRole: roleDirtyRef.current });
      setSuccessNote("Member profile updated.");
      onUpdated(updated, `Updated profile for ${updated.email}.`);
    } catch (err) {
      if (!isStillCurrent()) return;
      setProfileError(
        err instanceof ApiError
          ? err.message
          : "Unable to update member profile right now."
      );
    } finally {
      if (isStillCurrent()) {
        setSavingProfile(false);
      }
    }
  }

  async function handleConfirmRoleChange() {
    if (!activeMember || !manageable || anyBusy || !isRoleDirty) return;
    if (!allowedEditableRoles.includes(selectedRole)) return;

    const reqOrgId = organizationId;
    const reqMemberId = activeMember.id;
    const reqSeq = ++mutationSeqRef.current;
    const isStillCurrent = () =>
      mutationSeqRef.current === reqSeq &&
      orgIdRef.current === reqOrgId &&
      memberRef.current?.id === reqMemberId;

    setRoleActionError(null);
    setSuccessNote(null);
    setSavingRole(true);

    const payload: TeamMemberRoleUpdate = { role: selectedRole };
    try {
      const updated = await backendApi<TeamMemberResponse>(
        `/organizations/${reqOrgId}/members/${reqMemberId}/role`,
        {
          method: "PATCH",
          organizationId: reqOrgId,
          body: payload,
        }
      );
      if (
        !isStillCurrent() ||
        !canManageMember(actorRoleRef.current, updated.role)
      ) {
        return;
      }
      hydrateFromMember(updated, { preserveDirtyProfile: profileDirtyRef.current });
      setConfirmRoleOpen(false);
      setSuccessNote(`Role updated to ${ROLE_LABELS[updated.role]}.`);
      onUpdated(
        updated,
        `Changed role for ${updated.email} to ${ROLE_LABELS[updated.role]}.`
      );
    } catch (err) {
      if (!isStillCurrent()) return;
      setRoleActionError(
        err instanceof ApiError
          ? err.message
          : "Unable to update member role right now."
      );
    } finally {
      if (isStillCurrent()) {
        setSavingRole(false);
      }
    }
  }

  async function handleConfirmStatusToggle() {
    if (!activeMember || !canToggleStatus || anyBusy) return;

    const nextActive = !activeMember.is_active;
    const reqOrgId = organizationId;
    const reqMemberId = activeMember.id;
    const reqSeq = ++mutationSeqRef.current;
    const isStillCurrent = () =>
      mutationSeqRef.current === reqSeq &&
      orgIdRef.current === reqOrgId &&
      memberRef.current?.id === reqMemberId;

    setStatusActionError(null);
    setSuccessNote(null);
    setSavingStatus(true);

    try {
      // Backend expects is_active as a query parameter (not JSON body).
      const updated = await backendApi<TeamMemberResponse>(
        `/organizations/${reqOrgId}/members/${reqMemberId}/status?is_active=${String(nextActive)}`,
        {
          method: "PATCH",
          organizationId: reqOrgId,
        }
      );
      if (
        !isStillCurrent() ||
        !canChangeMemberStatus(
          actorRoleRef.current,
          updated,
          currentUserIdRef.current
        )
      ) {
        return;
      }
      hydrateFromMember(updated, {
        preserveDirtyProfile: profileDirtyRef.current,
        preserveDirtyRole: roleDirtyRef.current,
      });
      setConfirmStatusOpen(false);
      const label = updated.is_active ? "reactivated" : "deactivated";
      setSuccessNote(`Member ${label}.`);
      onUpdated(updated, `${updated.email} has been ${label}.`);
    } catch (err) {
      if (!isStillCurrent()) return;
      setStatusActionError(
        err instanceof ApiError
          ? err.message
          : "Unable to change member status right now."
      );
    } finally {
      if (isStillCurrent()) {
        setSavingStatus(false);
      }
    }
  }

  return (
    <>
      <Sheet
        open={open}
        onOpenChange={(next) => {
          if (!anyBusy) onOpenChange(next);
        }}
      >
        <SheetContent className="flex h-dvh w-full max-w-lg flex-col gap-0 overflow-y-auto bg-white p-0">
          <div className="border-b border-ivory-200 px-5 py-4 pr-16 sm:px-6">
            <SheetTitle className="font-sans text-base font-semibold text-navy-900">
              {manageable ? "Manage team member" : "Member details"}
            </SheetTitle>
            <SheetDescription className="mt-1 text-xs leading-relaxed text-ink-muted [overflow-wrap:anywhere]">
              {activeMember ? activeMember.email : "Organization member information"}
            </SheetDescription>
          </div>

          {activeMember && (
            <div className="flex-1 space-y-5 px-5 py-5 sm:px-6">
              {loadingDetail && (
                <div
                  role="status"
                  className="flex items-center gap-2 text-xs text-ink-muted"
                >
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  Refreshing latest member details...
                </div>
              )}

              {detailError && (
                <div
                  role="alert"
                  className="flex items-start gap-2 rounded-lg border border-status-crimson/25 bg-status-crimson-soft p-3 text-xs text-status-crimson"
                >
                  <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
                  <span className="[overflow-wrap:anywhere]">{detailError}</span>
                </div>
              )}

              {successNote && (
                <div
                  role="status"
                  className="flex items-start gap-2 rounded-lg border border-status-sage/25 bg-status-sage-soft/75 p-3 text-xs font-medium text-navy-900"
                >
                  <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-status-sage" />
                  <span>{successNote}</span>
                </div>
              )}

              {/* Read-only Summary */}
              <section className="space-y-3 rounded-xl border border-ivory-200 bg-ivory-50/70 p-4">
                <div className="flex flex-wrap items-center gap-2">
                  <RoleBadge role={activeMember.role} />
                  <Badge
                    variant={activeMember.is_active ? "sage" : "default"}
                    className="text-[11px] font-medium"
                  >
                    {activeMember.is_active ? "Active" : "Inactive"}
                  </Badge>
                  {activeMember.user_id === currentUserId && (
                    <Badge variant="navySoft" className="text-[11px] font-medium">
                      You
                    </Badge>
                  )}
                </div>

                <dl className="grid grid-cols-1 gap-3 text-xs sm:grid-cols-2">
                  <div className="sm:col-span-2">
                    <dt className="text-ink-muted">Email</dt>
                    <dd className="mt-0.5 font-medium text-navy-900 [overflow-wrap:anywhere]">
                      {activeMember.email}
                    </dd>
                  </div>
                  <div>
                    <dt className="text-ink-muted">Job title</dt>
                    <dd className="mt-0.5 font-medium text-navy-900 [overflow-wrap:anywhere]">
                      {activeMember.job_title || "—"}
                    </dd>
                  </div>
                  <div>
                    <dt className="text-ink-muted">Department</dt>
                    <dd className="mt-0.5 font-medium text-navy-900 [overflow-wrap:anywhere]">
                      {activeMember.department || "—"}
                    </dd>
                  </div>
                  <div>
                    <dt className="text-ink-muted">Phone</dt>
                    <dd className="mt-0.5 font-medium text-navy-900 [overflow-wrap:anywhere]">
                      {activeMember.phone || "—"}
                    </dd>
                  </div>
                  <div>
                    <dt className="text-ink-muted">Employment type</dt>
                    <dd className="mt-0.5 font-medium text-navy-900">
                      {activeMember.employment_type
                        ? EMPLOYMENT_TYPE_LABELS[activeMember.employment_type]
                        : "—"}
                    </dd>
                  </div>
                  <div>
                    <dt className="text-ink-muted">Joined</dt>
                    <dd className="mt-0.5 font-medium text-navy-900 tabular-nums">
                      {formatTeamTimestamp(activeMember.created_at)}
                    </dd>
                  </div>
                  <div>
                    <dt className="text-ink-muted">Last updated</dt>
                    <dd className="mt-0.5 font-medium text-navy-900 tabular-nums">
                      {formatTeamTimestamp(activeMember.updated_at)}
                    </dd>
                  </div>
                </dl>
              </section>

              {protectedReason && (
                <div className="flex items-start gap-2 rounded-lg border border-ivory-200 bg-ivory-50 p-3 text-xs leading-relaxed text-ink-secondary">
                  <ShieldAlert className="mt-0.5 h-4 w-4 shrink-0 text-navy-700" />
                  <span>{protectedReason}</span>
                </div>
              )}

              {/* Editable Profile Form */}
              {manageable && (
                <form
                  onSubmit={handleSaveProfile}
                  noValidate
                  className="space-y-4 rounded-xl border border-ivory-200 bg-white p-4"
                >
                  <div>
                    <h3 className="text-sm font-semibold text-navy-900">
                      Employee profile
                    </h3>
                    <p className="mt-0.5 text-xs text-ink-muted">
                      Update optional workspace details for this member.
                    </p>
                  </div>

                  {profileError && (
                    <div
                      role="alert"
                      className="rounded-lg border border-status-crimson/25 bg-status-crimson-soft p-3 text-xs text-status-crimson [overflow-wrap:anywhere]"
                    >
                      {profileError}
                    </div>
                  )}

                  <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                    <div className="space-y-1.5">
                      <label
                        htmlFor="member-job-title"
                        className="block text-xs font-medium text-navy-900"
                      >
                        Job title
                      </label>
                      <input
                        id="member-job-title"
                        type="text"
                        maxLength={100}
                        value={jobTitle}
                        disabled={anyBusy}
                        onChange={(e) => {
                          profileDirtyRef.current = true;
                          setJobTitle(e.target.value);
                          if (profileErrors.job_title) {
                            setProfileErrors((prev) => ({
                              ...prev,
                              job_title: undefined,
                            }));
                          }
                        }}
                        placeholder="e.g. Sales Lead"
                        aria-invalid={Boolean(profileErrors.job_title)}
                        aria-describedby={
                          profileErrors.job_title
                            ? "member-job-title-error"
                            : undefined
                        }
                        className="h-10 w-full rounded-lg border border-ivory-300 bg-white px-3 text-sm text-navy-900 placeholder:text-ink-muted focus:border-navy-900 focus:outline-none disabled:opacity-60"
                      />
                      {profileErrors.job_title && (
                        <p
                          id="member-job-title-error"
                          className="text-xs text-status-crimson"
                        >
                          {profileErrors.job_title}
                        </p>
                      )}
                    </div>

                    <div className="space-y-1.5">
                      <label
                        htmlFor="member-department"
                        className="block text-xs font-medium text-navy-900"
                      >
                        Department
                      </label>
                      <input
                        id="member-department"
                        type="text"
                        maxLength={100}
                        value={department}
                        disabled={anyBusy}
                        onChange={(e) => {
                          profileDirtyRef.current = true;
                          setDepartment(e.target.value);
                          if (profileErrors.department) {
                            setProfileErrors((prev) => ({
                              ...prev,
                              department: undefined,
                            }));
                          }
                        }}
                        placeholder="e.g. Operations"
                        aria-invalid={Boolean(profileErrors.department)}
                        aria-describedby={
                          profileErrors.department
                            ? "member-department-error"
                            : undefined
                        }
                        className="h-10 w-full rounded-lg border border-ivory-300 bg-white px-3 text-sm text-navy-900 placeholder:text-ink-muted focus:border-navy-900 focus:outline-none disabled:opacity-60"
                      />
                      {profileErrors.department && (
                        <p
                          id="member-department-error"
                          className="text-xs text-status-crimson"
                        >
                          {profileErrors.department}
                        </p>
                      )}
                    </div>

                    <div className="space-y-1.5">
                      <label
                        htmlFor="member-phone"
                        className="block text-xs font-medium text-navy-900"
                      >
                        Phone
                      </label>
                      <input
                        id="member-phone"
                        type="tel"
                        maxLength={30}
                        value={phone}
                        disabled={anyBusy}
                        onChange={(e) => {
                          profileDirtyRef.current = true;
                          setPhone(e.target.value);
                          if (profileErrors.phone) {
                            setProfileErrors((prev) => ({
                              ...prev,
                              phone: undefined,
                            }));
                          }
                        }}
                        placeholder="+91 98765 43210"
                        aria-invalid={Boolean(profileErrors.phone)}
                        aria-describedby={
                          profileErrors.phone ? "member-phone-error" : undefined
                        }
                        className="h-10 w-full rounded-lg border border-ivory-300 bg-white px-3 text-sm text-navy-900 placeholder:text-ink-muted focus:border-navy-900 focus:outline-none disabled:opacity-60"
                      />
                      {profileErrors.phone && (
                        <p
                          id="member-phone-error"
                          className="text-xs text-status-crimson"
                        >
                          {profileErrors.phone}
                        </p>
                      )}
                    </div>

                    <div className="space-y-1.5">
                      <label
                        htmlFor="member-employment-type"
                        className="block text-xs font-medium text-navy-900"
                      >
                        Employment type
                      </label>
                      <select
                        id="member-employment-type"
                        value={employmentType}
                        disabled={anyBusy}
                        onChange={(e) => {
                          profileDirtyRef.current = true;
                          setEmploymentType(e.target.value as EmploymentType | "");
                        }}
                        className="h-10 w-full rounded-lg border border-ivory-300 bg-white px-3 text-sm text-navy-900 focus:border-navy-900 focus:outline-none disabled:opacity-60"
                      >
                        <option value="">Not specified</option>
                        {EMPLOYMENT_TYPE_OPTIONS.map((opt) => (
                          <option key={opt.value} value={opt.value}>
                            {opt.label}
                          </option>
                        ))}
                      </select>
                    </div>
                  </div>

                  <div className="flex justify-end">
                    <Button
                      type="submit"
                      size="sm"
                      disabled={anyBusy || profilePatch === null}
                      className="h-9 w-full sm:w-auto"
                    >
                      {savingProfile ? (
                        <>
                          <Loader2 className="h-3.5 w-3.5 animate-spin" />
                          Saving...
                        </>
                      ) : (
                        "Save profile"
                      )}
                    </Button>
                  </div>
                </form>
              )}

              {/* Role Change Section */}
              {manageable && allowedEditableRoles.length > 0 && (
                <section className="space-y-3 rounded-xl border border-ivory-200 bg-white p-4">
                  <div>
                    <h3 className="text-sm font-semibold text-navy-900">
                      Workspace role
                    </h3>
                    <p className="mt-0.5 text-xs text-ink-muted">
                      Controls what this member can view and modify.
                    </p>
                  </div>

                  <div className="space-y-2">
                    <label
                      htmlFor="member-role-select"
                      className="sr-only"
                    >
                      Select role for {activeMember.email}
                    </label>
                    <select
                      id="member-role-select"
                      value={selectedRole}
                      disabled={anyBusy}
                      onChange={(e) => {
                        roleDirtyRef.current = true;
                        setSelectedRole(e.target.value as EditableTeamRole);
                      }}
                      className="h-10 w-full rounded-lg border border-ivory-300 bg-white px-3 text-sm text-navy-900 focus:border-navy-900 focus:outline-none disabled:opacity-60"
                    >
                      {allowedEditableRoles.map((option) => (
                        <option key={option} value={option}>
                          {ROLE_LABELS[option]}
                        </option>
                      ))}
                    </select>
                    <p className="text-xs leading-relaxed text-ink-muted">
                      {ROLE_DESCRIPTIONS[selectedRole]}
                    </p>
                  </div>

                  <div className="flex justify-end">
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      disabled={anyBusy || !isRoleDirty}
                      onClick={() => {
                        setRoleActionError(null);
                        setConfirmRoleOpen(true);
                      }}
                      className="h-9 w-full sm:w-auto"
                    >
                      Update role
                    </Button>
                  </div>
                </section>
              )}

              {/* Status Section */}
              {canToggleStatus && (
                <section className="space-y-3 rounded-xl border border-ivory-200 bg-white p-4">
                  <div>
                    <h3 className="text-sm font-semibold text-navy-900">
                      Membership status
                    </h3>
                    <p className="mt-0.5 text-xs leading-relaxed text-ink-muted">
                      {activeMember.is_active
                        ? "Deactivating removes this member's access immediately while keeping their history."
                        : "Reactivating restores this member's access with their current role."}
                    </p>
                  </div>
                  <div className="flex justify-end">
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      disabled={anyBusy}
                      onClick={() => {
                        setStatusActionError(null);
                        setConfirmStatusOpen(true);
                      }}
                      className={
                        activeMember.is_active
                          ? "h-9 w-full border-status-crimson/35 text-status-crimson hover:bg-status-crimson-soft sm:w-auto"
                          : "h-9 w-full sm:w-auto"
                      }
                    >
                      {activeMember.is_active
                        ? "Deactivate member"
                        : "Reactivate member"}
                    </Button>
                  </div>
                </section>
              )}
            </div>
          )}

          <div className="sticky bottom-0 flex justify-end border-t border-ivory-200 bg-white px-5 py-4 sm:px-6">
            <Button
              type="button"
              variant="outline"
              disabled={anyBusy}
              onClick={() => onOpenChange(false)}
              className="w-full sm:w-auto"
            >
              Close
            </Button>
          </div>
        </SheetContent>
      </Sheet>

      <ConfirmDialog
        open={confirmRoleOpen}
        onOpenChange={(next) => {
          if (!savingRole) {
            setConfirmRoleOpen(next);
            if (!next) setRoleActionError(null);
          }
        }}
        title="Change member role?"
        description={
          activeMember
            ? `Change ${activeMember.email} from ${ROLE_LABELS[activeMember.role]} to ${ROLE_LABELS[selectedRole]}? Their workspace permissions update immediately.`
            : ""
        }
        confirmLabel="Confirm role change"
        busy={savingRole}
        error={roleActionError}
        onConfirm={handleConfirmRoleChange}
      />

      <ConfirmDialog
        open={confirmStatusOpen}
        onOpenChange={(next) => {
          if (!savingStatus) {
            setConfirmStatusOpen(next);
            if (!next) setStatusActionError(null);
          }
        }}
        title={
          activeMember?.is_active ? "Deactivate member?" : "Reactivate member?"
        }
        description={
          activeMember?.is_active
            ? `Deactivating ${activeMember.email} immediately revokes their access to this organization. You can reactivate them later.`
            : activeMember
              ? `Reactivating ${activeMember.email} restores their access as ${ROLE_LABELS[activeMember.role]}.`
              : ""
        }
        confirmLabel={
          activeMember?.is_active ? "Deactivate member" : "Reactivate member"
        }
        confirmVariant={activeMember?.is_active ? "destructive" : "default"}
        busy={savingStatus}
        error={statusActionError}
        onConfirm={handleConfirmStatusToggle}
      />
    </>
  );
}
