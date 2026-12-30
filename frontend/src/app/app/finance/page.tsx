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
import { FinanceWorkspace } from "@/components/finance/finance-workspace";
import { PageHeader } from "@/components/ui/page-header";

export default function FinancePage() {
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
        eyebrow="Finance"
        title="Finance & Invoicing"
        description={
          activeOrg
            ? `Manage invoices, expenses, and recorded payments for ${activeOrg.name}.`
            : "Track invoices, expenses, and payments across your organization."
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
          <FinanceWorkspace organizationId={activeOrg.id} role={activeRole} />
        </React.Suspense>
      ) : null}
    </div>
  );
}
