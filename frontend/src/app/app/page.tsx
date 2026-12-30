"use client";

import * as React from "react";
import Link from "next/link";
import { UsersRound } from "lucide-react";
import { CreateOrgCard } from "@/components/app/create-org-card";
import { useSession } from "@/components/app/session-context";
import {
  DashboardSkeleton,
  ErrorBlock,
  ForbiddenBlock,
  RoleBadge,
} from "@/components/app/state-blocks";
import { OverviewDashboard } from "@/components/dashboard/overview-dashboard";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { PageHeader } from "@/components/ui/page-header";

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
    return <DashboardSkeleton />;
  }

  const roleIndicator =
    loadingRole || switchingOrg ? (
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
    );

  return (
    <div className="space-y-6">
      <PageHeader
        eyebrow="Business Overview"
        title={activeOrg ? activeOrg.name : "Welcome to UvPilot-AI"}
        description={
          activeOrg
            ? `Live operations summary, items requiring attention, and recent activity for ${user.email}.`
            : `Signed in as ${user.email}. Create an organization to begin.`
        }
        badge={roleIndicator}
        actions={
          activeOrg ? (
            <Button variant="outline" size="sm" asChild className="min-h-10 sm:min-h-9">
              <Link href="/app/settings/team">
                <UsersRound className="h-3.5 w-3.5" aria-hidden="true" />
                Team & Settings
              </Link>
            </Button>
          ) : undefined
        }
      />

      {error &&
        (errorStatus === 403 ? (
          <ForbiddenBlock message={error} />
        ) : (
          <ErrorBlock
            title="Could not load organizations"
            message={error}
            onRetry={() => void refreshOrganizations()}
          />
        ))}

      {/* Only show onboarding when loading succeeded with genuinely zero organizations. */}
      {!error && organizations.length === 0 ? (
        <CreateOrgCard />
      ) : activeOrg ? (
        <React.Suspense fallback={<DashboardSkeleton />}>
          <OverviewDashboard
            organizationId={activeOrg.id}
            role={activeRole}
            loadingRole={loadingRole}
          />
        </React.Suspense>
      ) : null}
    </div>
  );
}
