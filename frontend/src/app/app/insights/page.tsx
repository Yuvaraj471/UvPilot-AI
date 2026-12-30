"use client";

import * as React from "react";
import { CreateOrgCard } from "@/components/app/create-org-card";
import { useSession } from "@/components/app/session-context";
import {
  DashboardSkeleton,
  ErrorBlock,
  ForbiddenBlock,
  PageHeaderSkeleton,
} from "@/components/app/state-blocks";
import { InsightsWorkspace } from "@/components/insights/insights-workspace";
import { PageHeader } from "@/components/ui/page-header";

export default function InsightsPage() {
  const {
    organizations,
    activeOrg,
    activeRole,
    loadingOrgs,
    error,
    errorStatus,
    refreshOrganizations,
  } = useSession();

  if (loadingOrgs) {
    return (
      <div className="space-y-6">
        <PageHeaderSkeleton />
        <DashboardSkeleton />
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <PageHeader
        eyebrow="Intelligence"
        title="Business Insights & AI Agents"
        description={
          activeOrg
            ? `Period analytics, daily AI quota usage, on-demand briefings, and specialized read-only agents for ${activeOrg.name}.`
            : "Period analytics, on-demand AI briefings, and specialized read-only agents."
        }
      />

      {error ? (
        errorStatus === 403 ? (
          <ForbiddenBlock message={error} />
        ) : (
          <ErrorBlock
            title="Could not load organizations"
            message={error}
            onRetry={() => void refreshOrganizations()}
          />
        )
      ) : organizations.length === 0 ? (
        <CreateOrgCard />
      ) : activeOrg ? (
        <React.Suspense fallback={<DashboardSkeleton />}>
          <InsightsWorkspace
            organizationId={activeOrg.id}
            role={activeRole}
          />
        </React.Suspense>
      ) : null}
    </div>
  );
}
