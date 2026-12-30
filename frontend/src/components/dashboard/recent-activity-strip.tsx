import Link from "next/link";
import { ArrowRight } from "lucide-react";
import { EmptyBlock, ErrorBlock, ForbiddenBlock } from "@/components/app/state-blocks";
import { Badge } from "@/components/ui/badge";
import { Skeleton } from "@/components/ui/skeleton";
import { formatShortDate } from "@/lib/date-ranges";
import type { DashboardLeadItem, DashboardProjectItem } from "@/types/dashboard";

interface RecentActivityStripProps {
  leads: DashboardLeadItem[];
  projects: DashboardProjectItem[];
  loading: boolean;
  error: string | null;
  errorStatus: number | null;
  onRetry: () => void;
}

export function RecentActivityStrip({
  leads,
  projects,
  loading,
  error,
  errorStatus,
  onRetry,
}: RecentActivityStripProps) {
  if (error) {
    return errorStatus === 403 ? (
      <ForbiddenBlock message={error} />
    ) : (
      <ErrorBlock
        title="Could not load recent records"
        message={error}
        onRetry={onRetry}
      />
    );
  }

  return (
    <div className="grid gap-4 lg:grid-cols-2">
      {/* Recent Leads */}
      <section
        aria-labelledby="recent-leads-heading"
        className="rounded-xl border border-ivory-200 bg-white p-5"
      >
        <div className="flex items-center justify-between gap-2">
          <div>
            <h2 id="recent-leads-heading" className="text-sm font-semibold text-navy-900">
              Recent Leads
            </h2>
            <p className="mt-0.5 text-[11px] text-ink-muted">Latest 5 CRM entries</p>
          </div>
          <Link
            href="/app/crm"
            className="inline-flex items-center gap-1 rounded-md px-2 py-1 text-xs font-medium text-ink-secondary transition-colors hover:bg-ivory-50 hover:text-navy-900"
          >
            View all
            <ArrowRight className="h-3 w-3" aria-hidden="true" />
          </Link>
        </div>

        {loading && leads.length === 0 ? (
          <div role="status" aria-live="polite" aria-label="Loading recent leads" className="mt-4 space-y-2">
            <Skeleton className="h-12 rounded-lg" />
            <Skeleton className="h-12 rounded-lg" />
            <Skeleton className="h-12 rounded-lg" />
          </div>
        ) : leads.length === 0 ? (
          <div className="mt-4">
            <EmptyBlock
              title="No leads yet"
              description="Customer enquiries added in CRM will appear here."
            />
          </div>
        ) : (
          <ul className="mt-4 divide-y divide-ivory-200/70 overflow-hidden rounded-lg border border-ivory-200">
            {leads.map((lead) => (
              <li key={lead.id}>
                <Link
                  href={`/app/crm/leads/${lead.id}`}
                  className="flex flex-col justify-between gap-2 px-3.5 py-3 transition-colors hover:bg-ivory-50/70 focus-visible:outline-2 focus-visible:outline-inset focus-visible:outline-accent-orange sm:flex-row sm:items-center"
                >
                  <div className="min-w-0">
                    <p className="truncate text-xs font-semibold text-navy-900">
                      {lead.name}
                    </p>
                    <p className="truncate text-[11px] text-ink-muted">
                      {lead.company || lead.source || "Direct enquiry"} ·{" "}
                      {formatShortDate(lead.created_at)}
                    </p>
                  </div>
                  <Badge
                    variant={
                      lead.status === "converted"
                        ? "sage"
                        : lead.status === "qualified"
                          ? "orange"
                          : "default"
                    }
                    className="w-fit capitalize text-[10.5px]"
                  >
                    {lead.status}
                  </Badge>
                </Link>
              </li>
            ))}
          </ul>
        )}
      </section>

      {/* Recent Projects */}
      <section
        aria-labelledby="recent-projects-heading"
        className="rounded-xl border border-ivory-200 bg-white p-5"
      >
        <div className="flex items-center justify-between gap-2">
          <div>
            <h2 id="recent-projects-heading" className="text-sm font-semibold text-navy-900">
              Recent Projects
            </h2>
            <p className="mt-0.5 text-[11px] text-ink-muted">Latest 5 active or queued</p>
          </div>
          <Link
            href="/app/projects"
            className="inline-flex items-center gap-1 rounded-md px-2 py-1 text-xs font-medium text-ink-secondary transition-colors hover:bg-ivory-50 hover:text-navy-900"
          >
            View all
            <ArrowRight className="h-3 w-3" aria-hidden="true" />
          </Link>
        </div>

        {loading && projects.length === 0 ? (
          <div role="status" aria-live="polite" aria-label="Loading recent projects" className="mt-4 space-y-2">
            <Skeleton className="h-12 rounded-lg" />
            <Skeleton className="h-12 rounded-lg" />
            <Skeleton className="h-12 rounded-lg" />
          </div>
        ) : projects.length === 0 ? (
          <div className="mt-4">
            <EmptyBlock
              title="No projects yet"
              description="Projects created for your team will appear here."
            />
          </div>
        ) : (
          <ul className="mt-4 divide-y divide-ivory-200/70 overflow-hidden rounded-lg border border-ivory-200">
            {projects.map((project) => (
              <li key={project.id}>
                <Link
                  href={`/app/projects/${project.id}`}
                  className="flex flex-col justify-between gap-2 px-3.5 py-3 transition-colors hover:bg-ivory-50/70 focus-visible:outline-2 focus-visible:outline-inset focus-visible:outline-accent-orange sm:flex-row sm:items-center"
                >
                  <div className="min-w-0">
                    <p className="truncate text-xs font-semibold text-navy-900">
                      {project.name}
                    </p>
                    <p className="truncate text-[11px] text-ink-muted">
                      Priority: <span className="capitalize">{project.priority}</span> · Due{" "}
                      {formatShortDate(project.due_date)}
                    </p>
                  </div>
                  <Badge
                    variant={
                      project.status === "completed"
                        ? "sage"
                        : project.status === "active"
                          ? "navySoft"
                          : "default"
                    }
                    className="w-fit capitalize text-[10.5px]"
                  >
                    {project.status.replace("_", " ")}
                  </Badge>
                </Link>
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}
