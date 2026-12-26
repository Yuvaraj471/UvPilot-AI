"use client";

import * as React from "react";
import Link from "next/link";
import { UsersRound } from "lucide-react";
import { CreateOrgCard } from "@/components/app/create-org-card";
import { useSession } from "@/components/app/session-context";
import {
  ErrorBlock,
  ForbiddenBlock,
  LoadingBlock,
  RoleBadge,
} from "@/components/app/state-blocks";
import { OverviewDashboard } from "@/components/dashboard/overview-dashboard";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";

export default function AppHomePage() {
  const {
    user,
    organizations,
    activeOrg,
    activeRole,
    loadingOrgs,
    loadingRole,
    roleError,
    roleErrorStatus,
    switchingOrg,
    error,
    errorStatus,
    refreshOrganizations,
    retryRoleVerification,
  } = useSession();

  if (loadingOrgs) {
    return <LoadingBlock label="Loading your workspace..." />;
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-end">
        <div>
          <p className="text-xs font-medium text-ink-muted">Business Overview</p>
          <h1 className="mt-1 text-2xl font-semibold tracking-tight text-navy-900 sm:text-[28px]">
            {activeOrg ? activeOrg.name : "Welcome to UvPilot-AI"}
          </h1>
          <p className="mt-1 text-sm text-ink-secondary">
            Signed in as{" "}
            <strong className="font-medium text-navy-900">{user.email}</strong>
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {loadingRole || switchingOrg ? (
            <Badge variant="default" className="text-[11px]">
              Updating workspace...
            </Badge>
          ) : roleError ? (
            <button
              type="button"
              onClick={retryRoleVerification}
              className="text-xs font-medium text-status-crimson underline underline-offset-4 cursor-pointer"
            >
              {roleErrorStatus === 403 ? "Access denied" : "Retry role check"}
            </button>
          ) : (
            <RoleBadge role={activeRole} />
          )}

          {activeOrg && (
            <Button variant="outline" size="sm" asChild>
              <Link href="/app/settings/team">
                <UsersRound className="h-3.5 w-3.5" />
                Team
              </Link>
            </Button>
          )}
        </div>
      </div>

      {error && (
        errorStatus === 403 ? (
          <ForbiddenBlock message={error} />
        ) : (
          <ErrorBlock
            title="Could not load organizations"
            message={error}
            onRetry={() => void refreshOrganizations()}
          />
        )
      )}

      {/* Only show onboarding when loading succeeded with genuinely zero organizations. */}
      {!error && organizations.length === 0 ? (
        <CreateOrgCard />
      ) : activeOrg ? (
        <React.Suspense fallback={<LoadingBlock label="Loading dashboard..." />}>
          <OverviewDashboard organizationId={activeOrg.id} />
        </React.Suspense>
      ) : null}
    </div>
  );
}
