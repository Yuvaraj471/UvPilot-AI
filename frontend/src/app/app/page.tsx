"use client";

import Link from "next/link";
import {
  ArrowRight,
  Building2,
  ShieldCheck,
  UsersRound,
} from "lucide-react";
import { CreateOrgCard } from "@/components/app/create-org-card";
import { useSession } from "@/components/app/session-context";
import {
  ErrorBlock,
  ForbiddenBlock,
  LoadingBlock,
  RoleBadge,
} from "@/components/app/state-blocks";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";

const UPCOMING_AREAS = [
  {
    name: "Business Overview",
    description: "Revenue, expenses, outstanding balances, and key business trends.",
  },
  {
    name: "Clients & Leads",
    description: "Manage customer contacts, enquiries, lead stages, and follow-ups.",
  },
  {
    name: "Projects & Tasks",
    description: "Track active projects, assigned owners, progress, and due dates.",
  },
  {
    name: "Finance",
    description: "Invoices, expenses, payments, and overdue balances by currency.",
  },
  {
    name: "Automations & Approvals",
    description: "Review scheduled workflows, execution history, and pending approvals.",
  },
  {
    name: "Business Insights",
    description: "AI-generated summaries and recommendations from your live records.",
  },
];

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
          <p className="text-xs font-medium text-ink-muted">Workspace Overview</p>
          <h1 className="mt-1 text-2xl font-semibold tracking-tight text-navy-900 sm:text-[28px]">
            {activeOrg ? activeOrg.name : "Welcome to UvPilot-AI"}
          </h1>
          <p className="mt-1 text-sm text-ink-secondary">
            Signed in as <strong className="font-medium text-navy-900">{user.email}</strong>
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {loadingRole || switchingOrg ? (
            <Badge variant="default" className="text-[11px]">
              Updating workspace...
            </Badge>
          ) : (
            <RoleBadge role={activeRole} />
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

      {/* Only show Create Organization when loading succeeded with genuinely zero orgs. */}
      {!error && organizations.length === 0 ? (
        <CreateOrgCard />
      ) : organizations.length > 0 ? (
        <>
          <div className="grid gap-4 md:grid-cols-3">
            <div className="rounded-xl border border-ivory-200 bg-white p-5">
              <div className="flex items-center gap-2 text-xs font-medium text-ink-muted">
                <Building2 className="h-4 w-4 text-navy-900" />
                Active Organization
              </div>
              <p className="mt-2.5 text-lg font-semibold text-navy-900">
                {activeOrg?.name}
              </p>
              <p className="mt-1 text-xs text-ink-muted">
                {activeOrg?.business_type || "General business"} | {activeOrg?.email}
              </p>
            </div>

            <div className="rounded-xl border border-ivory-200 bg-white p-5">
              <div className="flex items-center gap-2 text-xs font-medium text-ink-muted">
                <ShieldCheck className="h-4 w-4 text-status-sage" />
                Your Access Level
              </div>
              <div className="mt-2.5">
                {loadingRole || switchingOrg ? (
                  <span className="text-xs text-ink-muted">Verifying role...</span>
                ) : roleError ? (
                  <div className="space-y-1.5">
                    <span className="block text-xs text-status-crimson">
                      {roleErrorStatus === 403 ? "Access denied" : roleError}
                    </span>
                    {roleErrorStatus !== 403 && (
                      <button
                        type="button"
                        onClick={retryRoleVerification}
                        className="text-xs font-medium text-navy-900 underline underline-offset-4 cursor-pointer"
                      >
                        Retry role check
                      </button>
                    )}
                  </div>
                ) : (
                  <RoleBadge role={activeRole} />
                )}
              </div>
              <p className="mt-2 text-xs text-ink-muted">
                Permissions are checked automatically for your active organization.
              </p>
            </div>

            <div className="flex flex-col justify-between rounded-xl border border-ivory-200 bg-white p-5">
              <div>
                <div className="flex items-center gap-2 text-xs font-medium text-ink-muted">
                  <UsersRound className="h-4 w-4 text-accent-orange" />
                  Team & Organization
                </div>
                <p className="mt-2.5 text-xs leading-relaxed text-ink-secondary">
                  View team members in this organization or create another workspace.
                </p>
              </div>
              <Button variant="outline" size="sm" asChild className="mt-4 w-fit">
                <Link href="/app/settings/team">
                  Manage Team
                  <ArrowRight className="h-3.5 w-3.5" />
                </Link>
              </Button>
            </div>
          </div>

          <section
            id="modules"
            aria-labelledby="modules-heading"
            className="rounded-xl border border-ivory-200 bg-white p-5 sm:p-6"
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h2
                  id="modules-heading"
                  className="text-base font-semibold text-navy-900"
                >
                  Business Areas
                </h2>
                <p className="mt-1 text-xs text-ink-secondary">
                  Additional workspace sections are being connected step by step.
                </p>
              </div>
              <Badge variant="default" className="text-[11px]">
                Coming soon
              </Badge>
            </div>

            <div className="mt-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
              {UPCOMING_AREAS.map((area) => (
                <div
                  key={area.name}
                  className="rounded-lg border border-ivory-200 bg-ivory-50/70 p-4"
                >
                  <p className="text-sm font-semibold text-navy-900">{area.name}</p>
                  <p className="mt-1 text-xs leading-relaxed text-ink-muted">
                    {area.description}
                  </p>
                </div>
              ))}
            </div>
          </section>
        </>
      ) : null}
    </div>
  );
}
