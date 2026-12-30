"use client";

import * as React from "react";
import { CreateOrgCard } from "@/components/app/create-org-card";
import { useSession } from "@/components/app/session-context";
import {
  ErrorBlock,
  ForbiddenBlock,
  PageHeaderSkeleton,
  TableSkeleton,
} from "@/components/app/state-blocks";
import { AutomationsWorkspace } from "@/components/automations/automations-workspace";
import { PageHeader } from "@/components/ui/page-header";

export default function AutomationsPage() {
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
        <TableSkeleton rows={6} columns={5} />
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <PageHeader
        eyebrow="Automations"
        title="Workflow Automations"
        description={
          activeOrg
            ? `Configure workflows, review approval requests, and inspect execution logs for ${activeOrg.name}.`
            : "Configure workflows, approval controls, and execution history across your organization."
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

      {!error && organizations.length === 0 ? (
        <CreateOrgCard />
      ) : activeOrg ? (
        <React.Suspense fallback={<TableSkeleton rows={6} columns={5} />}>
          <AutomationsWorkspace
            organizationId={activeOrg.id}
            role={activeRole}
          />
        </React.Suspense>
      ) : null}
    </div>
  );
}
