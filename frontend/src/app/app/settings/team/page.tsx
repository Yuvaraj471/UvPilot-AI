"use client";

import * as React from "react";
import { CreateOrgCard } from "@/components/app/create-org-card";
import { useSession } from "@/components/app/session-context";
import {
  EmptyBlock,
  ErrorBlock,
  ForbiddenBlock,
  LoadingBlock,
  RoleBadge,
} from "@/components/app/state-blocks";
import { Badge } from "@/components/ui/badge";
import { ApiError, backendApi } from "@/lib/api-client";
import type { TeamMemberListResponse, TeamMemberResponse } from "@/types/api";

export default function TeamSettingsPage() {
  const {
    organizations,
    activeOrg,
    activeRole,
    loadingOrgs,
    loadingRole,
    roleError,
    roleErrorStatus,
    switchingOrg,
    error: orgsError,
    errorStatus: orgsErrorStatus,
    refreshOrganizations,
  } = useSession();

  const [members, setMembers] = React.useState<TeamMemberResponse[]>([]);
  const [loadedOrgId, setLoadedOrgId] = React.useState<string | null>(null);
  const [loading, setLoading] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);
  const [errorStatus, setErrorStatus] = React.useState<number | null>(null);
  const [showCreateOrg, setShowCreateOrg] = React.useState(false);

  const requestIdRef = React.useRef(0);
  const abortRef = React.useRef<AbortController | null>(null);
  const currentOrgId = activeOrg?.id ?? null;

  const loadMembers = React.useCallback(async (orgId: string | null) => {
    abortRef.current?.abort();
    const requestId = ++requestIdRef.current;

    if (!orgId) {
      setMembers([]);
      setLoadedOrgId(null);
      setError(null);
      setErrorStatus(null);
      setLoading(false);
      return;
    }

    const controller = new AbortController();
    abortRef.current = controller;

    // Clear previous organization members immediately so stale rows never appear.
    setMembers([]);
    setLoadedOrgId(null);
    setError(null);
    setErrorStatus(null);
    setLoading(true);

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
      setErrorStatus(err instanceof ApiError ? err.status : null);
      setError(
        err instanceof ApiError
          ? err.message
          : "Unable to load organization members right now."
      );
    } finally {
      if (requestId === requestIdRef.current) {
        setLoading(false);
      }
    }
  }, []);

  React.useEffect(() => {
    void loadMembers(currentOrgId);
    return () => {
      abortRef.current?.abort();
    };
  }, [currentOrgId, loadMembers]);

  if (loadingOrgs) {
    return <LoadingBlock label="Loading organization settings..." />;
  }

  const hasOrgLoadFailure = Boolean(orgsError);
  const hasNoOrgs = !hasOrgLoadFailure && organizations.length === 0;
  const hasFreshMembers =
    !loading && !switchingOrg && !error && loadedOrgId === currentOrgId;

  return (
    <div className="space-y-6">
      <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-end">
        <div>
          <p className="text-xs font-medium text-ink-muted">Organization Settings</p>
          <h1 className="mt-1 text-2xl font-semibold tracking-tight text-navy-900">
            Team & Organization
          </h1>
          <p className="mt-1 text-sm text-ink-secondary">
            {activeOrg
              ? `Active workspace: ${activeOrg.name}`
              : hasOrgLoadFailure
                ? "Unable to retrieve your organization right now."
                : "Create your first organization to get started."}
          </p>
        </div>

        {!hasOrgLoadFailure && (
          <button
            type="button"
            onClick={() => setShowCreateOrg((prev) => !prev)}
            className="inline-flex h-9 items-center justify-center rounded-lg border border-ivory-300 bg-white px-3.5 text-xs font-medium text-navy-900 transition-colors cursor-pointer hover:bg-ivory-100"
          >
            {showCreateOrg ? "Hide form" : "+ New organization"}
          </button>
        )}
      </div>

      {hasOrgLoadFailure && (
        orgsErrorStatus === 403 ? (
          <ForbiddenBlock message={orgsError ?? undefined} />
        ) : (
          <ErrorBlock
            title="Could not load organizations"
            message={orgsError ?? "Unable to load organizations."}
            onRetry={() => void refreshOrganizations()}
          />
        )
      )}

      {/* Never present organization creation as onboarding when organization loading failed. */}
      {(hasNoOrgs || (!hasOrgLoadFailure && showCreateOrg)) && (
        <CreateOrgCard onCreated={() => setShowCreateOrg(false)} />
      )}

      {activeOrg && (
        <section className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="text-sm font-semibold text-navy-900">
              {hasFreshMembers ? `Members (${members.length})` : "Members"}
            </h2>
            <div className="flex items-center gap-2 text-xs text-ink-muted">
              <span>Your role:</span>
              {loadingRole || switchingOrg ? (
                <span>Verifying...</span>
              ) : roleError ? (
                <span className="text-status-crimson">
                  {roleErrorStatus === 403 ? "Access denied" : "Unavailable"}
                </span>
              ) : activeRole ? (
                <RoleBadge role={activeRole} />
              ) : (
                <span>Unknown</span>
              )}
            </div>
          </div>

          {error && (
            errorStatus === 403 ? (
              <ForbiddenBlock message={error} />
            ) : (
              <ErrorBlock
                title="Failed to load members"
                message={error}
                onRetry={() => void loadMembers(currentOrgId)}
              />
            )
          )}

          {loading || switchingOrg ? (
            <LoadingBlock label="Loading team members..." />
          ) : error ? null : !hasFreshMembers ? (
            <LoadingBlock label="Loading team members..." />
          ) : members.length === 0 ? (
            <EmptyBlock
              title="No members found"
              description="No active members were returned for this organization."
            />
          ) : (
            <>
              {/* Desktop Table */}
              <div className="hidden overflow-hidden rounded-xl border border-ivory-200 bg-white md:block">
                <table className="w-full border-collapse text-left text-xs">
                  <thead>
                    <tr className="border-b border-ivory-200 bg-ivory-50/80 text-[11px] font-medium text-ink-muted">
                      <th className="px-4 py-3">Member</th>
                      <th className="px-4 py-3">Role</th>
                      <th className="px-4 py-3">Department</th>
                      <th className="px-4 py-3">Job Title</th>
                      <th className="px-4 py-3">Status</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-ivory-200/70">
                    {members.map((member) => (
                      <tr key={member.id} className="hover:bg-ivory-50/50">
                        <td className="px-4 py-3.5 font-medium text-navy-900">
                          {member.email}
                        </td>
                        <td className="px-4 py-3.5">
                          <RoleBadge role={member.role} />
                        </td>
                        <td className="px-4 py-3.5 text-ink-secondary">
                          {member.department || "-"}
                        </td>
                        <td className="px-4 py-3.5 text-ink-secondary">
                          {member.job_title || "-"}
                        </td>
                        <td className="px-4 py-3.5">
                          <Badge
                            variant={member.is_active ? "sage" : "default"}
                            className="text-[11px]"
                          >
                            {member.is_active ? "Active" : "Inactive"}
                          </Badge>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>

              {/* Mobile Cards */}
              <div className="space-y-2.5 md:hidden">
                {members.map((member) => (
                  <div
                    key={member.id}
                    className="rounded-xl border border-ivory-200 bg-white p-4"
                  >
                    <div className="flex items-start justify-between gap-2">
                      <p className="truncate text-sm font-medium text-navy-900">
                        {member.email}
                      </p>
                      <RoleBadge role={member.role} />
                    </div>
                    <div className="mt-2.5 flex items-center justify-between text-xs text-ink-muted">
                      <span>{member.job_title || member.department || "Team member"}</span>
                      <Badge
                        variant={member.is_active ? "sage" : "default"}
                        className="text-[11px]"
                      >
                        {member.is_active ? "Active" : "Inactive"}
                      </Badge>
                    </div>
                  </div>
                ))}
              </div>
            </>
          )}

          <p className="text-xs text-ink-muted">
            Invitations, role edits, and member profile updates will be added in a later
            update.
          </p>
        </section>
      )}
    </div>
  );
}
