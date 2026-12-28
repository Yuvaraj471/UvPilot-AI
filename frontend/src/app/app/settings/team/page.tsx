"use client";

import * as React from "react";
import { CreateOrgCard } from "@/components/app/create-org-card";
import { useSession } from "@/components/app/session-context";
import {
  ErrorBlock,
  ForbiddenBlock,
  LoadingBlock,
  RoleBadge,
} from "@/components/app/state-blocks";
import { TeamSettingsWorkspace } from "@/components/team/team-settings-workspace";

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

  const [showCreateOrg, setShowCreateOrg] = React.useState(false);
  const [orgNotice, setOrgNotice] = React.useState<string | null>(null);

  if (loadingOrgs) {
    return <LoadingBlock label="Loading organization settings..." />;
  }

  const hasOrgLoadFailure = Boolean(orgsError);
  const hasNoOrgs = !hasOrgLoadFailure && organizations.length === 0;

  return (
    <div className="space-y-6">
      <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-end">
        <div className="min-w-0">
          <p className="text-xs font-medium text-ink-muted">
            Organization Settings
          </p>
          <h1 className="mt-1 break-words text-2xl font-semibold tracking-tight text-navy-900 sm:text-[28px]">
            Team & Organization
          </h1>
          <p className="mt-1 break-words text-sm text-ink-secondary">
            {activeOrg
              ? `Active workspace: ${activeOrg.name}`
              : hasOrgLoadFailure
                ? "Unable to retrieve your organization right now."
                : "Create your first organization to get started."}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {activeOrg && !loadingRole && !switchingOrg && !roleError && (
            <RoleBadge role={activeRole} />
          )}
          {activeOrg && roleError && (
            <span className="text-xs font-medium text-status-crimson">
              {roleErrorStatus === 403 ? "Access denied" : "Role unavailable"}
            </span>
          )}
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
      </div>

      {orgNotice && (
        <div
          role="status"
          className="flex items-center justify-between gap-3 rounded-xl border border-status-sage/25 bg-status-sage-soft/75 px-4 py-3 text-xs font-medium text-navy-900"
        >
          <span>{orgNotice}</span>
          <button
            type="button"
            onClick={() => setOrgNotice(null)}
            className="text-xs font-medium text-ink-muted hover:text-navy-900 cursor-pointer"
          >
            Dismiss
          </button>
        </div>
      )}

      {hasOrgLoadFailure &&
        (orgsErrorStatus === 403 ? (
          <ForbiddenBlock message={orgsError ?? undefined} />
        ) : (
          <ErrorBlock
            title="Could not load organizations"
            message={orgsError ?? "Unable to load organizations."}
            onRetry={() => void refreshOrganizations()}
          />
        ))}

      {/* Never present organization creation as onboarding when organization loading failed. */}
      {(hasNoOrgs || (!hasOrgLoadFailure && showCreateOrg)) && (
        <CreateOrgCard onCreated={() => setShowCreateOrg(false)} />
      )}

      {activeOrg && (
        <React.Suspense
          fallback={<LoadingBlock label="Loading team settings..." />}
        >
          <TeamSettingsWorkspace
            organization={activeOrg}
            role={activeRole}
            onOrgDeactivated={(deactivatedName) => {
              setOrgNotice(
                `Organization "${deactivatedName}" was deactivated.`
              );
            }}
          />
        </React.Suspense>
      )}
    </div>
  );
}
