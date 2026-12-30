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
import { CrmWorkspace } from "@/components/crm/crm-workspace";
import { PageHeader } from "@/components/ui/page-header";

export default function CrmPage() {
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
        eyebrow="CRM"
        title="Clients & Leads"
        description={
          activeOrg
            ? `Manage customer enquiries, lead qualification, and established accounts for ${activeOrg.name}.`
            : "Manage potential and established customers in one place."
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
          <CrmWorkspace organizationId={activeOrg.id} role={activeRole} />
        </React.Suspense>
      ) : null}
    </div>
  );
}
