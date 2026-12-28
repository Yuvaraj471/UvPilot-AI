"use client";

import * as React from "react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { Building2, UsersRound } from "lucide-react";
import { useSession } from "@/components/app/session-context";
import { ErrorBlock, LoadingBlock } from "@/components/app/state-blocks";
import { InviteMemberSheet } from "@/components/team/invite-member-sheet";
import { MemberDetailSheet } from "@/components/team/member-detail-sheet";
import { OrganizationSettingsSection } from "@/components/team/organization-settings-section";
import { TeamDirectorySection } from "@/components/team/team-directory-section";
import { ApiError, backendApi } from "@/lib/api-client";
import type {
  MemberRole,
  OrganizationResponse,
  TeamMemberListResponse,
  TeamMemberResponse,
} from "@/types/api";
import { cn } from "@/lib/utils";

type SettingsTab = "team" | "organization";

function parseTab(raw: string | null): SettingsTab {
  return raw === "organization" ? "organization" : "team";
}

interface TeamSettingsWorkspaceProps {
  organization: OrganizationResponse;
  role: MemberRole | null;
  onOrgDeactivated?: (deactivatedName: string) => void;
}

export function TeamSettingsWorkspace({
  organization,
  role,
  onOrgDeactivated,
}: TeamSettingsWorkspaceProps) {
  const organizationId = organization.id;
  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const {
    user,
    activeOrg,
    loadingOrgs,
    loadingRole,
    switchingOrg,
    roleError,
    roleErrorStatus,
    retryRoleVerification,
    refreshOrganizations,
    updateOrganizationInContext,
  } = useSession();

  const roleReady =
    !loadingOrgs &&
    !loadingRole &&
    !switchingOrg &&
    !roleError &&
    role !== null &&
    activeOrg?.id === organizationId;

  const canAdmin = roleReady && (role === "owner" || role === "admin");

  const activeTab = parseTab(searchParams.get("tab"));

  const updateUrl = React.useCallback(
    (patch: Record<string, string | null>, replace = false) => {
      const next = new URLSearchParams(searchParams.toString());
      for (const [k, v] of Object.entries(patch)) {
        if (v === null || v === "") next.delete(k);
        else next.set(k, v);
      }
      const query = next.toString();
      if (query === searchParams.toString()) return;
      const target = query ? `${pathname}?${query}` : pathname;
      if (replace) router.replace(target, { scroll: false });
      else router.push(target, { scroll: false });
    },
    [pathname, router, searchParams]
  );

  const [members, setMembers] = React.useState<TeamMemberResponse[]>([]);
  const [loadedOrgId, setLoadedOrgId] = React.useState<string | null>(null);
  const [loadingMembers, setLoadingMembers] = React.useState(false);
  const [membersError, setMembersError] = React.useState<string | null>(null);
  const [membersErrorStatus, setMembersErrorStatus] = React.useState<
    number | null
  >(null);

  const [notice, setNotice] = React.useState<string | null>(null);
  const [inviteOpen, setInviteOpen] = React.useState(false);
  const [selectedMember, setSelectedMember] =
    React.useState<TeamMemberResponse | null>(null);

  const requestIdRef = React.useRef(0);
  const abortRef = React.useRef<AbortController | null>(null);
  const prevOrgIdRef = React.useRef(organizationId);
  const prevCanAdminRef = React.useRef(canAdmin);

  const loadMembers = React.useCallback(async (orgId: string) => {
    abortRef.current?.abort();
    const controller = new AbortController();
    abortRef.current = controller;
    const requestId = ++requestIdRef.current;

    setMembers([]);
    setLoadedOrgId(null);
    setMembersError(null);
    setMembersErrorStatus(null);
    setLoadingMembers(true);

    try {
      const res = await backendApi<TeamMemberListResponse>(
        `/organizations/${orgId}/members`,
        {
          organizationId: orgId,
          signal: controller.signal,
        }
      );
      if (controller.signal.aborted || requestId !== requestIdRef.current) {
        return;
      }
      setMembers(res.members);
      setLoadedOrgId(orgId);
    } catch (err) {
      if (err instanceof DOMException && err.name === "AbortError") return;
      if (requestId !== requestIdRef.current) return;
      setMembers([]);
      setLoadedOrgId(null);
      setMembersErrorStatus(err instanceof ApiError ? err.status : null);
      setMembersError(
        err instanceof ApiError
          ? err.message
          : "Unable to load organization members right now."
      );
    } finally {
      if (requestId === requestIdRef.current) {
        setLoadingMembers(false);
      }
    }
  }, []);

  // Reset immediately on organization change
  React.useEffect(() => {
    if (prevOrgIdRef.current !== organizationId) {
      prevOrgIdRef.current = organizationId;
      abortRef.current?.abort();
      requestIdRef.current += 1;
      setMembers([]);
      setLoadedOrgId(null);
      setMembersError(null);
      setMembersErrorStatus(null);
      setNotice(null);
      setInviteOpen(false);
      setSelectedMember(null);
    }
  }, [organizationId]);

  // Close invite sheet immediately if role downgrades from owner/admin
  React.useEffect(() => {
    const wasCanAdmin = prevCanAdminRef.current;
    prevCanAdminRef.current = canAdmin;
    if (wasCanAdmin && !canAdmin) {
      setInviteOpen(false);
    }
  }, [canAdmin]);

  React.useEffect(() => {
    if (!roleReady) return;
    void loadMembers(organizationId);
    return () => {
      abortRef.current?.abort();
    };
  }, [roleReady, organizationId, loadMembers]);

  if (loadingOrgs || loadingRole || switchingOrg) {
    return <LoadingBlock label="Verifying workspace permissions..." />;
  }

  if (roleError) {
    return (
      <ErrorBlock
        title={
          roleErrorStatus === 403
            ? "Workspace access denied"
            : "Could not verify your permissions"
        }
        message={`${roleError} Team and organization controls are unavailable until your role is verified.`}
        onRetry={retryRoleVerification}
      />
    );
  }

  if (!roleReady) {
    return <LoadingBlock label="Preparing workspace settings..." />;
  }

  const hasFreshMembers =
    !loadingMembers &&
    !switchingOrg &&
    !membersError &&
    loadedOrgId === organizationId;

  return (
    <div className="space-y-5">
      {notice && (
        <div
          role="status"
          className="flex items-center justify-between gap-3 rounded-xl border border-status-sage/25 bg-status-sage-soft/75 px-4 py-3 text-xs font-medium text-navy-900"
        >
          <span>{notice}</span>
          <button
            type="button"
            onClick={() => setNotice(null)}
            className="text-xs font-medium text-ink-muted hover:text-navy-900 cursor-pointer"
          >
            Dismiss
          </button>
        </div>
      )}

      {/* Tab Bar */}
      <div
        role="tablist"
        aria-label="Team and organization settings"
        className="flex w-full gap-1 rounded-xl border border-ivory-200 bg-ivory-100 p-1 sm:inline-flex sm:w-auto"
      >
        <button
          type="button"
          role="tab"
          aria-selected={activeTab === "team"}
          onClick={() => updateUrl({ tab: "team" })}
          className={cn(
            "inline-flex flex-1 items-center justify-center gap-2 rounded-lg px-4 py-2 text-xs font-semibold whitespace-nowrap transition-colors cursor-pointer sm:flex-none",
            activeTab === "team"
              ? "bg-white text-navy-900 shadow-sm"
              : "text-ink-secondary hover:text-navy-900"
          )}
        >
          <UsersRound className="h-3.5 w-3.5" />
          Team
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={activeTab === "organization"}
          onClick={() => updateUrl({ tab: "organization" })}
          className={cn(
            "inline-flex flex-1 items-center justify-center gap-2 rounded-lg px-4 py-2 text-xs font-semibold whitespace-nowrap transition-colors cursor-pointer sm:flex-none",
            activeTab === "organization"
              ? "bg-white text-navy-900 shadow-sm"
              : "text-ink-secondary hover:text-navy-900"
          )}
        >
          <Building2 className="h-3.5 w-3.5" />
          Organization
        </button>
      </div>

      {activeTab === "team" ? (
        <TeamDirectorySection
          members={members}
          hasFreshMembers={hasFreshMembers}
          loading={loadingMembers}
          error={membersError}
          errorStatus={membersErrorStatus}
          actorRole={role}
          currentUserId={user.id}
          canAdmin={canAdmin}
          onRefresh={() => void loadMembers(organizationId)}
          onInvite={() => setInviteOpen(true)}
          onSelectMember={(member) => setSelectedMember(member)}
        />
      ) : (
        <OrganizationSettingsSection
          organizationId={organizationId}
          actorRole={role}
          onUpdated={(updated) => {
            updateOrganizationInContext(updated);
          }}
          onDeactivated={(deactivatedName) => {
            onOrgDeactivated?.(deactivatedName);
            void refreshOrganizations();
          }}
        />
      )}

      <InviteMemberSheet
        open={inviteOpen}
        onOpenChange={setInviteOpen}
        organizationId={organizationId}
        organizationName={organization.name}
        actorRole={role}
      />

      <MemberDetailSheet
        open={selectedMember !== null}
        onOpenChange={(next) => {
          if (!next) setSelectedMember(null);
        }}
        organizationId={organizationId}
        member={selectedMember}
        actorRole={role}
        currentUserId={user.id}
        onUpdated={(updated, message) => {
          setNotice(message);
          setSelectedMember(updated);
          setMembers((prev) =>
            prev.map((m) => (m.id === updated.id ? updated : m))
          );
        }}
      />
    </div>
  );
}
