"use client";

import * as React from "react";
import { CreateOrgCard } from "@/components/app/create-org-card";
import { useSession } from "@/components/app/session-context";
import {
  ErrorBlock,
  ForbiddenBlock,
  PageHeaderSkeleton,
  PanelSkeleton,
  RoleBadge,
  TableSkeleton,
} from "@/components/app/state-blocks";
import { TeamSettingsWorkspace } from "@/components/team/team-settings-workspace";
import { Button } from "@/components/ui/button";
import { PageHeader } from "@/components/ui/page-header";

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
    return (
      <div className="space-y-6">
        <PageHeaderSkeleton />
        <TableSkeleton rows={5} columns={5} />
      </div>
    );
  }

  const hasOrgLoadFailure = Boolean(orgsError);
  const hasNoOrgs = !hasOrgLoadFailure && organizations.length === 0;

  return (
    <div className="space-y-6">
      <PageHeader
        eyebrow="Settings"
        title="Team & Organization"
        badge={
          activeOrg && !loadingRole && !switchingOrg && !roleError ? (
            <RoleBadge role={activeRole} />
          ) : activeOrg && roleError ? (
            <span className="text-xs font-medium text-status-crimson">
              {roleErrorStatus === 403 ? "Access denied" : "Role unavailable"}
            </span>
          ) : undefined
        }
        description={
          activeOrg
            ? `Active workspace: ${activeOrg.name}`
            : hasOrgLoadFailure
              ? "Unable to retrieve your organization right now."
              : "Create your first organization to get started."
        }
        actions={
          !hasOrgLoadFailure ? (
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => setShowCreateOrg((prev) => !prev)}
              className="h-11 sm:h-9"
            >
              {showCreateOrg ? "Hide form" : "+ New organization"}
            </Button>
          ) : undefined
        }
      />

      {orgNotice && (
        <div
          role="status"
          className="flex items-center justify-between gap-3 rounded-xl border border-status-sage/25 bg-status-sage-soft/75 px-4 py-3 text-xs font-medium text-navy-900"
        >
          <span>{orgNotice}</span>
          <button
            type="button"
            onClick={() => setOrgNotice(null)}
            className="min-h-[36px] px-2 text-xs font-medium text-ink-muted hover:text-navy-900 cursor-pointer"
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
        <React.Suspense fallback={<PanelSkeleton lines={6} />}>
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
