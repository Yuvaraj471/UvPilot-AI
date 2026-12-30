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
import { ApprovalsWorkspace } from "@/components/approvals/approvals-workspace";
import { PageHeader } from "@/components/ui/page-header";

export default function ApprovalsPage() {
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
        <TableSkeleton rows={5} columns={5} />
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <PageHeader
        eyebrow="Governance"
        title="Approvals"
        description={
          activeOrg
            ? `Review high-risk automation execution requests and audit decisions for ${activeOrg.name}.`
            : "Review high-risk automation execution requests before they proceed."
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
        <React.Suspense fallback={<TableSkeleton rows={5} columns={5} />}>
          <ApprovalsWorkspace
            organizationId={activeOrg.id}
            role={activeRole}
          />
        </React.Suspense>
      ) : null}
    </div>
  );
}
