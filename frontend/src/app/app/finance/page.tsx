"use client";

import * as React from "react";
import { CreateOrgCard } from "@/components/app/create-org-card";
import { useSession } from "@/components/app/session-context";
import {
  ErrorBlock,
  ForbiddenBlock,
  LoadingBlock,
} from "@/components/app/state-blocks";
import { FinanceWorkspace } from "@/components/finance/finance-workspace";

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
    return <LoadingBlock label="Loading finance..." />;
  }

  return (
    <div className="space-y-6">
      <div className="min-w-0">
        <p className="text-xs font-medium text-ink-muted">Finance</p>
        <h1 className="mt-1 break-words text-2xl font-semibold tracking-tight text-navy-900 sm:text-[28px]">
          Finance & Invoicing
        </h1>
        <p className="mt-1 break-words text-sm text-ink-secondary">
          {activeOrg
            ? `Manage invoices, expenses, and recorded payments for ${activeOrg.name}.`
            : "Track invoices, expenses, and payments across your organization."}
        </p>
      </div>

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
        <React.Suspense fallback={<LoadingBlock label="Loading workspace..." />}>
          <FinanceWorkspace organizationId={activeOrg.id} role={activeRole} />
        </React.Suspense>
      ) : null}
    </div>
  );
}
