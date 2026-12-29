"use client";

import * as React from "react";
import { CreateOrgCard } from "@/components/app/create-org-card";
import { useSession } from "@/components/app/session-context";
import {
  ErrorBlock,
  ForbiddenBlock,
  LoadingBlock,
} from "@/components/app/state-blocks";
import { InsightsWorkspace } from "@/components/insights/insights-workspace";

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
    return <LoadingBlock label="Loading business insights..." />;
  }

  return (
    <div className="space-y-6">
      <div className="min-w-0">
        <p className="text-xs font-medium text-ink-muted">Intelligence</p>
        <h1 className="mt-1 break-words text-2xl font-semibold tracking-tight text-navy-900 sm:text-[28px]">
          Business Insights &amp; AI Agents
        </h1>
        <p className="mt-1 break-words text-sm text-ink-secondary">
          {activeOrg
            ? `Period analytics, on-demand AI briefings, and agent capability status for ${activeOrg.name}.`
            : "Period analytics, on-demand AI briefings, and agent capability status."}
        </p>
      </div>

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
        <React.Suspense
          fallback={<LoadingBlock label="Loading insights workspace..." />}
        >
          <InsightsWorkspace
            organizationId={activeOrg.id}
            role={activeRole}
          />
        </React.Suspense>
      ) : null}
    </div>
  );
}
